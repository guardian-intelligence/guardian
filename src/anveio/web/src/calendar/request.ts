import { fail, invalid } from "./errors";
export interface Call {
  method: string;
  parts: string[];
  q: URLSearchParams;
  body: Record<string, unknown>;
  headers: Headers;
  now: number;
  origin?: string;
  privateCopies?: boolean;
  googleSync?: boolean;
  upload?: import("./eventImages.server").Upload;
}
export function checkVersion(req: Pick<Call, "headers">, version: number) {
  const expected = req.headers.get("if-match")?.replaceAll('"', "");
  if (expected && expected !== String(version))
    fail(412, "outdated", "The item has changed. Reload and try again.");
}
export const unknown = (): never => fail(404, "not_found", "This endpoint does not exist.");

export function paginate<T>(rows: T[], q: URLSearchParams, identify: (row: T) => string) {
  const limit = Number(q.get("limit") ?? 50);
  const cursor = q.get("cursor");
  const offset = cursor ? rows.findIndex((x) => identify(x) === cursor) + 1 : 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > 250 || (cursor && !offset))
    invalid("Check the limit or pagination cursor.");
  const data = rows.slice(offset, offset + limit);
  const hasMore = offset + data.length < rows.length;
  return {
    data,
    pagination: {
      totalItems: rows.length,
      hasMore,
      nextCursor: hasMore ? identify(data.at(-1)!) : null,
    },
  };
}
export const queryArray = (q: URLSearchParams, key: string) =>
  q.getAll(key).flatMap((value) => value.split(",").filter(Boolean));

export function single(q: URLSearchParams, key: string) {
  const values = q.getAll(key);
  if (values.length > 1) invalid("Provide " + key + " only once.");
  return values[0];
}

export function countQuery(
  q: URLSearchParams,
  key: string,
  defaultValue: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
) {
  const raw = single(q, key);
  if (raw === undefined) return defaultValue;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < min || value > max)
    invalid("Choose a valid whole number for " + key + ".");
  return value;
}
