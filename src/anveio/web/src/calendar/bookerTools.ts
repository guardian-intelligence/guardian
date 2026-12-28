import { useEffect, useLayoutEffect, useRef } from "react";
import { safeParse } from "valibot";
import { instant, type Listing, type Slot } from "./model";
import { dateIn, validDay } from "./time";

interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
  execute: (args: Record<string, unknown>, options?: { signal?: AbortSignal }) => Promise<unknown>;
}
interface WithContext {
  modelContext?: {
    registerTool: (tool: Tool, options: { signal: AbortSignal }) => void | Promise<void>;
    waitForToolsUntil?: (registered: Promise<void>) => void;
  };
}
interface State {
  info: Listing;
  duration: number;
  zone: string;
  dates: string[];
  snapshot: object;
  lookup: (dates: string[], signal: AbortSignal) => Promise<Slot[][]>;
  select: (slot: Slot) => Promise<boolean>;
  disabled: boolean;
  ready: boolean;
}

function reply(value: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}
const stale = () => new Error("The booking page changed. Check available times again.");

// Only the public time picker exposes tools. Never return form responses,
// private references, the guest's calendar comparison or a submit action.
export function useBookerTools(state: State) {
  const ref = useRef(state);
  useLayoutEffect(() => {
    ref.current = state;
  }, [state]);
  useEffect(() => {
    const ctx = (document as WithContext).modelContext ?? (navigator as WithContext).modelContext;
    if (state.disabled || !ctx?.registerTool) return;
    const controller = new AbortController();
    const registered: Promise<void>[] = [];
    let selecting = false;
    function register(
      name: string,
      description: string,
      properties: Record<string, unknown>,
      required: string[],
      run: (
        args: Record<string, unknown>,
        current: State,
        signal: AbortSignal,
        check: () => void,
      ) => Promise<unknown>,
    ) {
      const tool: Tool = {
        name,
        description,
        inputSchema: { type: "object", properties, required, additionalProperties: false },
        annotations: { readOnlyHint: name !== "select_time", untrustedContentHint: true },
        async execute(args, options) {
          const current = ref.current;
          const signal = options?.signal
            ? AbortSignal.any([controller.signal, options.signal])
            : controller.signal;
          function check() {
            if (
              signal.aborted ||
              ref.current.disabled ||
              current.snapshot !== ref.current.snapshot ||
              document.querySelector("dialog[open]")
            )
              throw stale();
            if (name !== "get_event_details" && !ref.current.ready)
              throw new Error("Availability is still loading or could not be loaded.");
          }
          check();
          if (
            !args ||
            typeof args !== "object" ||
            Array.isArray(args) ||
            Object.keys(args).some((k) => !Object.hasOwn(properties, k)) ||
            required.some((k) => !Object.hasOwn(args, k))
          )
            throw new Error("Check the tool's input fields.");
          return reply(await run(args, current, signal, check));
        },
      };
      // Optional in older browsers. Registration failures must leave the
      // visitor's ordinary picker usable.
      registered.push(
        Promise.resolve()
          .then(() => {
            if (!controller.signal.aborted)
              return ctx?.registerTool(tool, { signal: controller.signal });
          })
          .catch(() => undefined),
      );
    }
    register(
      "get_event_details",
      "Read the meeting title, duration in minutes and the visitor's time zone.",
      {},
      [],
      async (_, { info, duration, zone }) => ({
        title: info.title,
        durationMinutes: duration,
        timezone: zone,
        ...(info.bookingProposalCount ? { proposalCount: info.bookingProposalCount } : {}),
      }),
    );
    register(
      "list_available_times",
      "List ISO start times for the first seven available dates in the current view. Pass a date in the visitor's time zone to read one loaded day.",
      {
        date: {
          type: "string",
          pattern: "^\\d{4}-\\d{2}-\\d{2}$",
          description: "A calendar day in YYYY-MM-DD format.",
        },
      },
      [],
      async ({ date }, { dates, lookup }, signal, check) => {
        if (date !== undefined && (typeof date !== "string" || !validDay(date)))
          throw new Error("Use a valid YYYY-MM-DD date.");
        const wanted = date ? [date] : dates.slice(0, 7);
        const times = await lookup(wanted, signal);
        check();
        const groups = wanted.map((date, i) => ({ date, times: times[i]!.map((t) => t.start) }));
        return date ? groups[0] : { dates: groups.filter((g) => g.times.length) };
      },
    );
    register(
      "select_time",
      "Select a listed start. This adds a proposal choice or temporarily holds the time for review. Only the visitor can confirm the booking.",
      {
        time: {
          type: "string",
          format: "date-time",
          description: "An ISO start returned by list_available_times.",
        },
      },
      ["time"],
      async ({ time }, { lookup, zone, select }, signal, check) => {
        const at = safeParse(instant, time);
        const unavailable = () => new Error("Select a currently available time.");
        if (!at.success || selecting) throw unavailable();
        selecting = true;
        try {
          const [offered] = await lookup([dateIn(at.output, zone)], signal);
          check();
          const slot = offered?.find((t) => t.start === at.output);
          if (!slot || !(await select(slot))) throw unavailable();
          return { start: slot.start, end: slot.end, confirmationRequired: true };
        } finally {
          selecting = false;
        }
      },
    );
    try {
      ctx.waitForToolsUntil?.(Promise.all(registered).then(() => undefined));
    } catch {
      // This is only a hint for discoverability.
    }
    return () => controller.abort();
  }, [state.disabled]);
}
