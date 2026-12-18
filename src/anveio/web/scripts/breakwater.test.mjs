import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const page = read("src/breakwater.html");
const source = read("public/breakwater/game.js");
// The standalone module keeps all DOM binding in the final app section.
// Exercise the same controller and geometry that run on the public page.
const world = runInNewContext(
  `(() => {
${source.split("// app.js")[0]}
return {place, advance, ladderReplay, armRig, makeWorld};
})()`,
);

function tick(player, keys, frames) {
  for (let step = 0; step < frames; step++) {
    world.advance(player, { turn: 0, tilt: 0, fw: 0, side: 0, ...keys }, 0.01);
  }
}

describe("Breakwater", () => {
  it("serves its own assets under the profile content security policy", () => {
    expect(page).toContain('href="https://anveio.com/afterlight-clone-named-by-astra-6-3"');
    expect(page).not.toMatch(/<style\b|\sstyle=|<script(?![^>]* src=)/);
    expect(page).toContain('src="/breakwater/game.js');
    expect(page).toContain('href="/breakwater/style.css');
    expect(read("public/breakwater/style.css")).toContain("#world");
    expect(read("public/breakwater/terrace.jpg").length).toBeGreaterThan(0);
    for (const [, id] of source.matchAll(/\$\("([^"]+)"\)/g)) {
      expect(page).toContain('id="' + id + '"');
    }
  });
  // Build the full scene even on shared CI runners competing with other Bazel actions.
  it(
    "renders finite geometry and lets the swimmer dive then resurface",
    { timeout: 20_000 },
    () => {
      const mesh = world.makeWorld();
      expect(mesh.length % 33).toBe(0);
      expect(mesh.length).toBeGreaterThan(0);
      expect(mesh.every(Number.isFinite)).toBe(true);
      const player = world.place("high");
      tick(player, { jump: true }, 1);
      expect(player.plunge).toBe(true);
      tick(player, {}, 245);
      expect(player.swim).toBe(true);
      expect(player.y).toBeLessThan(-1);
      tick(player, {}, 500);
      expect(player.y).toBeCloseTo(0.01, 2);
    },
  );
  it("keeps the replay synchronized and reverses a live ladder climb", () => {
    const replay = world.ladderReplay();
    expect(replay[29].before).toEqual(replay[29].after);
    expect(replay[60].before.swim).toBe(false);
    expect(world.armRig(replay[60].after).some((v) => v !== 0)).toBe(true);
    const player = world.place("ladder");
    tick(player, { use: true }, 1);
    tick(player, {}, 120);
    expect(player.travel.rail).toBe(true);
    tick(player, { use: true }, 1);
    tick(player, {}, 300);
    expect(player.travel).toBeFalsy();
    expect(player.swim).toBe(true);
  });
});
