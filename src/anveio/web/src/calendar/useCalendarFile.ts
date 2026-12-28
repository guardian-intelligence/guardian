import { useEffect, useState } from "react";
import type { Snapshot } from "./calendarModel";

type Reply = { snapshot?: Snapshot; error?: string };

export function useCalendarFile(file: File | undefined, zone: string) {
  const [result, save] = useState<Reply & { file: File; zone: string }>();
  useEffect(() => {
    if (!file) return;
    const fail = () =>
      save({
        file,
        zone,
        error: "This browser couldn't read the calendar locally. Try again with a smaller export.",
      });
    if (file.size > 2 * 1024 * 1024) {
      save({ file, zone, error: "Choose an .ics file up to 2 MB." });
      return;
    }
    let worker: Worker;
    try {
      worker = new Worker(new URL("./calendarFile.worker.ts", import.meta.url), { type: "module" });
    } catch {
      fail();
      return;
    }
    let active = true;
    const timer = window.setTimeout(
      () => finish({ error: "This calendar took too long to read. Export a shorter date range." }),
      15000,
    );
    function cancel() {
      active = false;
      window.clearTimeout(timer);
      worker.terminate();
    }
    function finish(reply: Reply) {
      if (!active) return;
      cancel();
      save({ file: file!, zone, ...reply });
    }
    worker.onmessage = (event: MessageEvent<Reply>) => finish(event.data);
    worker.onerror = (e) => {
      e.preventDefault();
      if (active) {
        cancel();
        fail();
      }
    };
    try {
      worker.postMessage({ file, zone });
    } catch {
      cancel();
      fail();
    }
    return cancel;
  }, [file, zone]);
  const current = file && result?.file === file && result.zone === zone ? result : undefined;
  return { snapshot: current?.snapshot, error: current?.error, pending: !!file && !current };
}
