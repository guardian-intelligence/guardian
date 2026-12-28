import { readSnapshot } from "./importCalendar";
import { CalendarError } from "./errors";

// A dedicated worker per selection can be terminated even during synchronous
// recurrence expansion. Do not send file names or raw components back to React.
self.onmessage = async ({ data }: { data: { file: File; zone: string } }) => {
  try {
    const text = await data.file.text();
    const snapshot = readSnapshot(text, data.zone, Date.now());
    self.postMessage({ snapshot });
  } catch (error) {
    self.postMessage({
      error:
        error instanceof CalendarError
          ? error.message
          : "Unable to read that calendar. Choose a different .ics file.",
    });
  }
};
