import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";

// A bit of friction against address harvesters. Anyone who solves the puzzle
// can see the number. The server never uses this as an authentication factor.
const lifetime = 300_000;
const cookie = "__Host-alignment";
const secretDir = "/var/run/profile-contact/";
const browserNonce = /^[0-9a-f]{32}$/;
const signature = /^[0-9a-f]{64}$/;
const attempts = new Map<string, number>();

function reply(status: number, data: object = {}, session?: string) {
  const headers = new Headers({
    "cache-control": "private, no-store",
    "cross-origin-resource-policy": "same-origin",
    "x-content-type-options": "nosniff",
  });
  if (session !== undefined) {
    headers.set(
      "set-cookie",
      cookie +
        "=" +
        session +
        "; HttpOnly; SameSite=Strict; Secure; Path=/; Max-Age=" +
        (session ? "300" : "0"),
    );
  }
  return Response.json(data, { status, headers });
}

function turns() {
  for (;;) {
    const start = [randomInt(4), randomInt(4), randomInt(4)];
    const solution = start.map((x) => (4 - x) % 4);
    const taps = solution.reduce((a, b) => a + b, 0);
    if (taps >= 3 && taps <= 6 && new Set(start).size > 1) return { start, solution };
  }
}

// Each request can reach a different replica. Sign the expected rotations
// together with an expiry and a nonce bound to this browser.
export async function contact(request: Request, op: string, directory = secretDir) {
  const origin = request.headers.get("origin");
  if (
    origin !== "https://anveio.com" ||
    request.headers.get("content-type") !== "application/json" ||
    request.method !== "POST"
  )
    return reply(403);
  if (op !== "start" && op !== "solve") return reply(404);
  const size = Number(request.headers.get("content-length"));
  if (!Number.isInteger(size) || size < 1 || size > 512) return reply(400);
  const now = Date.now();
  try {
    const key = (await readFile(directory + "signingKey", "utf8")).trim();
    if (!signature.test(key)) return reply(503);
    const sign = (session: string, time: number, moves: number[]) =>
      createHmac("sha256", key)
        .update(JSON.stringify([session, time, moves]))
        .digest();
    if (op === "start") {
      const session = randomBytes(16).toString("hex");
      const { start, solution } = turns();
      const id = now + "." + sign(session, now, solution).toString("hex");
      return reply(200, { start, id }, session);
    }
    const session = request.headers
      .get("cookie")
      ?.split(/;\s*/)
      .find((item) => item.startsWith(cookie + "="))
      ?.slice(cookie.length + 1);
    if (!session || !browserNonce.test(session)) return reply(400);
    const body = await request.json().catch(() => null);
    if (
      !body ||
      typeof body.id !== "string" ||
      !Array.isArray(body.turns) ||
      body.turns.length !== 3 ||
      !body.turns.every(
        (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 3,
      )
    )
      return reply(400);
    const [stamp, digest, extra] = body.id.split(".");
    const time = Number(stamp);
    if (
      extra !== undefined ||
      !Number.isSafeInteger(time) ||
      now < time ||
      now - time > lifetime ||
      !digest ||
      !signature.test(digest)
    )
      return reply(400, {}, "");
    // Bound per-process duplicate submissions in addition to clearing the cookie.
    for (const [id, expiry] of attempts) {
      if (expiry > now && attempts.size < 2048) break;
      attempts.delete(id);
    }
    if (attempts.has(session)) return reply(400, {}, "");
    attempts.set(session, now + lifetime);
    if (!timingSafeEqual(sign(session, time, body.turns), Buffer.from(digest, "hex")))
      return reply(400, {}, "");
    const number = (await readFile(directory + "mobile", "utf8")).trim();
    if (!/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(number)) return reply(503);
    return reply(200, { number }, "");
  } catch {
    return reply(503);
  }
}
