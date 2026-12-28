import { clipText } from "./clipText";
import * as v from "valibot";
export class CalendarError extends Error {
  readonly status: number;
  readonly code: string;
  details?: { position: number };
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
export function fail(status: number, code: string, message: string): never {
  throw new CalendarError(status, code, message);
}
export function requireValue<T>(x: T | undefined | null, message = "That item doesn't exist."): T {
  if (x === undefined || x === null) fail(404, "not_found", message);
  return x;
}
export function invalid(message: string): never {
  return fail(422, "invalid", message);
}
export function conflict(
  message = "That time is no longer available. Choose another time.",
): never {
  return fail(409, "conflict", message);
}
export function parse<T extends v.GenericSchema>(schema: T, raw: unknown): v.InferOutput<T> {
  const result = v.safeParse(schema, raw);
  if (!result.success) {
    const issue = result.issues[0];
    const field = clipText(v.getDotPath(issue) ?? "", 100);
    invalid(field ? "Check the value of " + field + "." : "Check the request fields.");
  }
  return result.output;
}
