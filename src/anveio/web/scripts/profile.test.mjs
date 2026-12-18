import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contact } from "../src/profile/contact.ts";

const origin = "https://anveio.com";
const number = "+12065550143";
let directory;

beforeAll(async () => {
  directory = (await mkdtemp(join(tmpdir(), "contact-"))) + sep;
  await writeFile(directory + "signingKey", "a".repeat(64));
  await writeFile(directory + "mobile", number);
});
afterAll(async () => {
  if (directory) await rm(directory, { recursive: true });
});

function send(op, data, cookie = "", site = origin) {
  const body = JSON.stringify(data);
  return contact(
    new Request(origin + "/contact/" + op, {
      method: "POST",
      headers: {
        origin: site,
        cookie,
        "content-type": "application/json",
        "content-length": String(body.length),
      },
      body,
    }),
    op,
    directory,
  );
}
async function puzzle() {
  const response = await send("start", {});
  const data = await response.json();
  expect(Object.keys(data).sort()).toEqual(["id", "start"]);
  const cookie = response.headers.get("set-cookie").split(";")[0];
  return { cookie, answer: { id: data.id, turns: data.start.map((n) => (4 - n) % 4) } };
}
describe("profile contact puzzle", () => {
  it("returns contact details for the correct turns and clears the session", async () => {
    const { cookie, answer } = await puzzle();
    const result = await send("solve", answer, cookie);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(result.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(await result.json()).toEqual({ number });
    expect((await send("solve", answer, cookie)).status).toBe(400);
  });
  it("rejects incorrect turns, missing or different sessions, and other origins", async () => {
    const { cookie, answer } = await puzzle();
    expect((await send("solve", answer)).status).toBe(400);
    expect((await send("solve", answer, (await puzzle()).cookie)).status).toBe(400);
    expect((await send("solve", answer, cookie, "https://example.org")).status).toBe(403);
    const wrong = await send("solve", { ...answer, turns: [0, 0, 0] }, cookie);
    expect(wrong.status).toBe(400);
    expect(await wrong.json()).toEqual({});
  });
});
