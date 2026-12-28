// The browser uses a real server clock. Find future Los Angeles clock changes
// in Node's installed zone database, away from near-term synthetic meetings.
const pacific = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Los_Angeles",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const day = 86400000;
const first = Math.floor(Date.now() / day) * day;
function transition(test) {
  for (let delta = 270; delta < 730; delta++) {
    const date = first + delta * day;
    const at = (hour) => pacific.format(date + (hour * 60 + 30) * 60000);
    if (test(at)) return new Date(date).toISOString().slice(0, 10);
  }
  throw new Error("No future Los Angeles clock transition. Check time zone data and fixtures.");
}
export const fold = transition((at) => at(8) === "01:30" && at(9) === "01:30");
export const gap = transition((at) => at(9) === "01:30" && at(10) === "03:30");
export const foldLabel = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
}).format(Date.parse(fold + "T12:00Z"));
