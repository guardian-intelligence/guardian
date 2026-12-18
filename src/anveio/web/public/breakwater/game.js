// simulation.js
"use strict";
// Metres, Y up. Heading zero faces out to sea. The player's position is at eye level.
const PI = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  max = Math.max,
  min = Math.min;
const clamp = (v, a, b) => max(a, min(b, v)),
  mix = (a, b, p) => a + (b - a) * p;
const H = -0.2,
  floorY = -3.55,
  PX = 8,
  PZ = 16,
  LADDERS = [
    [-1, 9],
    [1, -8],
    [-1, -12],
    [1, 12],
  ];
const isWet = (x, z) => Math.abs(x) < PX && Math.abs(z) < PZ;
// The high deck overlaps both the pool and the lower deck. Occupancy is
// explicit so the roof never acts as a floor for a swimmer passing below.
const tower = {
  x: -2.65,
  z: -20.94,
  back: -21.79,
  gate: -19.98,
  lip: -13.35,
  half: 0.88,
  low: 1.12,
  high: H + 10,
};
const views = {
  terrace: ["West terrace", -10.7, 14.6, 0.485, -0.132],
  lantern: ["Signal deck", 3.55, -20.6, 0.332, 0.106],
  deep: ["Below the surface", -4.2, 10.0, 0.32, 0.14, -2.18],
  cafe: ["Sun pavilion", 13.2, -3.1, -2.24, -0.135],
  pier: ["South pier", 1.6, 19.12, -0.23, -0.13],
  ladder: ["West ladder", -6.59, 9.08, -1.51, -0.09, 0.01],
  high: ["10 m platform", tower.x, -14.21, PI, -0.632],
  channel: ["Ferry channel", -0.13, -22.18, -0.25, -0.082],
  shoal: ["Silver shoal", -1.72, 4.1, 0.36, 0.085, -1.72],
  lift: ["Tower lift", tower.x, -19.41, 0, 0.34],
  lee: ["Sunset lanes", 6.72, 15.18, -0.31, -0.113, 0.01],
  watch: ["Lantern watch", 10.28, -19.8, 0.25, 0.36],
};
const obstacles = [];
function solid(x, z, w, d) {
  obstacles.push([x - w * 0.5 - 0.27, x + w * 0.5 + 0.27, z - d * 0.5 - 0.27, z + d * 0.5 + 0.27]);
}
function ground(x, z) {
  if (z < -16.95 && Math.abs(x) < 5.3) return 0.16 * clamp(Math.ceil((-z - 16.95) / 0.4), 0, 7);
  return 0;
}
function place(name) {
  let [, x, z, yaw, pitch, y] = views[name] || views.terrace;
  const board = name === "high";
  return {
    x,
    z,
    board,
    lift: board ? tower.high : tower.low,
    y: y ?? 1.64 + (board ? tower.high : ground(x, z)),
    yaw,
    pitch,
    vx: 0,
    vz: 0,
    vy: 0,
    swim: y != null,
    phase: 0,
    bob: 0,
    lean: 0,
    step: 0,
  };
}
function blocked(x, z) {
  return (
    x < -16.38 ||
    x > 16.38 ||
    z > 20.46 ||
    z < -22.45 ||
    obstacles.some(([l, r, n, s]) => x > l && x < r && z > n && z < s)
  );
}
// Parameterize the rail by distance along the upright and then around its crown.
// Geometry, IK and camera use the same dimensions, in metres.
const rail = {
  x: 7.61,
  start: 0.49,
  radius: 0.42,
  halfWidth: 0.325,
  rung: 0.315,
  stand: 8.84,
  approach: 7.1,
};
const ascentTime = 2.63;
function ease(a, b, t) {
  const x = clamp((t - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
}
function railPoint(s, z, hand, u) {
  const a = clamp((u - rail.start) / rail.radius, 0, PI);
  return {
    x: s * (rail.x + rail.radius * (1 - cos(a))),
    y: min(u, rail.start) + rail.radius * sin(a),
    z: z + hand * s * rail.halfWidth,
    a,
  };
}
// Outside an active climb the steel blocks both swimmers and pedestrians.
// Keep a little space for the body on each side of the rail.
function insideLadder(x, z) {
  const side = Math.abs(x);
  return (
    side > rail.x - 0.19 &&
    side < rail.x + 2 * rail.radius + 0.19 &&
    LADDERS.some(([s, mid]) => s * x > 0 && Math.abs(z - mid) < rail.halfWidth + 0.19)
  );
}
function nearby(p) {
  if (p.travel || (!p.swim && (isWet(p.x, p.z) || p.y > 1.78))) return null;
  return LADDERS.find(([s, z]) =>
    p.swim
      ? Math.hypot(PX * s - p.x, z - p.z) < 1.58
      : Math.abs(p.z - z) < 0.94 && p.x * s >= PX && p.x * s < rail.stand + 0.71,
  );
}
function inCab(x, z) {
  return Math.abs(x - tower.x) < tower.half + 0.05 && z < tower.gate && z > tower.back - 0.26;
}
function towerPrompt(p) {
  if (p.swim || p.travel || p.plunge) return 0;
  if (p.ride) return 7;
  if (p.board) return p.z < tower.gate + 0.74 ? 6 : p.z < tower.lip - 1.5 ? 8 : 9;
  return Math.abs(p.x - tower.x) < 0.96 &&
    p.z >= tower.back &&
    p.z < tower.gate + 1.24 &&
    p.lift === tower.low &&
    p.y < 3.1
    ? 5
    : 0;
}
function rideTick(p, dt) {
  const r = p.ride;
  r.time += dt;
  const u = ease(0, 0.75, r.time),
    t = ease(0.75, 4.2, r.time);
  p.x = mix(r.x, tower.x, u);
  p.z = mix(r.z, tower.z, u);
  p.yaw = mix(r.yaw, r.yaw + angleDelta(r.yaw, PI), u);
  p.pitch = mix(r.pitch, r.up ? -0.18 : -0.07, u);
  p.lift = mix(tower.low, tower.high, r.up ? t : 1 - t);
  p.y = mix(r.y, p.lift + 1.64, u);
  p.lean = p.bob = 0;
  if (r.time >= 4.2) {
    p.board = r.up;
    p.ride = null;
    p.lift = r.up ? tower.high : tower.low;
    contact(p, 2);
  }
}
function promptFor(p) {
  const sign = towerPrompt(p);
  if (sign) return sign;
  return p.travel ? (p.travel.rail ? 3 : 4) : nearby(p) ? (p.swim ? 1 : 2) : 0;
}
function lookBy(p, yaw, pitch) {
  const m = p.travel;
  if (m) {
    m.turn = clamp(m.turn + yaw, -1.43, 1.43);
    m.tilt = clamp(m.tilt + pitch, -1.25, 1.25);
  }
  p.pan = (p.pan || 0) + yaw;
  p.nod = (p.nod || 0) + pitch;
  p.yaw += yaw;
  p.pitch = clamp(p.pitch + pitch, -1.52, 1.52);
}
const angleDelta = (from, to) => Math.atan2(sin(to - from), cos(to - from));
function startTravel(p, at) {
  const from = {
    x: p.x,
    y: p.y,
    z: p.z,
    yaw: p.yaw,
    pitch: p.pitch,
    bob: p.bob,
    lean: p.lean,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
  };
  if (at) {
    const [s, z] = at,
      dir = p.swim ? 1 : -1;
    const x = s * (p.swim ? rail.approach : rail.stand),
      y = p.swim ? 0.01 : 1.64;
    const yaw = angleDelta(p.yaw, (s * PI) / 2);
    const approach = max(
      0.16,
      0.09 + Math.hypot(x - p.x, z - p.z) * 0.44,
      0.13 + Math.abs(y - p.y) * 0.555,
      Math.abs(yaw) * 0.315,
      Math.abs(p.pitch + 0.12) * 0.4,
    );
    p.travel = {
      rail: true,
      s,
      z,
      from,
      turn: 0,
      tilt: 0,
      yaw: from.yaw + yaw,
      approach,
      elapsed: 0,
      dir,
      speed: dir,
      t: p.swim ? 0 : ascentTime,
      entry: dir,
    };
  } else {
    if (!p.swim || p.y < H - 0.06) return false;
    const wallX = PX - Math.abs(p.x),
      wallZ = PZ - Math.abs(p.z);
    if (min(wallX, wallZ) >= 0.75) return false;
    const alongX = wallX < wallZ;
    const endX = alongX ? Math.sign(p.x) * (PX + 0.64) : p.x;
    const endZ = alongX ? p.z : Math.sign(p.z) * (PZ + 0.64);
    p.travel = { rail: false, from, endX, endZ, turn: 0, tilt: 0, t: 0 };
  }
  p.vx = p.vy = p.vz = 0;
  return true;
}
// The two end poses are stationary. Reversing time reuses every planted contact.
function railPose(t) {
  let load = 0,
    shift = 0;
  for (let i = 0; i < 4; i++) {
    const u = clamp((t - 0.34 - i * 0.35) / 0.465, 0, 1);
    load += ease(0, 1, u);
    shift += (i % 2 ? 1 : -1) * sin(PI * u) ** 2;
  }
  const crest = ease(1.65, 2.29, t),
    settle = ease(2.15, ascentTime, t);
  return {
    x:
      rail.approach +
      0.19 * ease(0.32, 1.53, t) +
      0.26 * ease(1.35, 1.94, t) +
      (rail.stand - rail.approach - 0.45) * ease(1.78, ascentTime, t),
    y:
      0.01 +
      rail.rung * load +
      0.43 * crest -
      0.06 * settle -
      0.037 * sin(PI * ease(0.11, 0.47, t)),
    offset: shift * 0.031,
    lean: shift * 0.013,
    pitch:
      -0.12 -
      0.26 * ease(0.3, 1.32, t) -
      0.37 * ease(1.24, 1.91, t) +
      0.63 * ease(1.91, ascentTime, t),
  };
}
function contact(p, code) {
  p.cue = code;
  p.cueIndex = (p.cueIndex || 0) + 1;
  if (code === 1) {
    const m = p.travel;
    p.ripple = m?.rail ? [m.s * 7.42, m.z, 0] : [p.x, p.z, 0];
  }
}
function travelTick(p, k, dt) {
  const m = p.travel,
    b = m.from;
  let done = false;
  if (!m.rail) {
    const last = m.t;
    m.t = min(1.16, m.t + dt);
    const t = m.t,
      walk = ease(0.4, 1.16, t);
    p.y =
      mix(b.y, 1.255, ease(0.04, 0.72, t)) +
      0.44 * ease(0.58, 0.982, t) -
      0.055 * ease(0.96, 1.16, t);
    p.x = mix(b.x, m.endX, walk);
    p.z = mix(b.z, m.endZ, walk);
    p.pitch = clamp(b.pitch + m.tilt - 0.28 * sin(PI * ease(0, 1.16, t)), -1.52, 1.52);
    p.yaw = b.yaw + m.turn;
    p.bob = b.bob * (1 - ease(0, 0.25, t));
    p.lean = b.lean * (1 - walk);
    if (last < 0.12 && t >= 0.12) contact(p, 1);
    if (last < 0.92 && t >= 0.92) contact(p, 3);
    done = t >= 1.16;
  } else {
    if (k.use) m.dir = -m.dir;
    m.speed += clamp(m.dir - m.speed, -dt * 11, dt * 11);
    if (m.elapsed < m.approach) {
      // Ease onto the centreline first, carrying a little of the incoming swim velocity.
      m.elapsed = clamp(m.elapsed + m.speed * m.entry * dt, 0, m.approach);
      const u = m.elapsed / m.approach,
        q = ease(0, 1, u),
        carry = u * (1 - u) ** 2 * min(0.25, m.approach);
      const start = railPose(m.t);
      p.x = mix(b.x, m.s * start.x, q) + b.vx * carry;
      p.z = mix(b.z, m.z, q) + b.vz * carry;
      p.y = clamp(mix(b.y, start.y, q) + b.vy * carry, floorY + 0.38, 1.72);
      // Curve around the outer upright when starting tight against the wall.
      const clearance = ease(0.66, 0.27, Math.abs(p.z - m.z)) * sin(PI * q);
      if (m.entry === 1)
        p.x = m.s * min(PX - 0.23, p.x * m.s - 0.24 * clearance * ease(7.39, 7.77, b.x * m.s));
      else p.x += m.s * 0.21 * clearance * ease(8.65, 8, b.x * m.s);
      p.yaw = mix(b.yaw, m.yaw, q) + m.turn;
      p.pitch = clamp(mix(b.pitch, start.pitch, q) + m.tilt, -1.52, 1.52);
      p.bob = b.bob * (1 - q);
      p.lean = b.lean * (1 - q);
      if (m.elapsed === 0 && m.dir !== m.entry) p.travel = null;
      return;
    }
    const last = m.t;
    m.t = clamp(m.t + m.speed * dt, 0, ascentTime);
    const path = railPose(m.t);
    p.x = m.s * path.x;
    p.y = path.y;
    p.z = m.z + m.s * path.offset;
    p.yaw = m.yaw + m.turn;
    p.pitch = clamp(path.pitch + m.tilt, -1.52, 1.52);
    p.lean = path.lean;
    p.bob = 0;
    for (const [t, what] of [
      [0.25, 1],
      [0.68, 2],
      [1.03, 2],
      [1.38, 2],
      [1.73, 2],
      [2.23, 3],
    ]) {
      if ((last < t && m.t >= t) || (last > t && m.t <= t)) contact(p, what);
    }
    done = (m.t === 0 && m.dir < 0) || (m.t === ascentTime && m.dir > 0);
  }
  p.swim = isWet(p.x, p.z);
  if (done) {
    p.travel = null;
    p.phase = 0;
    p.lean = 0;
    p.bob = 0;
    p.vx = p.vy = p.vz = 0;
  }
}

function advance(p, k, dt) {
  if (p.impact > 0) p.impact = max(0, p.impact - dt);
  if (!p.board && !p.ride && p.lift > tower.low) p.lift = max(tower.low, p.lift - 2.76 * dt);
  if (p.ripple) {
    p.ripple[2] += dt;
    if (p.ripple[2] >= 1.7) p.ripple = null;
  }
  lookBy(p, k.turn * dt * 1.62, k.tilt * dt * 1.35);
  p.sweep = mix(p.sweep || 0, (p.pan || 0) / max(dt, 0.001), 1 - Math.exp(-17 * dt));
  p.nudge = mix(p.nudge || 0, (p.nod || 0) / max(dt, 0.001), 1 - Math.exp(-17 * dt));
  p.pan = p.nod = 0;
  if (p.travel) {
    travelTick(p, k, dt);
    return;
  }
  const action = towerPrompt(p);
  if (k.use && (action === 5 || action === 6)) {
    p.ride = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, time: 0, up: action === 5 };
    p.vx = p.vy = p.vz = 0;
    contact(p, 2);
  }
  if (p.ride) {
    rideTick(p, dt);
    return;
  }
  if (p.plunge) {
    // Integrate ballistics independently of look direction. Entry keeps
    // part of the vertical impulse, followed by turbulent drag and buoyancy.
    p.airTime += dt;
    const next = p.vy - 9.81 * dt;
    p.y += (next + p.vy) * 0.5 * dt;
    p.vy = next;
    p.z += p.vz * dt;
    p.x += p.vx * dt;
    p.bob = p.lean = 0;
    if (p.y <= H + 0.07) {
      p.plunge = false;
      p.swim = true;
      p.vy *= 0.56;
      p.vz *= 0.42;
      p.vx *= 0.42;
      p.impact = 3.6;
      p.ripple = [p.x, p.z, 0];
      contact(p, 4);
    }
    return;
  }
  if (k.use || (k.jump && p.swim)) {
    const railHere = nearby(p);
    if (railHere && (k.use || p.y >= H - 0.06)) {
      startTravel(p, railHere);
      return;
    }
    if (k.jump && p.swim && startTravel(p, null)) return;
  }
  let speed = (k.fast ? 5.7 : 3.05) * (p.swim ? 0.64 : k.down ? 0.46 : 1);
  const len = max(1, Math.hypot(k.fw, k.side)),
    damp = 1 - Math.exp(-(p.swim ? 4.5 : 15) * dt);
  const c = cos(p.yaw),
    s = sin(p.yaw),
    v = speed / len;
  p.vx = mix(p.vx, (k.fw * s + k.side * c) * v, damp);
  p.vz = mix(p.vz, (-k.fw * c + k.side * s) * v, damp);
  if (p.board) {
    p.x = clamp(p.x + p.vx * dt, tower.x - tower.half + 0.26, tower.x + tower.half - 0.26);
    p.z = max(tower.back, p.z + p.vz * dt);
    p.y = mix(p.y, tower.high + (k.down ? 0.96 : 1.64), 1 - Math.exp(-25 * dt));
    p.phase += Math.hypot(p.vx, p.vz) * dt * 3.15;
    p.bob = 0.018 * min(1, Math.hypot(p.vx, p.vz)) * sin(2 * p.phase);
    if (p.z >= tower.lip || ((k.jump || k.use) && action === 9)) {
      p.board = false;
      p.plunge = true;
      p.airTime = 0;
      p.vy = k.jump || k.use ? 2.75 : 0;
      p.vz = clamp(max(p.vz, k.jump || k.use ? 3.35 : 1.6), 1.6, 5.7);
      p.vx = clamp(p.vx, -1.47, 1.47);
    }
    return;
  }
  for (const axis of ["x", "z"]) {
    const a = p[axis],
      dy = ground(p.x, p.z),
      inSteel = insideLadder(p.x, p.z);
    p[axis] += p["v" + axis] * dt;
    const crossesRail = Math.abs(p.x) > 4.96 && Math.abs(p.x) < 5.55 && p.z < -16.85;
    if (
      (p.lift > tower.low && inCab(p.x, p.z)) ||
      crossesRail ||
      (!inSteel && insideLadder(p.x, p.z)) ||
      blocked(p.x, p.z) ||
      (p.swim && (Math.abs(p.x) > PX - 0.23 || Math.abs(p.z) > PZ - 0.23)) ||
      (ground(p.x, p.z) > dy + 0.22 && p.y < ground(p.x, p.z) + 1.38)
    ) {
      p[axis] = a;
      p["v" + axis] = 0;
    }
  }
  const stride = Math.hypot(p.vx, p.vz);
  p.phase += dt * stride * (p.swim ? 1.95 : 3.15);
  p.lean = mix(p.lean, k.side * 0.023, damp);
  if (isWet(p.x, p.z)) {
    if (!p.swim && p.y <= H + 0.27) {
      p.swim = true;
      contact(p, 1);
      p.vy = max(p.vy * 0.27, -2.0);
      p.x = clamp(p.x, -PX + 0.24, PX - 0.24);
      p.z = clamp(p.z, -PZ + 0.24, PZ - 0.24);
    }
    if (p.swim) {
      const target = k.down ? -1.95 : k.rise ? 3.4 : clamp((H + 0.21 - p.y) * 2.9, -1.1, 1.18);
      if (p.impact > 2.35 && p.vy < -0.2) {
        p.vy += (1.7 - 0.26 * p.vy * Math.abs(p.vy) - 0.72 * p.vy + (k.rise ? 4.9 : 0)) * dt;
      } else p.vy = mix(p.vy, target, 1 - Math.exp(-5.3 * dt));
      p.y = clamp(p.y + p.vy * dt, floorY + 0.38, H + 0.28);
      if (p.y === floorY + 0.38) p.vy = 0;
      p.bob = 0.028 * sin(p.phase);
      return;
    }
  }
  const base = ground(p.x, p.z),
    eye = k.down ? 0.96 : 1.64;
  const grounded = !isWet(p.x, p.z) && p.y <= base + eye + 0.045 && p.vy <= 0;
  if (grounded && k.jump) p.vy = 4.85;
  p.vy -= 13.0 * dt;
  p.y += dt * p.vy;
  if (!isWet(p.x, p.z) && p.y < base + eye) {
    p.y = mix(p.y, base + eye, 1 - Math.exp(-28 * dt));
    p.vy = 0;
  }
  p.bob = mix(p.bob, grounded ? min(stride / 2.8, 1) * 0.036 * sin(p.phase * 2) : 0, damp);
}

// Two cameras use one scene, one clock and the same input history. The old
// exit is isolated to this replay. Regular play always uses the climb solver.
function ladderReplay() {
  const after = Object.assign(place("ladder"), { x: -5.19, z: 9, yaw: -PI / 2, pitch: -0.12 });
  const before = { ...after },
    frames = [];
  function snapshot(p) {
    return { ...p, ripple: p.ripple?.slice(), travel: p.travel ? { ...p.travel } : null };
  }
  for (let frame = 0; frame < 138; frame++) {
    for (const p of [before, after]) {
      const keys = { fw: frame < 28 ? 1 : 0, side: 0, turn: 0, tilt: 0, use: frame === 30 };
      if (p === before && keys.use) {
        const [s, z] = nearby(p);
        // Breakwater 1.0 placed the eye 82 cm beyond the coping in one tick.
        Object.assign(p, { x: s * (PX + 0.82), z, y: 1.64, swim: false, vx: 0, vy: 0, vz: 0 });
        // The former controller chose swim damping before the exit, for the
        // first 10 ms only. Compensate for the grounded tick below.
        p.bob *= Math.exp((15 - 4.5) * 0.01);
        keys.use = false;
      }
      for (let left = 1 / 30; left > 0;) {
        const dt = min(0.01, left);
        advance(p, keys, dt);
        keys.use = false;
        left -= dt;
      }
    }
    frames.push({
      before: snapshot(before),
      after: snapshot(after),
      time: (frame + 1) / 30,
      key: frame >= 30 && frame <= 38,
    });
  }
  return frames;
}
function replayFov(aspect) {
  // Ensure both rails remain visible on near-square and narrow panels.
  return clamp((2 * Math.atan(1.13 / aspect) * 180) / PI, 68, 116);
}

// math.js
const add = (a, b) => a.map((x, i) => x + b[i]),
  sub = (a, b) => a.map((x, i) => x - b[i]);
const mul = (a, s) => a.map((x) => x * s),
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
function product(a, b) {
  const m = new Float32Array(16);
  for (let j = 0; j < 16; j += 4)
    for (let i = 0; i < 4; i++)
      m[j + i] = a[i] * b[j] + a[i + 4] * b[j + 1] + a[i + 8] * b[j + 2] + a[i + 12] * b[j + 3];
  return m;
}
const viewMatrix = (p, r, u, f) => [
  r[0],
  u[0],
  -f[0],
  0,
  r[1],
  u[1],
  -f[1],
  0,
  r[2],
  u[2],
  -f[2],
  0,
  -dot(r, p),
  -dot(u, p),
  dot(f, p),
  1,
];
function projection(aspect, tan) {
  const n = 0.045,
    f = 600;
  return [
    1 / (aspect * tan),
    0,
    0,
    0,
    0,
    1 / tan,
    0,
    0,
    0,
    0,
    -(f + n) / (f - n),
    -1,
    0,
    0,
    (-2 * f * n) / (f - n),
    0,
  ];
}
function sunlightMatrix(sun) {
  const origin = mul(sun, 120),
    f = mul(sun, -1),
    r = unit(cross(f, [0, 1, 0])),
    u = cross(r, f);
  return product(
    [1 / 44, 0, 0, 0, 0, 1 / 44, 0, 0, 0, 0, -1 / 120, 0, 0, 0, 0, 1],
    viewMatrix(origin, r, u, f),
  );
}
function rng(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// A separate gesture for the ten-metre jump. Never override a ladder grip.
// Reach forward on take-off, sweep out against the water, then fold the
// elbows and draw both hands down past the chest.
function diveRig(p, eye, front, right, up) {
  if (p.travel || (!p.plunge && !(p.impact > 2.28))) return null;
  const out = new Float32Array(128);
  const t = p.plunge ? 0 : 3.6 - p.impact;
  const stretch = p.plunge ? ease(0.015, 0.52, p.airTime) : 1;
  const spread = ease(0.02, 0.71, t),
    tuck = ease(0.43, 1.32, t);
  const reach = stretch * (1 - tuck);
  for (const side of [-1, 1]) {
    const group = side === -1 ? 0 : 64;
    const R = mul(right, side);
    const at = (x, y, z) => add(add(add(eye, mul(R, x)), mul(up, y)), mul(front, z));
    const shoulder = at(0.181, -0.258, -0.128);
    const wrist = at(
      0.27 - 0.132 * reach + 0.266 * spread,
      -0.684 + 0.487 * reach - 0.079 * spread,
      0.049 + 0.384 * reach - 0.087 * spread,
    );
    const span = sub(wrist, shoulder),
      axis = unit(span),
      distance = Math.hypot(...span);
    const pole = add(R, mul(up, -1.12)),
      bend = unit(sub(pole, mul(axis, dot(axis, pole))));
    const projection = (distance * distance + 0.327 ** 2 - 0.287 ** 2) / (2 * distance);
    const elbow = add(
      add(shoulder, mul(axis, projection)),
      mul(bend, Math.sqrt(max(0, 0.327 ** 2 - projection ** 2))),
    );
    const aim = unit(add(front, add(mul(R, -0.34 + 0.78 * spread), mul(up, 0.14 - 0.56 * spread))));
    const lateral = unit(sub(R, mul(aim, dot(R, aim))));
    const normal = mul(cross(aim, lateral), -side);
    out.set(segment(shoulder, elbow), group);
    out.set(segment(elbow, wrist), group + 16);
    out.set(axes(aim, normal, lateral, wrist), group + 32);
    // A zero fourth matrix selects the flat hand mesh in the vertex pass.
  }
  return out;
}

// climbing.js
// Local +X is forward through the palm, Y follows the steel tube, and Z points
// toward the outside of each hand. Each support interval is fixed in world space.
function handContact(t, sign) {
  const left = sign < 0;
  const reach = ease(left ? 0.02 : 0.105, left ? 0.255 : 0.342, t);
  const release = ease(left ? 1.885 : 2.055, left ? 2.245 : 2.43, t);
  const first = ease(left ? 0.495 : 0.855, left ? 0.813 : 1.161, t);
  const second = ease(left ? 1.207 : 1.575, left ? 1.532 : 1.86, t);
  const u = left ? 0.015 + 0.52 * first + 0.515 * second : 0.15 + 0.665 * first + 0.405 * second;
  const lift = sin(PI * first) ** 2 + sin(PI * second) ** 2;
  return { u, lift, weight: reach * (1 - release) };
}
function axes(x, y, z, p) {
  return [...x, 0, ...y, 0, ...z, 0, ...p, 1];
}
function segment(a, b) {
  const v = sub(b, a),
    i = unit(cross(v, [0, 0, 1])),
    j = unit(cross(i, v));
  return axes(i, v, j, a);
}
const blankRig = new Float32Array(8 * 16);
function armRig(p) {
  const m = p.travel;
  if (!m?.rail || m.elapsed < m.approach) return blankRig;
  const out = new Float32Array(128),
    s = m.s;
  for (const hand of [-1, 1]) {
    const { weight, u, lift } = handContact(m.t, hand);
    if (weight < 0.001) continue;
    const grip = railPoint(s, m.z, hand, u);
    const a = grip.a * weight;
    const x = [s * cos(a), -sin(a), 0],
      y = [s * sin(a), cos(a), 0],
      z = [0, 0, s * hand];
    const retreat = 1 - weight;
    const palm = [
      mix(p.x - 0.06 * s, grip.x, weight),
      mix(p.y - 0.68, grip.y, weight),
      mix(p.z + 0.29 * s * hand, grip.z, weight),
    ];
    const relief = 0.079 * lift + 0.032 * sin(weight * PI);
    const at = add(sub(palm, mul(x, relief)), mul(z, 0.024 * lift));
    const wrist = add(add(at, mul(x, -0.103)), mul(y, -0.031));
    const shoulder = [p.x - 0.032 * s, p.y - 0.244, p.z + 0.185 * hand * s];
    const span = sub(wrist, shoulder),
      axis = unit(span),
      distance = max(0.001, Math.hypot(...span));
    // Two-link inverse kinematics with the elbow bend biased out and down.
    const pole = [-0.4 * s, -1, 0.62 * hand * s],
      bend = unit(sub(pole, mul(axis, dot(axis, pole))));
    const upper = 0.327,
      fore = 0.287;
    const along = min(
      distance,
      (distance * distance + upper * upper - fore * fore) / (2 * distance),
    );
    const h = Math.sqrt(max(0, upper * upper - along * along));
    const elbow = add(
      add(
        shoulder,
        mul(axis, distance > upper + fore ? (distance * upper) / (upper + fore) : along),
      ),
      mul(bend, h),
    );
    const base = hand < 0 ? 0 : 64;
    out.set(segment(shoulder, elbow), base);
    out.set(segment(elbow, wrist), base + 16);
    out.set(axes(x, y, z, at), base + 32);
    // Open around a hinge through the row of knuckles, then curl back onto the tube.
    const curl = 0.84 * lift + 1.05 * retreat;
    const xx = add(mul(x, cos(curl)), mul(z, sin(curl))),
      zz = sub(mul(z, cos(curl)), mul(x, sin(curl)));
    const knuckles = add(at, add(mul(x, -0.026), mul(z, 0.044)));
    out.set(axes(xx, y, zz, sub(knuckles, add(mul(xx, -0.026), mul(zz, 0.044)))), base + 48);
  }
  return out;
}

// Build the two mirrored neoprene sleeves once. Only the bone transforms change.
function makeSleeves(tube, path) {
  const suit = 0x163338,
    seam = 0x38565a,
    glove = 0x244448,
    pad = 0x132a2f,
    trim = 0xea994c;
  for (const start of [20, 24]) {
    const sleeve = (part, lo, hi, r, t, c) =>
      tube([0, lo, 0], [0, hi, 0], r, c, start + part, 14, t, true);
    sleeve(0, -0.02, 0.99, 0.064, 0.047, suit);
    sleeve(0, 0.94, 1.08, 0.048, 0.047, pad);
    sleeve(1, -0.06, 0.23, 0.046, 0.052, suit);
    sleeve(1, 0.23, 0.83, 0.052, 0.033, suit);
    sleeve(1, 0.76, 0.865, 0.037, 0.036, pad);
    sleeve(1, 0.82, 0.85, 0.037, 0.037, trim);
    sleeve(1, 0.865, 1.045, 0.036, 0.031, glove);
    for (const r of [0.7, 0.73, 0.76]) sleeve(1, r, r + 0.012, 0.039, 0.039, seam);
    const palm = start + 2,
      digits = start + 3;
    tube([-0.112, -0.031, 0], [-0.065, -0.007, 0.005], 0.03, glove, palm, 14, 0.039);
    tube([-0.055, -0.042, 0.008], [-0.056, 0.033, 0.008], 0.029, glove, palm, 14, 0.033);
    tube([-0.04, -0.036, 0.023], [-0.04, 0.037, 0.023], 0.023, pad, palm, 12, 0.028);
    // Thumb opposes the four jointed fingers on the inner side of the handrail.
    path(
      [
        [-0.074, 0.015, -0.007],
        [-0.051, 0.047, -0.022],
        [-0.019, 0.054, -0.039],
        [0.006, 0.047, -0.043],
      ],
      0.014,
      glove,
      palm,
      10,
    );
    for (let i = 0; i < 4; i++) {
      const h = 0.033 - i * 0.022,
        r = 0.0119 - i * 0.0005;
      const joint = [-0.026, h, 0.044];
      tube([-0.066, h - 0.006, 0.013], joint, r * 1.43, glove, palm, 10, r * 1.18);
      const arc = [
        joint,
        [-0.001, h, 0.046],
        [0.025, h - 0.002, 0.037],
        [0.042, h - 0.004, 0.014],
        [0.045, h - 0.006, -0.006 + i * 0.003],
      ];
      for (let j = 0; j < 4; j++) {
        tube(
          arc[j],
          arc[j + 1],
          r * (1.08 - j * 0.068),
          j < 2 ? glove : pad,
          digits,
          10,
          r * (1.04 - j * 0.068),
        );
      }
      path(
        [
          [-0.075, h - 0.006, 0.014],
          [-0.054, h, 0.035],
          [-0.027, h, 0.049],
        ],
        0.0023,
        seam,
        palm,
        5,
      );
    }
    // Small rubber pull tab on the back of the cuff.
    tube([-0.028, -0.02, 0.005], [-0.031, 0.038, 0.01], 0.005, trim, start + 1, 6);
  }
}

// contact.js
// The app and browser synthesize the same short contact sounds, with no audio files to fetch.
function contactSound(code, hz = 24000) {
  const water = code === 1,
    metal = code === 2;
  const data = new Float32Array(
    Math.round(hz * (code === 4 ? 1.76 : water ? 0.36 : metal ? 0.235 : 0.185)),
  );
  const rand = rng(430 + code);
  let lo = 0,
    hi = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / hz,
      n = rand() - 0.5;
    lo += 0.095 * (n - lo);
    hi += 0.41 * (n - hi);
    const tap = sin(2 * PI * t * (metal ? 265 : 117)) * Math.exp(-41 * t);
    const ring = (sin(2 * PI * t * 691) + 0.4 * sin(2 * PI * t * 1264)) * Math.exp(-22 * t);
    const env = min(1, t * 400, (data.length - i) / 360);
    if (code === 4) {
      const entry = 0.72 * hi * Math.exp(-8 * t) + 1.84 * lo * Math.exp(-3.25 * t);
      const bubble = Math.sin(2 * PI * (104 * t - 22 * t * t)) * Math.exp(-10 * t) * 0.13;
      const foam = lo * (1.2 + 0.38 * sin(t * 29)) * t * Math.exp(-2.44 * t);
      data[i] = env * clamp(entry + foam + bubble, -0.98, 0.98);
      continue;
    }
    data[i] =
      env *
      (water
        ? (0.33 * hi + 0.29 * lo) * Math.exp(-9 * t)
        : (metal ? 0.018 * ring + 0.044 * tap : 0.079 * tap) +
          0.53 * lo * Math.exp(-34 * t) +
          0.165 * hi * Math.exp(-51 * t));
  }
  return data;
}

// world.js
// The entire site is built procedurally, with a single interleaved static mesh.
// 0 limewash, 1 wet paving, 2 glaze, 3 metal, 4 timber, 5 basalt,
// 6 tungsten, 7 smoked glass, 8 cloth, 9 mosaic, 10 foliage, 11 painted signs.
function makeWorld() {
  const data = [],
    rand = rng(7609),
    tau = 2 * PI,
    cache = new Map();
  obstacles.length = 0;
  const ivory = 0xeee4c9,
    white = 0xfff7df,
    blue = 0x146068,
    navy = 0x133344,
    iron = 0x283e42,
    brass = 0xc49254,
    red = 0xc74624,
    rust = 0xa93f23,
    chrome = 0xb6cbd0,
    teak = 0x965132,
    lamp = 0xffbf65;
  function vertex(p, n, col, mat, ao) {
    if (!cache.has(col))
      cache.set(col, [(col >> 16) / 255, ((col >> 8) & 255) / 255, (col & 255) / 255]);
    data.push(...p, ...n, ...cache.get(col), mat, ao);
  }
  function tri(a, b, c, col, m = 0, ao = 1, n = unit(cross(sub(b, a), sub(c, a)))) {
    vertex(a, n, col, m, ao);
    vertex(b, n, col, m, ao);
    vertex(c, n, col, m, ao);
  }
  function quad(a, b, c, d, col, m = 0, ao = 1) {
    const n = unit(cross(sub(b, a), sub(c, a)));
    tri(a, b, c, col, m, ao, n);
    tri(a, c, d, col, m, ao, n);
  }
  function box(x, y, z, w, h, d, col, m = 0, rot = 0, ao = 1) {
    const a = cos(rot),
      b = sin(rot);
    function pt(i, j, k) {
      return [
        x + 0.5 * (i * w * a + k * d * b),
        y + j * h * 0.5,
        z + 0.5 * (k * d * a - i * w * b),
      ];
    }
    const A = pt(-1, -1, -1),
      B = pt(1, -1, -1),
      C = pt(1, -1, 1),
      D = pt(-1, -1, 1),
      E = pt(-1, 1, -1),
      F = pt(1, 1, -1),
      G = pt(1, 1, 1),
      I = pt(-1, 1, 1);
    quad(E, I, G, F, col, m, ao);
    quad(A, B, C, D, col, m, ao * 0.58);
    quad(A, D, I, E, col, m, ao);
    quad(B, F, G, C, col, m, ao);
    quad(D, C, G, I, col, m, ao);
    quad(A, E, F, B, col, m, ao);
  }
  function tube(a, b, r, col, m = 3, N = 8, r2 = r, cap = true) {
    const v = unit(sub(b, a)),
      i = unit(cross(v, Math.abs(v[1]) < 0.89 ? [0, 1, 0] : [1, 0, 0])),
      j = cross(v, i);
    let na = i,
      pa = add(a, mul(i, r)),
      pb = add(b, mul(i, r2));
    for (let k = 1; k <= N; k++) {
      const t = (k * tau) / N,
        nb = add(mul(i, cos(t)), mul(j, sin(t))),
        pc = add(a, mul(nb, r)),
        pd = add(b, mul(nb, r2));
      const q = mul(v, (r - r2) / max(0.0001, Math.hypot(...sub(b, a)))),
        n = unit(add(na, q)),
        o = unit(add(nb, q));
      vertex(pa, n, col, m, 1);
      vertex(pc, o, col, m, 1);
      vertex(pd, o, col, m, 1);
      vertex(pa, n, col, m, 1);
      vertex(pd, o, col, m, 1);
      vertex(pb, n, col, m, 1);
      if (cap) {
        tri(a, pc, pa, col, m, 1, mul(v, -1));
        tri(b, pb, pd, col, m, 1, v);
      }
      na = nb;
      pa = pc;
      pb = pd;
    }
  }
  function cyl(x, z, y, h, r, col, m = 3, N = 16, r2 = r) {
    tube([x, y, z], [x, y + h, z], r, col, m, N, r2);
  }
  function path(pts, r, col, m = 3, n = 6) {
    for (let j = 1; j < pts.length; j++) tube(pts[j - 1], pts[j], r, col, m, n, r, false);
  }
  function hoop(x, y, z, r, thick, col, plane = "y", n = 32) {
    const a = [];
    for (let j = 0; j <= n; j++) {
      let s = sin((j * tau) / n) * r,
        c = cos((j * tau) / n) * r;
      a.push(
        plane === "x" ? [x, y + c, z + s] : plane === "z" ? [x + s, y + c, z] : [x + c, y, z + s],
      );
    }
    path(a, thick, col);
  }
  function guardRail(x, z, X, Z, y = 0, h = 1.02) {
    const n = Math.ceil(Math.hypot(X - x, Z - z) / 1.95);
    for (let j = 0; j <= n; j++) {
      const u = mix(x, X, j / n),
        v = mix(z, Z, j / n);
      cyl(u, v, y, h, 0.032, iron, 3, 6);
      cyl(u, v, y, 0.11, 0.064, brass, 3, 6);
    }
    for (const t of [0.25, 0.55, 1])
      tube(
        [x, y + h * t, z],
        [X, y + h * t, Z],
        t === 1 ? 0.036 : 0.012,
        t === 1 ? brass : iron,
        3,
        6,
      );
  }
  function ring(x, y, z, side) {
    for (let j = 0; j < 32; j++) {
      let pt = (t) => [x, y + 0.37 * cos((t * tau) / 32), z + 0.37 * sin((t * tau) / 32)];
      tube(pt(j), pt(j + 1), 0.085, j % 8 < 2 ? white : red, 8, 8, 0.085, false);
    }
    hoop(x + side * 0.005, y, z, 0.487, 0.011, ivory, "x");
  }
  // A saltwater basin with a glazed inset border and a brass depth strip.
  for (const s of [-1, 1]) {
    // Keep the top faces short so the near plane never clips one very long diagonal.
    box(12.5 * s, -2.05, 0, 9, 3.9, 46, 0xc5b8a3, 1);
    box(0, -2.05, 19.5 * s, 16, 3.9, 7, 0xc5b8a3, 1);
    for (let z = -22; z <= 22; z += 2) {
      box(12.5 * s, -0.06, z, 9, 0.12, 2, 0xc5b8a3, 1);
    }
    for (let x = -7; x <= 7; x += 2) box(x, -0.06, 19.5 * s, 2, 0.12, 7, 0xc5b8a3, 1);
    // A narrow strip of grooved hardwood beyond the drainage channel.
    for (let j = 0; j < 17; j++) {
      const z = -16 + 2 * j;
      box(9.213 * s, 0.004, z, 1.247, 0.017, 1.993, 0xaf7245, 4);
    }
    for (const x of [8.602, 9.826]) box(x * s, 0.013, 0, 0.024, 0.011, 33.98, brass, 3);

    box(s * 8, -1.8, 0, 0.012, 3.54, 32, 0x57afac, 2);
    box(0, -1.8, s * 16, 16, 3.54, 0.013, 0x69b6ad, 2);
    box(s * 8.155, 0.024, 0, 0.37, 0.075, 32.72, white, 2);
    box(0, 0.024, s * 16.155, 15.95, 0.075, 0.37, white, 2);
    box(s * 8.48, 0.004, 0, 0.2, 0.014, 32.95, iron, 3);
    box(0, 0.004, s * 16.48, 17.16, 0.014, 0.2, iron, 3);
    for (let j = -16.4; j < 16.4; j += 0.095)
      box(s * 8.48, 0.013, j, 0.19, 0.008, 0.045, 0x879497, 3);
    for (let j = -8.5; j < 8.5; j += 0.095)
      box(j, 0.013, s * 16.48, 0.045, 0.008, 0.19, 0x879497, 3);
    for (const y of [-0.12, -0.53, -0.61, -3.33]) {
      box(s * 7.985, y, 0, 0.022, 0.055, 32, navy, 2);
      box(0, y, s * 15.985, 15.99, 0.055, 0.022, navy, 2);
    }
    for (let z = -14; z <= 14; z += 4) {
      tube([s * 7.98, -1.19, z], [s * 7.9, -1.19, z], 0.172, brass);
      tube([s * 7.89, -1.19, z], [s * 7.88, -1.19, z], 0.127, 0xaffffa, 6);
    }
    guardRail(s * 16.68, -22.73, s * 16.68, 20.77);
    guardRail(5.25 * s, -22.73, 16.68 * s, -22.73);
    guardRail(5.23 * s, -22.73, 5.23 * s, -19.74, 1.12);
    guardRail(5.24 * s, -19.74, 5.24 * s, -16.98, 0, 1.03);
    for (let j = 0; j < 7; j++) {
      const x = s * 5.23,
        z = -17.15 - j * 0.4;
      cyl(x, z, 0.16 * (j + 1), 1, 0.025, iron, 3, 6);
    }
    tube([s * 5.23, 1.03, -16.94], [s * 5.23, 2.14, -19.75], 0.037, brass);
  }
  for (let j = 0; j < 7; j++) {
    const h = 0.16 * (1 + j),
      z = -17.15 - 0.4 * j;
    box(0, h / 2, z, 10.6, h, 0.4, ivory, 1);
    box(0, h, z + 0.17, 10.62, 0.01, 0.052, brass, 3);
  }
  box(0, 0.56, -21.375, 10.6, 1.12, 3.25, 0xb6865d, 4);
  guardRail(-5.23, -22.73, 5.23, -22.73, 1.12);
  guardRail(-16.68, 20.8, 16.68, 20.8);
  for (let z = -15; z <= 15; z += 2) box(0, floorY - 0.1, z, 16, 0.2, 2, 0xa6dbcd, 9);
  for (const [s, z] of LADDERS) {
    for (const hand of [-1, 1]) {
      // Sweep a shared ring around the crown so adjacent faces meet exactly.
      const d = hand * s * rail.halfWidth,
        segments = 20;
      let previous = null;
      function ring({ x, y, z, a }) {
        const band = [];
        for (let k = 0; k <= segments; k++) {
          const t = (k * tau) / segments,
            n = [s * cos(a) * cos(t), -sin(a) * cos(t), sin(t)];
          band.push([add([x, y, z], mul(n, 0.034)), n]);
          if (previous && k > 0) {
            const A = previous[k - 1],
              B = band[k - 1],
              C = band[k],
              D = previous[k];
            for (const [pt, normal] of [A, B, C, A, C, D]) vertex(pt, normal, chrome, 3, 1);
          }
        }
        previous = band;
      }
      // Keep the upright triangles short where the near plane can cross them.
      for (let j = 0; j < 32; j++) ring(railPoint(s, z, hand, mix(-2.48, rail.start, j / 32)));
      for (let j = 0; j <= 48; j++)
        ring(railPoint(s, z, hand, rail.start + (rail.radius * PI * j) / 48));
      const mount = s * (rail.x + 2 * rail.radius);
      for (let j = 1; j <= 6; j++) ring({ x: mount, y: rail.start * (1 - j / 6), z: z + d, a: PI });
      cyl(mount, z + d, 0, 0.09, 0.078, chrome, 3, 20);
    }
    for (let j = 0; j < 8; j++)
      box(rail.x * s, -0.17 - rail.rung * j, z, 0.14, 0.048, 2 * rail.halfWidth, chrome, 3);
  }
  // The east pavilion has a cantilevered circular canopy, a timber ceiling and an open arcade.
  for (const [y, r, h, col, m] of [
    [3.7, 5.74, 0.12, teak, 4],
    [3.82, 5.83, 0.34, ivory, 0],
    [4.16, 5.85, 0.098, blue, 3],
    [4.26, 5.73, 0.075, ivory, 0],
    [4.32, 4.92, 0.085, navy, 3],
  ]) {
    cyl(15, -8.6, y, h, r, col, m, 64);
  }
  for (let j = 0; j <= 48; j++) {
    let t = (j / 48) * tau,
      x = 15 + 5.4 * cos(t),
      z = -8.6 + 5.4 * sin(t);
    if (j % 6 === 0 && j < 48) {
      cyl(x, z, 0, 3.75, 0.103, blue, 3, 12, 0.074);
      cyl(x, z, 0, 0.28, 0.152, brass);
      solid(x, z, 0.19, 0.19);
    }
    if (j % 3 === 0) cyl(x, z, 3.56, 0.11, 0.124, lamp, 6);
    tube([15, 3.65, -8.6], [x, 3.65, z], 0.048, ivory, 0, 5);
  }
  for (let j = 0; j < 40; j++) {
    let a = (tau * j) / 40,
      x = 15 + 2.83 * cos(a),
      z = -8.6 + 2.83 * sin(a);
    box(x, 1.88, z, 0.466, 3.74, 0.1, j % 2 ? blue : 0x29515a, 7, -a + PI / 2);
    cyl(x, z, 0.06, 3.67, 0.025, brass, 3, 6);
  }
  for (let j = 0; j < 3; j++)
    cyl(15, -8.6, j * 0.35, 0.34, 3.2 - j * 0.09, j === 2 ? 0xd8ad79 : blue, j === 2 ? 4 : 2, 48);
  solid(15, -8.6, 5.8, 5.8);
  cyl(15, -8.6, 4.36, 1.64, 2.86, 0x194247, 7, 48);
  for (let j = 0; j < 28; j++)
    cyl(
      15 + 2.88 * cos((tau * j) / 28),
      -8.6 + 2.88 * sin((tau * j) / 28),
      4.4,
      1.66,
      0.035,
      ivory,
      3,
      6,
    );
  cyl(15, -8.6, 5.99, 0.23, 3.22, ivory, 0, 48);
  cyl(15, -8.6, 6.23, 0.11, 3.18, blue, 3, 48);
  cyl(15, -8.6, 6.3, 2.5, 0.042, brass);
  for (let j = 0; j < 8; j++) {
    const pt = (k, h) => [15 + k * 0.2, 8.62 - 0.9 * h - 0.017 * k, -8.6 + 0.125 * sin(k * 1.2)];
    quad(pt(j, 0), pt(j, 1), pt(j + 1, 1), pt(j + 1, 0), j < 2 ? ivory : red, 8);
  }
  // West bath houses. Each changing door has its own inset, grille, latch and enamel number plate.
  for (let i = 0; i < 12; i++) {
    const z = -13.75 + 2.5 * i;
    for (let k = 0; k < 6; k++) {
      box(-12.7, 2.94, z - 1.03 + 0.414 * k, 3.16, 0.075, 0.053, 0x663923, 4);
    }
    box(-11.2, 2.91, z, 0.1, 0.245, 2.5, 0x23484b, 3);
    box(-11.154, 2.83, z, 0.026, 0.025, 2.5, brass, 3);
    box(-15.56, 1.56, z, 2.65, 3.12, 2.5, 0xe3d7bc, 0);
    const c = [blue, 0x397c77, 0x125366, 0x397c77][i % 4];
    box(-14.19, 1.28, z, 0.11, 2.56, 1.37, iron, 3);
    box(-14.124, 1.24, z, 0.047, 2.4, 1.26, c, 4);
    for (let k = 0; k < 9; k++) box(-14.074, 1.84 + 0.054 * k, z, 0.08, 0.027, 1.04, blue, 3);
    box(-14.05, 1.58, z, 0.055, 0.28, 0.43, ivory, 11);
    box(-14.038, 1.01, z + 0.477, 0.09, 0.19, 0.05, brass, 3);
    box(-13.97, 0.09, z, 0.65, 0.18, 1.52, 0xb1a993, 1);
    box(-13.56, 3.14, z, 4.8, 0.22, 2.5, ivory);
    box(-11.14, 3.18, z, 0.08, 0.17, 2.5, blue, 3);
    box(-13.41, 2.986, z, 4.53, 0.08, 2.5, 0xa2744f, 4);
    if (i % 2 === 0) {
      cyl(-11.62, z - 1, 0, 3.11, 0.071, blue);
      cyl(-11.62, z - 1, 2.8, 0.19, 0.076, brass, 3, 10, 0.169);
      tube([-11.62, 2.56, z - 1], [-12.25, 2.99, z - 1], 0.039, blue);
      tube([-11.62, 2.56, z - 1], [-11.62, 2.99, z - 0.34], 0.034, blue);
      solid(-11.62, z - 1, 0.14, 0.14);
      cyl(-11.62, z - 1, 0, 0.25, 0.11, brass);
      ring(-11.52, 1.53, z - 1, 1);
    }
    cyl(-13.46, z, 2.77, 0.14, 0.112, brass);
    cyl(-13.46, z, 2.68, 0.11, 0.102, lamp, 6);
  }
  solid(-15.57, 0, 2.95, 30);
  function parasol(x, z, col) {
    cyl(x, z, 0, 2.84, 0.036, teak, 4);
    cyl(x, z, 0, 0.095, 0.32, iron);
    solid(x, z, 0.17, 0.17);
    for (let j = 0; j < 20; j++) {
      const at = (k, r, h) => [x + r * cos((k * tau) / 20), h, z + r * sin((k * tau) / 20)];
      const a = at(j, 1.79, 2.13),
        b = at(j + 1, 1.79, 2.13),
        c = at(j, 0.56, 2.68),
        d = at(j + 1, 0.56, 2.68);
      const shade = j % 2 ? col : ivory;
      quad(a, c, d, b, shade, 8);
      tri(c, [x, 2.81, z], d, shade, 8);
      quad(a, b, at(j + 1, 1.79, 1.997), at(j, 1.79, 1.997), shade, 8);
      tube([x, 2.41, z], a, 0.011, brass, 3, 5);
      tube([x, 2.76, z], a, 0.012, teak, 4, 5);
    }
    cyl(x, z, 2.81, 0.08, 0.065, brass);
  }
  function chair(x, z, s) {
    solid(x, z, 1.96, 0.73);
    for (let side of [-0.36, 0.36]) {
      const Z = z + side;
      path(
        [
          [x - s, 0.03, Z],
          [x - 0.82 * s, 0.36, Z],
          [x + 0.34 * s, 0.36, Z],
          [x + 0.84 * s, 1.12, Z],
        ],
        0.032,
        teak,
        4,
      );
      path(
        [
          [x + 0.83 * s, 0.03, Z],
          [x + 0.47 * s, 0.36, Z],
          [x - 0.98 * s, 0.36, Z],
        ],
        0.03,
        teak,
        4,
      );
    }
    for (let j = 0; j < 18; j++) {
      const X = x + s * (-0.954 + j * 0.109),
        Y = 0.37 + max(0, (j - 11) * 0.113);
      box(X, Y, z, 0.108, 0.077, 0.69, j % 5 === 1 ? 0xe6c389 : ivory, 8);
    }
  }
  for (const z of [1.2, 7.4, 14.7]) {
    parasol(13.56, z, z === 7.4 ? blue : rust);
    chair(12.65, z - 1.02, 1);
    chair(12.65, z + 1.02, 1);
    cyl(12.43, z, 0, 0.47, 0.044, brass);
    cyl(12.43, z, 0.47, 0.048, 0.345, ivory);
    cyl(12.53, z, 0.52, 0.217, 0.055, 0x669c96, 7);
    cyl(12.53, z, 0.73, 0.011, 0.055, white);
  }
  parasol(-14.2, -18.65, blue);
  chair(-13, -17.56, -1);
  chair(-13, -19.67, -1);
  function plant(x, z, h) {
    solid(x, z, 0.88, 0.88);
    cyl(x, z, 0, 0.77, 0.39, 0xac5436, 0, 14, 0.57);
    cyl(x, z, 0.72, 0.12, 0.595, 0xbb6646, 0);
    cyl(x, z, 0.845, 0.01, 0.53, iron, 5);
    for (let j = 0; j < 43; j++) {
      const t = j * 2.39996,
        v = 0.27 + rand() * 0.88,
        tip = 0.65 + h * (1.32 - v) * (0.7 + rand() * 0.65);
      let last;
      for (let k = 0; k <= 7; k++) {
        let p = k / 7,
          r = 0.85 * p * v * h,
          w = 0.135 * sin(PI * p) + 0.009;
        const f = (u) => [
          x + cos(t) * r + u * w * sin(t),
          0.76 + (tip - 0.76) * p + 0.59 * sin(p * PI),
          z + sin(t) * r - u * w * cos(t),
        ];
        if (last)
          quad(last[0], last[1], f(1), f(-1), [0x486e47, 0x466445, 0x7f9651, 0x41553d][j % 4], 10);
        last = [f(-1), f(1)];
      }
    }
  }
  for (const [x, z] of [
    [-12.9, 13.1],
    [-13, -6.1],
    [15.3, 4.1],
    [14.3, 11],
    [11.5, -16.3],
    [-14, 17.35],
  ])
    plant(x, z, 1.56);
  for (const s of [-1, 1])
    for (const z of [-21, -15, -5, 5, 15, 20]) {
      const x = s * 16.27;
      cyl(x, z, 0, 2.41, 0.045, iron);
      cyl(x, z, 0, 0.32, 0.1, blue);
      cyl(x, z, 2.36, 0.09, 0.152, brass);
      cyl(x, z, 2.45, 0.31, 0.113, lamp, 6);
      cyl(x, z, 2.76, 0.12, 0.21, blue, 3, 12, 0.06);
    }
  // Basalt islets and a striped light on a volcanic headland.
  function rock(x, y, z, r, h, depth, N = 7) {
    let lower;
    const offset = rand() * tau;
    for (const v of [0, 0.48, 0.86, 1]) {
      const row = [];
      for (let i = 0; i < N; i++) {
        const t = (i * tau) / N + offset + 0.07 * v,
          s = (1.15 - v * v * 0.74) * (0.8 + rand() * 0.37);
        row.push([
          x + r * s * cos(t) + v * h * 0.13,
          y + h * (v + 0.12 * rand()),
          z + depth * s * sin(t),
        ]);
      }
      if (lower)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N,
            c = [0x3b3934, 0x504941, 0x55524a, 0x615951][Math.floor(rand() * 4)];
          tri(lower[i], row[i], row[j], c, 5);
          tri(lower[i], row[j], lower[j], c, 5);
        }
      lower = row;
    }
    for (let i = 1; i < N - 1; i++) tri(lower[0], lower[i + 1], lower[i], 0x605948, 5);
  }
  const bx = 17,
    bz = -46;
  rock(bx, -3, bz, 8, 5.4, 8, 15);
  for (let i = 0; i < 78; i++) {
    const t = rand() * tau,
      d = 4 + rand() * 12;
    rock(
      bx + cos(t) * d,
      -2.4,
      bz + sin(t) * d * 0.56,
      1 + rand() * 3,
      1.95 + (1 - d / 19) * rand() * 3.27,
      1 + rand() * 2,
    );
  }
  for (let i = 0; i < 34; i++)
    rock(
      (i % 2 ? 1 : -1) * (23 + rand() * 13),
      -3,
      rand() * 50 - 21,
      2 + rand() * 3,
      2.6 + rand() * 2.4,
      1.5 + rand() * 4,
    );
  const beacon = (y, h, r, c, m = 0, r2 = r) => cyl(bx, bz, y, h, r, c, m, 40, r2);
  beacon(1, 2.1, 3.7, ivory);
  beacon(3, 0.4, 3.8, iron, 3);
  for (let i = 0; i < 5; i++)
    beacon(3.4 + 2.1 * i, 2.1, 2.5 - i * 0.2, i % 2 ? red : ivory, 0, 2.3 - i * 0.2);
  for (let i = 0; i < 4; i++)
    box(bx - 0.6, 4.42 + i * 2.1, bz + 2.22 - 0.2 * i, 0.44, 0.91, 0.42, iron, 7, -0.37);
  beacon(13.9, 0.38, 1.56, ivory, 0, 2.4);
  beacon(14.28, 0.2, 2.46, navy, 3);
  beacon(14.48, 0.9, 1.35, rust);
  beacon(15.38, 1.88, 1.3, 0xffab4c, 6);
  for (let i = 0; i < 16; i++) {
    const t = (i * tau) / 16;
    cyl(bx + 2.34 * cos(t), bz + 2.34 * sin(t), 14.4, 1.1, 0.035, iron, 3, 5);
    cyl(bx + 1.33 * cos(t), bz + 1.33 * sin(t), 15.38, 1.95, 0.055, navy, 3, 6);
  }
  for (let h of [14.9, 15.5]) hoop(bx, h, bz, 2.34, 0.04, iron);
  beacon(17.26, 0.16, 1.78, iron);
  beacon(17.42, 1.09, 1.79, red, 3, 0.17);
  beacon(18.5, 1.73, 0.067, brass, 3);
  // Distant ridges, a gap to the west, and late boats coming home.
  for (let layer = 0; layer < 3; layer++) {
    let last;
    for (let j = 0; j <= 480; j++) {
      const t = (j * tau) / 480,
        r = 118 + layer * 74 + 9 * sin(t * 26);
      const h =
        (13 + layer * 5 + 5 * sin(t * 11 + layer) + sin(t * 38) * 2 + rand() * 3 + 6 * cos(t * 7)) *
        clamp((1 - cos(t - 0.12)) * 7, 0, 1);
      let a = [-sin(t) * r, -4, -cos(t) * r],
        b = [a[0], h, a[2]];
      if (last) quad(last[0], last[1], b, a, 0x3a5056, 5);
      last = [a, b];
    }
  }
  for (const [x, z, size] of [
    [-24, -61, 1.2],
    [2, -89, 0.88],
    [55, -17, 1],
    [-46, 42, 1.38],
    [14, 56, 0.88],
  ]) {
    let p = (a, b) => [x + a * size, b * size, z];
    tube(p(-3, 0.25), p(3, 0.25), 0.57 * size, ivory, 0, 8, 0.37 * size);
    tube(p(0, 0.4), p(0, 9), 0.044 * size, iron);
    tri(p(-2.78, 1), p(-0.13, 8.67), p(-0.13, 1.23), white, 8);
    tri(p(0.14, 1.37), p(0.14, 7.75), p(2.68, 1.0), 0xeabd85, 8);
  }
  // Low strung bulbs between the pavilion and the south landing.
  for (const x of [-15.85, 15.85]) cyl(x, 19.77, 0, 4.48, 0.044, iron);
  for (const [x, z, X, Z, n] of [
    [-15.85, 19.77, 15.85, 19.77, 30],
    [15.85, 19.77, 14, -3.2, 22],
  ]) {
    const p = (t) => [mix(x, X, t), 4.33 - 1.14 * sin(PI * t) - 0.4 * t, mix(z, Z, t)];
    for (let j = 0; j < n; j++) {
      const a = p(j / n),
        b = p((j + 1) / n);
      tube(a, b, 0.012, iron, 3, 4);
      cyl(a[0], a[2], a[1] - 0.12, 0.12, 0.026, iron, 3, 5);
      cyl(a[0], a[2], a[1] - 0.21, 0.105, 0.053, lamp, 6, 7);
    }
  }
  // An open, counterbalanced lift carries the swimmer from the old signal
  // deck. Its shaft is a separate volume under the cantilevered board.
  {
    const { x, z, lip, gate, back, high: Y, half, low } = tower;
    const length = lip - gate;
    for (const side of [-1, 1]) {
      const X = x + side * (half + 0.14);
      solid(X, z, 0.19, 2.41);
      for (const Z of [z - 1.11, gate]) {
        box(X, 6.65, Z, 0.19, 11.45, 0.22, blue, 3);
        box(X + 0.088 * side, 5.95, Z, 0.03, 10, 0.088, brass, 3);
        box(X, 1.46, Z, 0.39, 0.68, 0.39, ivory);
        box(X, Y + 0.1, Z, 0.33, 0.33, 0.32, red, 3);
        cyl(X, Z, Y + 1.11, 0.16, 0.086, lamp, 6);
      }
      for (let i = 0; i < 5; i++) {
        const y = low + i * 1.72;
        tube([X, y, gate], [X, y + 1.72, z - 1.1], 0.065, ivory);
        tube([X, y, z - 1.1], [X, y + 1.72, gate], 0.065, ivory);
        box(X, y, z, 0.115, 0.13, 2.12, ivory, 3);
      }
      tube([X, Y - 3.82, gate], [x + side * 0.76, Y - 0.22, lip - 2.07], 0.116, blue);
      tube([X, Y - 3.72, gate], [x + side * 0.72, Y - 0.22, lip - 3.82], 0.055, ivory);
      box(x + side * 0.95, Y - 0.27, (gate + lip) * 0.5, 0.16, 0.22, length, blue, 3);
      guardRail(x + side * 0.9, gate, x + side * 0.9, lip - 0.64, Y);
      // Cable and sliding shoe.
      cyl(x + side * 0.83, z, 1, 10, 0.03, brass);
      box(x + side * 0.81, 0.06, z, 0.12, 0.22, 0.42, red, 12);
      box(X, 2.18, gate + 0.134, 0.18, 0.32, 0.08, iron, 3);
      box(X, 2.22, gate + 0.183, 0.11, 0.07, 0.012, 0x94ecc7, 6);
    }
    solid(x, z - 1.11, 1.98, 0.12);
    for (let i = 0; i < 6; i++) box(x, 1.56 + 1.69 * i, z - 1.11, 2.08, 0.21, 0.16, blue, 3);
    guardRail(x - 1, back - 0.22, x + 1, back - 0.22, Y);
    box(x, Y + 2.58, z, 2.32, 0.17, 2.37, ivory);
    box(x, Y + 2.73, z, 2.48, 0.15, 2.54, blue, 3);
    box(x, -0.084, z, 1.82, 0.164, 1.945, 0xc08756, 12);
    box(x, 0.005, gate - 0.07, 1.83, 0.02, 0.07, 0xe9b744, 12);
    box(x, Y - 0.125, (gate + lip) / 2, 2.13, 0.25, length, ivory);
    box(x, Y + 0.009, (gate + lip) / 2, 1.63, 0.018, length, 0x497475, 2);
    for (const t of [0.095, 0.21, 0.325, 1.48])
      box(x, Y + 0.024, lip - t, 1.65, 0.014, 0.045, t > 1 ? 0xe8b66a : white, 8);
    for (let j = 0; j < 4; j++)
      for (const side of [-1, 1])
        tube(
          [x, Y + 0.027, lip - 1.79 - 0.66 * j],
          [x + side * 0.21, Y + 0.027, lip - 2 - 0.66 * j],
          0.02,
          white,
          8,
        );
    // Inlaid 10 on the fascia.
    for (const [X, W] of [
      [-0.16, 0.031],
      [0.015, 0.031],
      [0.16, 0.031],
    ])
      box(x + X, Y - 0.136, lip + 0.018, W, 0.18, 0.025, navy, 3);
    for (const h of [-0.05, -0.218])
      box(x + 0.082, Y + h, lip + 0.018, 0.155, 0.026, 0.025, navy, 3);
  }
  // Float lines marking two narrow training lanes. Each segmented float
  // follows the surface at its own location.
  for (const x of [-5.42, 4.74]) {
    for (let j = 0; j < 160; j++) {
      const z = -16 + j * 0.2;
      tube(
        [x, H, z + 0.01],
        [x, H, z + 0.19],
        0.064,
        ((j / 5) | 0) % 2 ? ivory : j < 21 || j >= 140 ? red : blue,
        13,
        8,
      );
    }
    for (const side of [-1, 1]) {
      box(x + 1.27 * side, floorY + 0.013, 0, 0.14, 0.018, 27.88, 0x124868, 2);
      for (const z of [-13.88, 13.88])
        box(x + 1.27 * side, floorY + 0.015, z, 1.05, 0.018, 0.14, 0x124868, 2);
    }
  }
  // Tidal pool residents. Build a tapered silver body, a forked tail,
  // pectoral fins and two dark pin eyes. The fractional kind stores the ID.
  for (let j = 0; j < 92; j++) {
    const m = 15 + j * 0.005;
    const scale = 0.64 + 0.54 * rand(),
      at = (x, y, z) => [x * scale, y * scale, z * scale];
    let last;
    for (const [x, r] of [
      [-0.185, 0.009],
      [-0.113, 0.031],
      [-0.035, 0.059],
      [0.055, 0.073],
      [0.131, 0.054],
      [0.195, 0.009],
    ]) {
      const row = [];
      for (let k = 0; k < 9; k++)
        row.push(at(x, r * cos((tau * k) / 8), r * 0.54 * sin((tau * k) / 8)));
      if (last)
        for (let k = 0; k < 8; k++)
          quad(
            last[k],
            row[k],
            row[k + 1],
            last[k + 1],
            k === 0 || k === 7
              ? 0x316675
              : k === 1 || k === 6
                ? 0x75adba
                : k === 2 || k === 5
                  ? 0xdaf2ee
                  : 0xbbdfd4,
            m,
          );
      last = row;
    }
    for (const d of [-1, 1]) {
      tri(at(-0.16, 0.002, 0), at(-0.276, 0.083 * d, 0), at(-0.234, 0, 0), 0x86b7b0, m);
      tri(
        at(0.074, 0.009, 0.029 * d),
        at(0.006, -0.022, 0.034 * d),
        at(-0.052, -0.043, 0.089 * d),
        0x73968d,
        m,
      );
      tri(
        at(0.137, 0.014, 0.029 * d),
        at(0.158, 0.017, 0.024 * d),
        at(0.141, 0.034, 0.026 * d),
        0x021520,
        m,
      );
    }
    tri(at(0.076, 0.055, 0), at(-0.055, 0.112, 0), at(-0.106, 0.029, 0), 0x477d81, m);
  }
  // Two working ferries on separate tracks. Everything is authored in deck
  // space, including the forecastle, glazed wheelhouse and navigation lights.
  for (const m of [14, 16]) {
    const beam = 2.45;
    function station(x, w, l) {
      return [
        [x, -1.23, 0],
        [x, -0.53, w * 0.87],
        [x, 0.2, w],
        [x, l, w],
        [x, l, -w],
        [x, 0.2, -w],
        [x, -0.53, -w * 0.87],
      ];
    }
    let last;
    for (const [x, w, l] of [
      [-12, 1.4, 1.56],
      [-10, 2.35, 1.52],
      [6, beam, 1.52],
      [9, 1.97, 1.67],
      [11, 1.3, 1.83],
      [13, 0.02, 2.26],
    ]) {
      const row = station(x, w, l);
      if (last)
        for (let k = 0; k < 7; k++)
          quad(
            last[k],
            row[k],
            row[(k + 1) % 7],
            last[(k + 1) % 7],
            k === 3 ? 0x997154 : k === 2 || k === 4 ? navy : red,
            m,
          );
      else for (let k = 1; k < 6; k++) tri(row[0], row[k], row[k + 1], navy, m);
      last = row;
    }
    box(-1.54, 2.33, 0, 16.3, 1.67, 3.97, 0xe7dfce, m);
    box(-1.64, 3.26, 0, 16.69, 0.23, 4.32, red, m);
    box(3.6, 4.03, 0, 4.01, 1.48, 3.65, white, m);
    box(3.6, 4.85, 0, 4.45, 0.2, 4.02, navy, m);
    for (let side of [-1, 1]) {
      for (let j = 0; j < 13; j++)
        box(
          -8.56 + j * 1.17,
          2.44,
          side * 1.991,
          0.91,
          0.67,
          0.041,
          j % 4 === 2 ? 0xfeb957 : 0x14333c,
          m,
        );
      for (let j = 0; j < 4; j++)
        box(2.16 + j * 0.95, 4.19, side * 1.84, 0.76, 0.64, 0.061, 0x193746, m);
      for (let j = 0; j < 18; j++) cyl(-11 + j, side * 2.29, 1.49, 0.78, 0.039, chrome, m, 5);
      tube([-11, 2.27, side * 2.29], [6, 2.27, side * 2.29], 0.035, ivory, m);
      tube([-11, 1.38, side * 2.31], [6.9, 1.38, side * 2.42], 0.067, white, m);
      for (let j = 0; j < 6; j++) cyl(-9 + j * 2.9, side * 2.41, 0.39, 0.92, 0.164, iron, m, 8);
      box(-4.15, 3.96, side * 1.51, 3.7, 0.67, 0.83, 0xf39134, m);
    }
    // Foredeck equipment and the raised perimeter of the hull.
    for (const d of [-1, 1]) {
      const edge = [
        [6, 1.49, d * 2.445],
        [9, 1.64, d * 1.98],
        [11, 1.81, d * 1.31],
        [13, 2.23, d * 0.02],
      ];
      for (const p of edge) tube(p, add(p, [0, 0.81, 0]), 0.036, ivory, m, 6);
      for (const height of [0.03, 0.42, 0.81])
        path(
          edge.map((p) => add(p, [0, height, 0])),
          height < 0.1 ? 0.074 : 0.036,
          ivory,
          m,
        );
      for (const y of [1.58, 3.11])
        tube([-10, y, d * 2.02], [6.62, y, d * 2.02], 0.047, blue, m, 7);
      for (let j = 0; j < 16; j++) {
        let x = -9.23 + j * 0.99;
        tube([x, 1.54, d * 2.12], [x, 3.15, d * 2.12], 0.039, ivory, m, 6);
        if (j % 2 === 0)
          tube([x - 0.22, 0.75, d * 2.47], [x + 0.26, 0.75, d * 2.47], 0.063, chrome, m, 6);
      }
      for (let j = 0; j < 6; j++) {
        const x = -8 + j * 2.84;
        tube([x, 2.21, d * 2.33], [x + 0.44, 1.21, d * 2.51], 0.024, teak, m, 5);
        const pt = (k) => [
          x + 0.42 + 0.308 * cos((k * tau) / 14),
          0.98 + 0.308 * sin((k * tau) / 14),
          d * 2.56,
        ];
        for (let k = 0; k < 14; k++) tube(pt(k), pt(k + 1), 0.106, 0x15232b, m, 7);
      }
      for (const j of [-2, 2]) {
        tube([3.6, 7.54, 0], [3.6 + j * 2.36, 3.44, 1.86 * d], 0.017, chrome, m, 5);
      }
      cyl(8.09, 1.01 * d, 1.62, 0.43, 0.161, iron, m, 9);
      cyl(8.09, 1.01 * d, 2.04, 0.09, 0.22, iron, m, 9);
      box(-6.3, 4.29, d * 0.26, 0.2, 0.52, 0.21, 0xb7c5c1, m);
      tube([-9.61, 3.57, d * 1.92], [0.33, 3.57, d * 1.92], 0.041, ivory, m, 6);
    }
    cyl(9.74, 0, 1.81, 0.42, 0.42, iron, m, 12);
    cyl(9.74, 0, 2.23, 0.18, 0.53, red, m, 12);
    tube([11.5, 1.93, 0], [11.5, 4.18, 0], 0.047, ivory, m, 8);
    tri([11.48, 4.12, 0], [11.48, 3.48, 0], [10.24, 3.77, 0.12], red, m);
    for (let i = 0; i < 3; i++) box(5.63, 4.18, (i - 1) * 1.1, 0.041, 0.72, 0.93, 0x193746, m);
    cyl(-1.44, 0, 3.31, 2.69, 0.621, blue, m, 15);
    cyl(-1.44, 0, 5.13, 0.33, 0.643, white, m, 15);
    cyl(-1.44, 0, 5.72, 0.35, 0.652, iron, m, 15);
    cyl(3.6, 0, 4.82, 3.02, 0.066, chrome, m, 8);
    for (const y of [5.73, 6.97]) tube([3.6, y, -1], [3.6, y, 1], 0.047, ivory, m);
    cyl(3.6, 0, 7.83, 0.19, 0.105, lamp, m, 6);
  }
  // Flat diving gloves use the climbing sleeve bones with a distinct open hand.
  for (const m of [28, 29]) {
    tube([-0.024, 0, 0], [0.046, 0.001, 0], 0.033, 0x244448, m, 16, 0.045);
    for (let i = 0; i < 4; i++) {
      const z = (i - 1.5) * 0.021,
        tip = [0.167, 0.178, 0.168, 0.15][i],
        r = 0.0128 - 0.00065 * i;
      tube([0.024, 0, z * 0.65], [0.091, 0.001, z], r * 1.32, 0x244448, m, 12, r);
      tube([0.091, 0.001, z], [tip - 0.024, -0.002, z * 1.06], r, 0x244448, m, 12, r * 0.86);
      tube(
        [tip - 0.024, -0.002, z * 1.06],
        [tip, -0.007, z * 1.04],
        r * 0.86,
        0x162f35,
        m,
        12,
        r * 0.62,
      );
      tube([0.039, 0.026, z * 0.7], [0.095, 0.011, z], 0.002, 0x597473, m, 6);
    }
    path(
      [
        [0.018, 0, -0.02],
        [0.061, -0.009, -0.046],
        [0.107, -0.019, -0.054],
      ],
      0.016,
      0x183236,
      m,
      9,
    );
    tube([-0.009, 0, 0], [0.001, 0, 0], 0.034, 0xe59a4b, m, 14);
  }
  makeSleeves(tube, path);
  return new Float32Array(data);
}

// shaders.js
const header = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
precision highp sampler2D;
uniform mat4 vp,lightVP;
uniform vec3 eye,sun,fw,rt,up,ripple;
uniform float clock;
uniform vec2 size,shutter;
uniform float cabin,impact,sharpness,smoothing,traffic;
float ferry(float track){
 return track>0.?mod(clock*3.75+108.,240.)-120.:120.-mod(clock*4.12+35.,240.);
}
// A low sun casts the near hull, its cabin, and wheelhouse across the
// channel. Project against the same timetable as the mesh and foam.
float ferryShade(vec3 p){
 float len=p.z+31.;
 if(traffic<.5||len<0.||len>110.)return 1.;
 vec3 v=p+sun*len/max(.1,-sun.z);
 float x=v.x-ferry(1.);
 float hull=1.-smoothstep(10.8,12.7,abs(x));
 float cabinTop=1.-smoothstep(7.78,8.61,abs(x+1.55));
 float bridge=1.-smoothstep(1.83,2.39,abs(x-3.6));
 float h=1.6+1.78*cabinTop+1.46*bridge;
 return 1.-.87*hull*(1.-smoothstep(h-.43,h+.43,v.y));
}
vec3 beacon(){return vec3(17.,16.26,-46.);}
vec3 sweep(){return vec3(sin(clock*.86-.53),-.09,cos(clock*.86-.53));}
float lanternBeam(vec3 p){
 vec3 light=p-beacon();
 float t=dot(light,sweep());
 float distanceToAxis=length(light-t*sweep());
 return smoothstep(0.,2.,t)*(1.-smoothstep(.16,.98,distanceToAxis/(1.07+.083*max(t,0.))))*exp(-max(t,0.)*.024);
}
 uniform float ev,bounce,flash,shafts,reflections,mirrored,lens;
uniform sampler2D noiseTex,worldTex,mirrorTex,depthTex;
uniform sampler2DShadow shade;
const float sea=-.20;
float sat(float x){return clamp(x,0.,1.);}
float hash(vec2 p){vec3 p3=fract(p.xyx*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
vec4 noiseAt(vec2 p){return texture(noiseTex,p);}
float grain(vec2 p){return noiseAt(p).x;}
float day(){return smoothstep(-.065,.28,sun.y);}
vec3 beam(){return mix(vec3(4.65,1.27,.29),vec3(3.87,2.64,1.69),day())*smoothstep(-.055,.048,sun.y);}
float lightAt(vec3 p){
 vec3 q=(lightVP*vec4(p,1.)).xyz*.5+.5;
 if(any(greaterThan(abs(q.xy-.5),vec2(.498))))return 1.;
 q.z-=.00014;
 vec2 o=vec2(.00036,0.);
 return ferryShade(p)*.25*(texture(shade,q+o.xyy)+texture(shade,q-o.xyy)+texture(shade,q+o.yxy)+texture(shade,q-o.yxy));
}
vec3 mist(vec3 d){
 float align=max(dot(d,sun),0.);
 return mix(vec3(.18,.235,.36),vec3(.52,.71,.83),day())+vec3(1.,.48,.18)*pow(align,6.)*(1.24-.74*day());
}
vec3 sky(vec3 d){
 float h=max(0.,d.y),ad=max(dot(d,sun),0.);
 vec3 a=mix(mist(d),mix(vec3(.024,.063,.18),vec3(.036,.212,.484),day()),1.-exp(-h*4.6));
 vec2 p=d.xz/(h+.023)*.024+clock*vec2(.00037,.00021);
 float clouds=grain(p*vec2(.81,1.9))*.74+grain(p*3.3)*.26;
 float mask=smoothstep(.51,.74,clouds)*smoothstep(.006,.115,h);
 a=mix(a,mix(vec3(.58,.275,.175),vec3(1.4,1.24,1.09),day())*(.6+.7*ad),mask*.85);
 a+=vec3(1.,.49,.13)*pow(ad,120.)*1.17+vec3(1.6,1.1,.48)*pow(ad,1450.)*1.25;
 a+=vec3(13.,10.,6.)*(1.-smoothstep(.008,.010,length(d-sun)));
 return a;
}
vec3 dive(vec3 c,float dist,vec3 d){
 vec3 tr=exp(-vec3(.61,.215,.16)*dist);
 return c*tr+vec3(.012,.26,.32)*(1.-tr)*(.42+.6*day()+.35*d.y);
}
vec3 film(vec3 c){
 c=max(vec3(0.),c);
 return clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.);
}
`;
const meshVS =
  header +
  `
layout(location=0)in vec3 pos;
layout(location=1)in vec3 normal;
layout(location=2)in vec3 paint;
layout(location=3)in float kind;
layout(location=4)in float occ;
uniform mat4 bones[8];
out vec3 P,N,C,L;
flat out int M;
void main(){
 P=pos;L=pos;N=normal;C=paint*paint*occ;M=int(kind+.1);
 if(M==12)P.y+=cabin;
 if(M==13){
    P.y+=.021*sin(P.z*2.5+clock*1.73)+.009*cos(P.z*5.7-clock);
    P.x+=.013*cos(P.z+clock*2.4);
    P.y-=.29*(1.-smoothstep(.24,1.06,length(P.xz-eye.xz)))*(1.-smoothstep(.33,.94,abs(eye.y-sea)));
 }
 if(M==14||M==16){
    if(traffic<.5){gl_Position=vec4(2.,2.,2.,1.);return;}
    float track=M==14?1.:-1.;
    float sizeM=M==14?1.:1.47;
    P*=sizeM;
    P.xz*=track;N.xz*=track;
    P.x+=ferry(track);P.z+=M==14?-31.:-74.;
    P.y+=.113*sin(1.38*clock+track)+.009*pos.x*sin(1.18*clock);
 }
 if(M==15){
    float idx=floor((kind-15.)*200.+.5);
    float g=step(59.5,idx);
    vec3 id=vec3(hash(vec2(idx,7.)),hash(vec2(idx,8.)),hash(vec2(idx,9.)));
    float a=(.252+.043*g)*clock+1.24*(id.x-.5)+.052*sin(1.3*clock+idx)+g*2.87;
    float w=3.69+id.z*1.69;
    vec3 center=vec3(w*sin(a),-1.42+(id.y-.5)*1.47+.18*cos(1.63*clock+idx),
      -6.12+g*12.22+(3.23+id.z*2.45)*cos(a));
    float swim=sin(clock*9.+idx+pos.x*14.);
    P.z+=swim*(.01+.059*smoothstep(.0,.24,-pos.x));
    P.y+=.014*sin(idx+clock*4.);
    mat2 rot=mat2(cos(a),-sin(a),sin(a),cos(a));
    P.xz=rot*P.xz;N.xz=rot*N.xz;
    P+=center;
 }
 if(M>=20){
   int palm=(M==28||M<24)?2:6;
   bool openHand=bones[palm+1][3].w==0.;
   if((M>=28&&!openHand)||((M==22||M==26)&&openHand)){
     gl_Position=vec4(2.,2.,2.,1.);return;
   }
   mat4 bone=bones[M>=28?palm:clamp(M-20,0,7)];
   if(bone[3].w==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
   P=(bone*vec4(pos,1.)).xyz;
   N=mat3(normalize(bone[0].xyz),normalize(bone[1].xyz),normalize(bone[2].xyz))*normal;
 }
 gl_Position=vp*vec4(P,1.);
}
`;
const meshFS =
  header +
  `
uniform mat4 bones[8];
in vec3 P,N,C,L;flat in int M;out vec4 pixel;
// Small, stable beads on the tube. Use analytic antialiasing so wet highlights
// fade smoothly into the average material as the camera pulls away.
vec2 beads(vec2 plane){
  vec2 uv=plane*89.,cell=floor(uv),delta=fract(uv)-.5;
  float salt=hash(cell),radius=.055+.16*salt;
  delta+=.45*(vec2(hash(cell+1.7),hash(cell+3.9))-.5);
  float aa=clamp(.4*length(fwidth(uv)),.016,.45);
  float mask=(1.-smoothstep(.11,.39,aa))*step(.67,salt);
  return mask*(1.-smoothstep(radius-aa,radius+aa,length(delta)))*delta/radius;
}
vec3 steelView(vec3 r,vec3 hit){
  // Analytic surroundings of the bath, from the dark underside of the
  // canopy to the long warm strip between the deck and the open sky.
  float east=r.x*sign(hit.x);
  float land=smoothstep(-.38,.25,east);
  float y=r.y+.046*abs(r.z);
  vec3 lower=mix(vec3(.035,.235,.23),vec3(.52,.33,.17),land)*(.52+.65*day());
  vec3 middle=mix(vec3(.05,.10,.135),vec3(.029,.048,.052),land);
  vec3 upper=mix(mist(r),vec3(.074,.24,.4),smoothstep(.0,.7,y));
  float hut=smoothstep(.06,.38,east)*smoothstep(.06,.21,y)*(1.-smoothstep(.45,.53,y));
  vec3 c=mix(lower,middle,smoothstep(-.21,-.025,y));
  c=mix(c,1.35*upper,smoothstep(.02,.16,y));
  c=mix(c,vec3(.038,.030,.023),hut*.93);
  c+=vec3(1.,.67,.36)*land*exp(-2800.*(y-.024)*(y-.024));
  c+=beam()*pow(max(0.,dot(r,sun)),180.)*2.7;
  return c;
}
float grid(vec2 p,float w){
 vec2 d=.5-abs(fract(p)-.5),f=max(vec2(.001),fwidth(p));
 vec2 edge=1.-smoothstep(vec2(w)-f*.45,vec2(w)+f*.55,d);
 return max(edge.x,edge.y)*(1.-smoothstep(.28,.88,max(f.x,f.y)));
}
void main(){
 if(mirrored>.5&&P.y<sea)discard;
 vec3 d=normalize(P-eye),n=normalize(N);if(dot(n,d)>0.)n=-n;
 float dist=length(P-eye),y=P.y;
 vec2 q=abs(n.y)>.63?P.xz:(abs(n.x)>.65?P.zy:P.xy);
 vec4 pattern=noiseAt(q*.177);
 float dirt=pattern.x,stain=grain(q*vec2(.26,.049)),micro=pattern.z-.5;
 vec3 col=C;float gloss=.03,polish=32.,ao=1.,metal=0.;
 if(M>=20){
   // Weave and flex creases stay in arm space as the wrist rotates.
   float cloth=noiseAt(L.xz*3.1+L.y*.83).z-.5;
   float fold=sin(46.*L.y+8.*cloth+32.*L.x);
   col*=.84+.34*cloth+.07*fold;
   gloss=.235;polish=112.;
   n=normalize(n+.064*vec3(cloth,.54*fold,cloth));
 }else if(M==1||M==2||M==9){
   vec2 cell=M==1?vec2(.62,.62):vec2(.142);
   vec2 id=floor(q/cell);float r=hash(id);
   if(M==9){
     float a=atan(P.x+.0001,P.z),radius=length(P.xz);
     float star=pow(abs(cos(a*4.)),4.)*2.4+1.42;
     if((radius<star&&sin(8.*a)>0.)||abs(radius-4.)<.09||abs(radius-4.3)<.043||
       abs(P.x)>7.55||abs(P.z)>15.55)col=vec3(.011,.092,.132);
   }
   float seam=grid(q/cell,M==1?.007:.021);
   col*=.87+.23*r+.25*(dirt-.5)+micro*.12;
   col=mix(col,vec3(.055,.082,.073),seam*.75);
   float slick=M==1?smoothstep(.39,.62,dirt+.13*stain):.66;
   gloss=(.085+.44*slick)*(1.-seam*.86);polish=36.+210.*slick;
   col*=1.-.36*slick;
   n=normalize(n+(pattern.yzw-.5)*.048+vec3(r-.5,0.,hash(id+5.)-.5)*.025);
   if(M==1&&y>-.1){
     vec2 bd=abs(P.xz)-vec2(8.,16.);
     float rim=max(bd.x,bd.y);
     float nearestPost=length(vec2(P.x+11.62,mod(P.z+17.25,5.)-2.5));
     ao*=.34+.66*smoothstep(.08,.57,nearestPost);
     ao*=1.-.44*smoothstep(10.94,12.15,-P.x)*(1.-smoothstep(14.7,15.6,abs(P.z)));
     float sunbed=length(max(abs(P.xz-vec2(12.65,clamp(round((P.z-1.2)/6.7),0.,2.)*6.7+1.2))-vec2(.92,1.05),vec2(0.)));
     ao*=.64+.36*smoothstep(.0,.64,sunbed);
     ao*=.66+.34*smoothstep(0.,.58,rim);
     ao*=.43+.57*smoothstep(0.,1.58,abs(P.x+14.2));
     ao*=.37+.63*smoothstep(2.9,4.3,length(P.xz-vec2(15.,-8.6)));
     if(rim>.68&&rim<.75)col=vec3(.045,.145,.14);
   }
 }else if(M==15){
   float glint=pow(sat(dot(n,normalize(vec3(.08,1.,-.22)-d))),28.);
   col*=1.52+glint*3.2;gloss=.76;polish=84.;
 }else if(M==13){gloss=.25;polish=79.;col*=1.35;}
 else if(M==3){
   gloss=.56;polish=121.;metal=.65;col*=.72+.41*stain;
   if(C.b>.4&&dist<4.5&&abs(P.x)>7.5&&abs(P.x)<8.6&&y<1.1&&y>sea){
     vec2 drops=beads(q);
     n=normalize(n+.45*vec3(drops.x,drops.y,-drops.x)+.005*(pattern.yzw-.5));
   }
 }
 else if(M==4){
   col*=.65+.55*grain(q*vec2(.1,1.8))+.19*micro;
   col*=1.-.5*grid(q/vec2(1.8,.136),.012);gloss=.14;polish=72.;
 }else if(M==5){
   col*=.5+dirt+micro*.27;
   n=normalize(n+.24*(pattern.yzw-.5));
   if(y<sea+.72){gloss=.15;col*=.5;}
 }else if(M==7){
   gloss=.51;polish=180.;metal=.34;
   col+=vec3(.52,.219,.046)*smoothstep(.47,.64,stain)*(.76-.46*day());
 }else if(M==8){col*=.94+.11*micro;ao=1.08;}
 else if(M==10){col*=.6+.7*dirt;gloss=.11;}
 else if(M==11){
   vec2 uv=vec2((mod(P.z,2.5)-1.25)*3.,(P.y-1.58)*5.8);
   if(abs(length(uv)-.56)<.072||abs(uv.x)<.078&&abs(uv.y)<.31)col=vec3(.024,.14,.16);
 }else{
   if(M==14||M==16){
     vec2 plate=vec2(L.x*.66,L.y*1.32);
     float seam=grid(plate,.006);
     col*=1.-.37*seam;
     float salt=grain(vec2(L.x*.61,.048*L.y+L.z*.13));
     col=mix(col,vec3(.31,.098,.041),.61*smoothstep(.61,.81,salt)*(1.-smoothstep(.61,1.82,L.y)));
     col*=.72+.28*smoothstep(.02,.95,L.y);
     if(L.y>1.6&&L.y<3.1&&C.r<.025)col+=.14*sky(reflect(d,n));
     gloss=.23;polish=72.;
   }
   col*=.78+.26*dirt+.11*micro+.22*(stain-.5);
   col*=1.-.24*smoothstep(.618,.83,stain);
   n=normalize(n+.072*(pattern.yzw-.5));
 }
 float sh=lightAt(P+normalize(N)*sign(dot(N,sun))*.022);
 float ndl=max(dot(sun,n),0.);
 vec3 halfV=normalize(sun-d);
 float spec=pow(sat(dot(n,halfV)),polish);
 float fres=pow(1.-sat(dot(-d,n)),5.);
 float edge=max(abs(P.x)-8.,abs(P.z)-16.);
 if(y<sea&&edge<.06&&M<20){
    vec2 w=P.xz+(P.y*sun.xz/max(.28,sun.y))*.54+P.y*.41;
    float ca=grain(w*.29+.025*clock)+grain(w.yx*.37-.036*clock);
    float lines=pow(sat(1.-abs(ca-1.02)*5.35),3.);
    col*=vec3(.39,1.07,1.21)*(.64+.86*lines+.36*day());
    col+=vec3(.033,.29,.29)*lines;
    sh=max(.49,sh);ndl=max(ndl,.43);gloss*=.11;
    ao*=.52+.48*smoothstep(0.,.84,abs(edge)+y+3.55);
 }
 if(M!=1&&M<20)ao*=.56+.44*smoothstep(0.,.5,abs(y));
 vec3 indirect=mix(vec3(.067,.106,.183),vec3(.178,.252,.358),day())*(.69+.31*n.y);
 indirect+=bounce*(vec3(.205,.125,.056)*(.56-.36*n.y)+
 vec3(.034,.18,.193)*exp(-abs(edge)*.39)*exp(-abs(y)*.26));
 vec3 color=col*(indirect*ao+beam()*ndl*sh)*mix(1.,.44,metal);
 color+=beam()*sh*gloss*spec*min(5.,polish*.042);
 vec3 skyRay=reflect(d,n);
 color+=gloss*(.15+fres*.61)*mix(vec3(.13,.09,.062),mist(skyRay),smoothstep(-.35,.29,skyRay.y))*ao;
 if(M==3&&C.b>.4&&abs(P.x)>7.5&&abs(P.x)<8.6&&y<1.1){
   vec3 reflected=steelView(skyRay,P);
   float rough=.89+.06*micro+.07*(stain-.5);
   float ambient=mix(.65,1.,sh);
   color=mix(color,color*.32+reflected*rough*ambient*(.78+.21*fres),smoothstep(sea-.35,sea+.05,y));
   color*=mix(vec3(.46,.8,.89),vec3(1.),smoothstep(sea-.24,sea+.02,y));
 }
 if(M==3&&dist<1.6){
   // Reuse the palm frames for local shadows on the steel as fingers close.
   float dl=distance(P,bones[2][3].xyz)+1.-bones[2][3].w;
   float dr=distance(P,bones[6][3].xyz)+1.-bones[6][3].w;
   color*=mix(.27,1.,smoothstep(.041,.114,min(dl,dr)));
 }
 if(M>=20){
   color+=col*vec3(.09,.175,.20)*(.4+day());
   color+=vec3(.076,.2,.195)*pow(fres,.69)*(.38+.58*day());
   color+=vec3(.36,.47,.47)*pow(sat(dot(n,normalize(vec3(.16,1.,-.12)-d))),54.)*.28;
 }
 if(M==7)color+=sky(skyRay)*.23;
 if(M==6){
   color=C*vec3(5.4,4.9,3.2);
   if(distance(P,beacon())<1.99)color*=.14+3.8*pow(max(0.,dot(-d,normalize(sweep()))),16.);
 }
 if(M==14||M==16){
    if(C.r>.8&&C.b<.18)color+=vec3(1.76,.71,.15)*(.7-.63*day());
    color+=C*(.07+.12*day());
 }
 if(M==15)color+=C*vec3(.13,.47,.55)*(.46+.94*abs(n.y));
 if(P.y>sea)color+=lanternBeam(P)*vec3(1.,.71,.34)*col;
 if(M==10||M==8)color+=col*.18*abs(dot(sun,n));
 if(y>-.1&&y<4.&&abs(P.x)<17.){
    vec2 offset=P.xz-vec2(16.27*sign(P.x),clamp(floor(P.z*.1)*10.+5.,-15.,15.));
    float spill=1./(.65+dot(offset,offset)+pow(abs(y-2.6),2.));
    color+=col*vec3(1.68,.61,.14)*spill;
 }
 if(flash>.5){
   float cone=dot(d,fw);
   float light=smoothstep(.88,.97,cone)+2.5*smoothstep(.97,.997,cone);
   color+=light*(col+.047)*vec3(.96,.96,.78)*9.*abs(dot(d,n))/(1.+dist*dist*.21);
 }
 float haze=1.-exp(-dist*(.00155+.0016*(1.-day()))-max(0.,dist-84.)*.004);
 color=mix(color,mist(d),haze);
 // Mark moving meshes for reprojection in the main pass. Reflections
 // still require opacity to composite silhouettes against the sky.
 float tag=M==14?.25:M==16?.5:M>=12?0.:1.;
 pixel=vec4(sqrt(max(color,vec3(0.))*.125),mirrored>.5?1.:tag);
}`;
const screenVS = `#version 300 es
out vec2 uv;
void main(){
 uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
 gl_Position=vec4(uv*2.-1.,0.,1.);
}`;
const screenFS =
  header +
  `
uniform float displayPeak;uniform vec2 viewOrigin,viewSize;out vec4 pixel;
vec3 ray(vec2 p){return fw+rt*(p.x*2.-1.)+up*(p.y*2.-1.);}
vec3 decode(vec3 a){return a*a*8.;}
float linearDepth(vec2 p){
 float z=texture(depthTex,p).r;
 return .045/(1.-z*(1.-.045/600.));
}
vec3 world(vec2 p,vec3 d,float depth){
 if(depth>560.)return sky(d);
 vec3 base=texture(worldTex,p).rgb;
 // Smooth single-pixel silhouettes only where the opposite taps disagree.
 vec2 dx=vec2(1./size.x,0.),dy=vec2(0.,1./size.y);
 vec3 a=texture(worldTex,p+dx).rgb,b=texture(worldTex,p-dx).rgb;
 vec3 c=texture(worldTex,p+dy).rgb,h=texture(worldTex,p-dy).rgb;
 float e=smoothstep(.065,.31,max(length(a-b),length(c-h)));
 vec3 local=(a+b+c+h)*.25;
 vec3 edge=mix(base,local,e*.46*smoothing);
 edge+=clamp(base-local,vec3(-.041),vec3(.041))*sharpness*(1.-.85*e);
 // Exposure samples are in the image plane. Restrict motion blur to live
 // camera motion, weighting samples nearer the shutter centre more heavily.
 if(dot(shutter,shutter)>1e-9){
   vec3 taps=vec3(0.);
   for(int k=0;k<6;k++){
     float i=float(k)-2.5;
     taps+=texture(worldTex,p+i*shutter*.19).rgb;
   }
   edge=mix(edge,taps/6.,.78*smoothstep(.6,3.8,length(shutter*size)));
 }
 return decode(max(edge,vec3(0.)));
}
vec2 waves(vec2 p,float dist,float scale){
 float t=clock;
 vec2 q=p*vec2(.11,.26)*scale;
 vec2 a=texture(noiseTex,q+vec2(.012,.025)*t).xy;
 a+=texture(noiseTex,q.yx*vec2(.7,1.61)-vec2(.017,.011)*t).yx*.63;
 a+=texture(noiseTex,3.49*q-vec2(.043,-.01)*t).xy*.42;
 a+=texture(noiseTex,vec2(p.x+p.y,p.y-p.x)*1.26*scale+vec2(.05,.051)*t).yx*.176;
 return (a-1.113)*vec2(.195,.292)*mix(1.,.28,smoothstep(32.,155.,dist));
}
float swell(vec2 p){
 float fade=smoothstep(0.,3.,max(abs(p.x)-17.,abs(p.y)-23.));
 return fade*(.076*sin(.82*p.y+clock*1.61+.4*sin(p.x))+.033*sin(1.4*p.x+.52*p.y-1.84*clock));
}
vec3 water(vec3 d,vec3 p,vec2 st,float dist,float depth){
 bool basin=abs(p.x)<8.04&&abs(p.z)<16.04;
 vec2 slope=waves(p.xz,dist,basin?1.27:.58);
 float froth=0.;
 if(!basin){
   slope+=vec2(-.046*cos(1.4*p.x+.52*p.z-1.84*clock),-.063*cos(.82*p.z+clock*1.61+.4*sin(p.x)));
   if(traffic>.5)for(int k=0;k<2;k++){
     float track=k==0?1.:-1.,s=k==0?1.:1.47;
     float aft=-(p.x-ferry(track))*track/s,off=(p.z+(k==0?31.:74.))/s;
     float v=abs(off)-max(0.,aft+12.)*.201;
     float trail=smoothstep(-13.,-6.,aft)*exp(-max(0.,aft-9.)*.052);
     float rough=noiseAt(vec2(aft*.15-clock*.19,off*.32)).g;
     float ridge=exp(-.51*v*v)*trail;
     slope+=ridge*vec2(.109,.265*sign(off))*sin(v*4.+rough*2.);
     froth+=(ridge+.95*trail*exp(-off*off*.082)*smoothstep(9.,15.,aft))*smoothstep(.22,.78,rough);
   }
 }
 if(basin&&ripple.z<1.7){
    if(impact>0.){
      float t=3.6-impact;
      vec2 rel=p.xz-ripple.xy;
      float front=length(rel)-1.84*t;
      float wall=exp(-front*front*4.8-t*.88);
      slope+=.48*wall*sin(13.*front)*rel/max(.08,length(rel));
      froth+=wall*(.16+1.34*noiseAt(rel*1.3).z);
    }
    // Two expanding wave packets follow the points where the sleeves break
    // the surface. The centres stay fixed when the player moves away.
    float age=ripple.z;
    for(int k=0;k<2;k++){
      vec2 offset=p.xz-ripple.xy-vec2(0.,k==0?-.305:.305);
      float radius=length(offset),w=radius-.86*age+.072*float(k);
      float env=exp(-18.*w*w-1.9*age)*smoothstep(.0,.053,age)*(1.-smoothstep(1.2,1.7,age));
      slope+=.19*env*sin(38.*w)*offset/max(.014,radius);
      float flecks=noiseAt(p.xz*2.9+age*.19).w;
      froth+=env*smoothstep(.46,.79,flecks)*exp(-64.*w*w);
    }
 }
 vec3 n=normalize(vec3(slope.x,1.,slope.y));
 vec3 refl=reflect(d,n);
 float incidence=sat(dot(-d,n)),F=.032+.94*pow(1.-incidence,4.55);
 float sh=lightAt(p);
 float column=max(0.,depth-dist);
 vec2 offset=vec2(dot(rt.xz,slope),slope.y*.49+slope.x*.48)*min(1.,column)*.24;
 vec2 behind=st+offset;
 if(linearDepth(behind)<dist)behind=st;
 vec3 base=world(behind,d,depth);
 vec3 transmitted=basin?dive(base,column*.74,d):vec3(.01,.105,.14)*(.56+day());
 vec2 rippled=clamp(st+offset*2.4,vec2(.002),vec2(.998));
 vec3 reflected=sky(refl);
 if(reflections>.5){
   vec4 m=texture(mirrorTex,rippled);
   reflected=mix(reflected,decode(m.rgb/max(.002,m.a)),m.a);
 }
 vec3 c=mix(transmitted,reflected,F);
 c=mix(c,vec3(.84,1.16,1.21),min(.7,froth));
 float spec=pow(sat(dot(refl,sun)),820.);
 c+=beam()*sh*(spec*3.7+pow(sat(dot(refl,sun)),66.)*.19);
 if(basin){
   float border=min(8.-abs(p.x),16.-abs(p.z));
   c+=vec3(.008,.17,.18)*(.17+.55*sh)*(.72+day())*smoothstep(.02,.86,incidence);
   c*=mix(.48,1.,smoothstep(.0,.41,border));
   c+=vec3(.08,.37,.4)*exp(-abs(border-.052)*82.);
 }else{
   c+=vec3(.28,.43,.48)*smoothstep(.065,.18,slope.x+slope.y)*.36;
 }
 c*=.66+.34*ferryShade(p);
 c+=lanternBeam(p)*vec3(.57,.36,.14);
 return mix(c,mist(d),1.-exp(-dist*.004));
}
void main(){
 vec2 uv=(gl_FragCoord.xy-viewOrigin)/viewSize;
 vec2 xy=uv*2.-1.;float radius=dot(xy,xy);
 vec2 st=.5+xy*.5*(1.+lens*.092*(radius-2.));
 bool below=eye.y<sea;
 if(below)st+=.004*(noiseAt(st*.61+clock*.031).xy-.5);
 vec3 r=ray(st),d=normalize(r);
 float depth=linearDepth(st)*length(r);
 float dist=(sea-eye.y)/(abs(d.y)<.000001?.000001:d.y);
 if(dist>0.&&dist<180.&&abs(d.y)>.018){
   vec2 pos=(eye+d*dist).xz;
   if(abs(pos.x)>17.||abs(pos.y)>23.)dist+=swell(pos)/d.y;
 }
 vec3 c=world(st,d,depth);
 vec2 at=abs((eye+d*dist).xz);
 bool openWater=(at.x<8.&&at.y<16.)||at.x>17.||at.y>23.;
 bool hit=openWater&&dist>0.&&dist<min(460.,depth);
 // Opposite depth samples cancel the slope of flat surfaces without normalizing
 // a zero derivative on repeated depth texels.
 if(!hit&&depth<32.){
   float centre=linearDepth(st);
   vec2 span=vec2(.098/length(rt),.098/length(up))/max(.7,centre);
   float contact=0.;
   for(int k=0;k<5;k++){
     float a=float(k)*1.91;
     vec2 offset=span*vec2(sin(a),cos(a))*(.48+.19*float(k));
     float left=centre-linearDepth(st-offset);
     float right=centre-linearDepth(st+offset);
     float nearField=1.-smoothstep(.35,.87,max(abs(left),abs(right)));
     contact+=smoothstep(.026,.19,left+right)*nearField;
   }
   c*=1.-.087*contact;
 }
 if(hit&&!below)c=water(d,eye+d*dist,st,dist,depth);
 if(below){
   if(hit){
     vec3 point=eye+d*dist;
     vec2 slope=waves(point.xz,dist,1.27);
     float cone=smoothstep(.60,.76,d.y+slope.y);
     vec2 sampleUV=clamp(st+slope*.28,.0,1.);
     vec3 thru=world(sampleUV,d,linearDepth(sampleUV));
     vec3 internal=vec3(.02,.31,.34)*(.89+2.25*slope.x+2.35*slope.y);
     c=mix(internal,thru,cone);
   }
   float travel=hit?dist:depth;
   c=dive(c,travel,d);
   if(impact>0.){
     float t=3.6-impact;
     float turbulence=exp(-1.28*t);
     c=mix(c,vec3(.26,.77,.82),.48*turbulence);
     for(int k=1;k<=4;k++){
       float i=float(k);
       vec2 grid=vec2(st.x*size.x/size.y,st.y)*(4.3+3.6*i);
       grid.y-=(i*2.3+5.4)*t;
       grid.x+=.38*sin(grid.y*.57+3.4*t+i);
       vec2 id=floor(grid);
       vec2 q=fract(grid)-.5+.34*(vec2(hash(id),hash(id+3.1))-.5);
       float salt=hash(id+4.);
       q*=vec2(.93+.16*hash(id+9.),1.18+.2*sin(id.x+t*12.));
       float rad=(.052+.23*salt*salt)*sqrt(turbulence);
       float disc=1.-smoothstep(.64*rad,rad+.012,length(q));
       float ring=disc*smoothstep(.36*rad,.83*rad,length(q));
       float visibility=smoothstep(.31,.75,hash(id+1.1))*smoothstep(0.,1.64,impact)*exp(-.42*t);
       float bright=smoothstep(-.18,.75,(q.y-.37*q.x)/max(.005,rad));
       c*=1.-.36*visibility*disc;
       c+=vec3(.46,.93,1.)*visibility*(ring*(.13+1.52*bright)+.14*disc);
     }
   }
   float shaftsU=grain(vec2(d.x*1.24+d.z*.73+d.y*.58,clock*.027));
   c+=vec3(.02,.42,.54)*pow(shaftsU,3.)*(.51+.49*d.y)*shafts;
   // Reduce contrast loss close to a dense school of fish.
   if(!hit&&depth<3.)c*=1.+.047*(3.-depth);
   for(int k=1;k<=3;k++){
     float i=float(k);
     vec2 v=st*vec2(39.,23.)*i+vec2(i*8.+.35*clock,-clock*i*.8);
     float salt=hash(floor(v)),rad=length(fract(v)-.5);
     c+=vec3(.4,.89,1.)*(1.-smoothstep(.0,.10,rad))*step(.974,salt)*.39/i;
   }
 }else{
   float facing=sat(dot(sun,d));
   float limit=min(48.,hit?dist:depth);
   if(shafts>.5&&dot(sun,d)>.16){
     float density=0.,jitter=hash((floor(uv*size)+.5));
     for(int i=0;i<8;i++){
       vec3 sampleP=eye+d*(limit*(float(i)+jitter)/8.);
       float lit=texture(shade,(lightVP*vec4(sampleP,1.)).xyz*.5+.5);
       density+=lit*.125;
     }
     c+=beam()*pow(facing,18.)*density*limit*.0019;
   }
   c+=beam()*.049*pow(facing,72.);
   vec3 toLight=beacon()-eye;
   float along=clamp(dot(toLight,d),0.,min(110.,hit?dist:depth));
   float flare=length(toLight-d*along);
   float sweepDot=max(0.,dot(-d,normalize(sweep())));
   c+=vec3(1.,.66,.29)*pow(sweepDot,39.)*2.35/(1.+.28*flare*flare);
   if(d.y>.012&&shafts>.5){
     float glowBeam=0.;
     float range=min(95.,hit?dist:depth);
     for(int i=0;i<9;i++)glowBeam+=lanternBeam(eye+d*((float(i)+.5)*range/9.));
     c+=vec3(.92,.63,.24)*glowBeam*.0017*range;
   }
   // Highlight diffusion and the broad sheen of damp paving.
   vec3 glow=vec3(0.);
   for(int i=0;i<8;i++){
     float a=float(i)*2.4;
     vec2 t=st+vec2(cos(a),sin(a))*(3.+float(i)*1.6)/size;
     glow+=max(decode(texture(worldTex,t).rgb)-1.15,vec3(0.));
   }
   c+=glow*.024;
   vec3 P=eye+d*depth;
   bool deck=abs(P.x)>=8.||abs(P.z)>=16.;
   if(reflections>.5&&deck&&!hit&&abs(P.y)<.036&&depth<54.){
     vec2 s=P.xz;
     float wet=smoothstep(.47,.64,grain(s*.177)+.13*grain(s*vec2(.26,.049)));
     vec2 mirrorUV=st+vec2(0.,.20/max(.85,depth))+(.006*noiseAt(s*1.32).xy-.003);
     vec4 m=texture(mirrorTex,mirrorUV);
     vec3 ref=mix(sky(reflect(d,vec3(0.,1.,0.))),decode(m.rgb),m.a);
     c=mix(c,ref,wet*.45*pow(1.-sat(-d.y),2.));
   }
 }
 vec3 radiance=max(vec3(0.),c*exp2(ev)*.87);
 c=film(radiance);
 c=mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.095);
 c=max(vec3(0.),(c-.17)*1.055+.17);
 c=pow(c,vec3(.454545));
 c*=1.-(.069+.044*lens)*radius;
 c+=(hash((floor(uv*size)+.5)+fract(clock))-.5)*.012;
 // Leave diffuse white alone. Only emissive highlights and sun glints
 // can consume the extra headroom of a floating-point Mac surface.
 if(displayPeak>1.001){
   float top=max(radiance.r,max(radiance.g,radiance.b));
   float boost=1.+(displayPeak-1.)*(1.-exp(-.24*max(0.,top-1.4)));
   c*=mix(1.,boost,smoothstep(.64,1.,max(max(c.r,c.g),c.b)));
   c=min(c,vec3(displayPeak));
 }
 pixel=vec4(c,1.);
}`;
const shadowVS = `#version 300 es
layout(location=0)in vec3 pos;
layout(location=3)in float kind;
uniform mat4 lightVP;
void main(){gl_Position=kind>=12.?vec4(2.,2.,2.,1.):lightVP*vec4(pos,1.);}`;
const shadowFS = `#version 300 es
precision highp float;void main(){}`;

// Reproject the previous jittered colour buffer into the current camera
// before any water, lens or screen effects. Reject disoccluded history and
// clamp moving subjects to the colour range of the current neighbourhood.
const temporalFS =
  header +
  `
uniform sampler2D previousTex;
uniform mat4 previousVP;
uniform float historyWeight,elapsed;
out vec4 resolved;
void main(){
 vec2 point=gl_FragCoord.xy/size;
 vec2 ndc=point*2.-1.;
 float depth=.045/(1.-texture(depthTex,point).r*(1.-.045/600.));
 float logZ=log2(depth/.045)/14.;
 vec4 raw=texture(worldTex,point);vec3 curr=raw.rgb;
 resolved=vec4(curr,logZ);
 if(historyWeight<.01||depth>555.||raw.a<.1)return;
 vec3 pos=eye+depth*(fw+rt*ndc.x+up*ndc.y);
 if(raw.a<.375)pos.x-=elapsed*3.75;
 else if(raw.a<.73)pos.x+=elapsed*4.12;
 vec4 proj=previousVP*vec4(pos,1.);
 if(proj.w<.045||any(greaterThan(abs(proj.xy),vec2(proj.w*.999))))return;
 vec2 prevUV=.5+.5*(proj.xy/proj.w);
 vec4 previous=texture(previousTex,prevUV);
 float dz=abs(previous.a-log2(proj.w/.045)/14.);
 if(dz>.009)return;
 vec3 low=curr,high=curr;
 for(int i=0;i<4;i++){
   vec2 offset=i<2?vec2(float(i*2-1),0.):vec2(0.,float(i*2-5));
   vec3 c=texture(worldTex,point+offset/size).rgb;
   low=min(low,c);high=max(high,c);
 }
 vec3 bounded=clamp(previous.rgb,low-.006,high+.006);
 float movement=length((point-prevUV)*size);
 float blend=historyWeight*mix(1.,.59,smoothstep(1.,19.,movement));
 blend*=1.-smoothstep(.002,.009,dz);
 resolved.rgb=mix(curr,bounded,blend);
}`;

// renderer.js
// Periodic, multiscale value noise for plaster, salt, cloud and water.
function noisePixels() {
  const n = 512,
    arr = new Float32Array(n * n * 4),
    random = rng(411);
  for (let ch = 0; ch < 4; ch++) {
    let weight = 0;
    for (let g = ch < 2 ? 4 : ch === 2 ? 128 : 32, amp = 1; g <= 512; g *= 2, amp *= 0.69) {
      weight += amp;
      const table = Float32Array.from({ length: g * g }, () => random() - 0.5),
        step = g / n;
      for (let y = 0; y < n; y++) {
        const j = (y * step) | 0,
          k = (j + 1) % g,
          t = y * step - j,
          ty = t * t * (3 - 2 * t);
        for (let x = 0; x < n; x++) {
          const i = (x * step) | 0,
            l = (i + 1) % g,
            u = x * step - i,
            tx = u * u * (3 - 2 * u);
          const v = mix(
            mix(table[g * j + i], table[g * j + l], tx),
            mix(table[g * k + i], table[g * k + l], tx),
            ty,
          );
          arr[(y * n + x) * 4 + ch] += v * amp;
        }
      }
    }
    let mean = 0;
    for (let i = ch; i < arr.length; i += 4) mean += arr[i] / weight / (n * n);
    for (let i = ch; i < arr.length; i += 4) arr[i] = 255 * (0.5 + 1.18 * (arr[i] / weight - mean));
  }
  return new Uint8ClampedArray(arr);
}
function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    preserveDrawingBuffer: true,
  });
  if (!gl)
    throw Error(
      "WebGL 2 is unavailable. Open this file in a browser with hardware acceleration enabled.",
    );
  const wide = !!gl.getExtension("EXT_color_buffer_float");
  const G = gl,
    T = G.TEXTURE_2D,
    F = G.FRAMEBUFFER;
  function compile(type, source) {
    const s = G.createShader(type);
    G.shaderSource(s, source);
    G.compileShader(s);
    if (!G.getShaderParameter(s, G.COMPILE_STATUS)) throw Error(G.getShaderInfoLog(s));
    return s;
  }
  function program(v, f) {
    const p = G.createProgram();
    G.attachShader(p, compile(G.VERTEX_SHADER, v));
    G.attachShader(p, compile(G.FRAGMENT_SHADER, f));
    G.linkProgram(p);
    if (!G.getProgramParameter(p, G.LINK_STATUS)) throw Error(G.getProgramInfoLog(p));
    const fields = new Map();
    for (let j = 0; j < G.getProgramParameter(p, G.ACTIVE_UNIFORMS); j++) {
      const a = G.getActiveUniform(p, j);
      fields.set(a.name, [G.getUniformLocation(p, a.name), a.type]);
    }
    return (values) => {
      G.useProgram(p);
      for (const [name, [loc, type]] of fields) {
        const val = values[name];
        if (val === undefined) throw Error("Missing " + name);
        if (type === G.FLOAT_MAT4) G.uniformMatrix4fv(loc, false, val);
        else if (type === G.FLOAT_VEC2) G.uniform2fv(loc, val);
        else if (type === G.FLOAT_VEC3) G.uniform3fv(loc, val);
        else if (type === G.FLOAT) G.uniform1f(loc, val);
        else G.uniform1i(loc, val);
      }
    };
  }
  const shadow = program(shadowVS, shadowFS),
    mesh = program(meshVS, meshFS),
    screen = program(screenVS, screenFS);
  const resolve = program(screenVS, temporalFS);
  const scene = makeWorld(),
    count = scene.length / 11;
  const vao = G.createVertexArray();
  G.bindVertexArray(vao);
  G.bindBuffer(G.ARRAY_BUFFER, G.createBuffer());
  G.bufferData(G.ARRAY_BUFFER, scene, G.STATIC_DRAW);
  [3, 3, 3, 1, 1].forEach((n, j) => {
    G.enableVertexAttribArray(j);
    G.vertexAttribPointer(j, n, G.FLOAT, false, 44, [0, 12, 24, 36, 40][j]);
  });
  function bind(i, t) {
    G.activeTexture(G.TEXTURE0 + i);
    G.bindTexture(T, t);
  }
  function param(k, v) {
    G.texParameteri(T, k, v);
  }
  const noise = G.createTexture();
  bind(0, noise);
  G.texImage2D(
    T,
    0,
    G.RGBA8,
    512,
    512,
    0,
    G.RGBA,
    G.UNSIGNED_BYTE,
    new Uint8Array(noisePixels().buffer),
  );
  G.generateMipmap(T);
  param(G.TEXTURE_MIN_FILTER, G.LINEAR_MIPMAP_LINEAR);
  function target(w, h, onlyDepth = false, colorOnly = false) {
    const f = G.createFramebuffer();
    G.bindFramebuffer(F, f);
    function attach(depth) {
      const t = G.createTexture();
      bind(5, t);
      const filter = depth && !onlyDepth ? G.NEAREST : G.LINEAR;
      param(G.TEXTURE_MIN_FILTER, filter);
      param(G.TEXTURE_MAG_FILTER, filter);
      param(G.TEXTURE_WRAP_S, G.CLAMP_TO_EDGE);
      param(G.TEXTURE_WRAP_T, G.CLAMP_TO_EDGE);
      if (onlyDepth) {
        param(G.TEXTURE_COMPARE_MODE, G.COMPARE_REF_TO_TEXTURE);
        param(G.TEXTURE_COMPARE_FUNC, G.LEQUAL);
      }
      if (depth)
        G.texImage2D(T, 0, G.DEPTH_COMPONENT24, w, h, 0, G.DEPTH_COMPONENT, G.UNSIGNED_INT, null);
      else if (wide) G.texImage2D(T, 0, G.RGBA16F, w, h, 0, G.RGBA, G.HALF_FLOAT, null);
      else G.texImage2D(T, 0, G.RGBA8, w, h, 0, G.RGBA, G.UNSIGNED_BYTE, null);
      G.framebufferTexture2D(F, depth ? G.DEPTH_ATTACHMENT : G.COLOR_ATTACHMENT0, T, t, 0);
      return t;
    }
    const z = colorOnly ? null : attach(true),
      rgb = onlyDepth ? null : attach(false);
    if (onlyDepth) {
      G.drawBuffers([G.NONE]);
      G.readBuffer(G.NONE);
    }
    if (G.checkFramebufferStatus(F) !== G.FRAMEBUFFER_COMPLETE)
      throw Error("Framebuffer allocation failed");
    return { w, h, f, z, rgb };
  }
  const map = target(2048, 2048, true);
  let main,
    mirror,
    prevAltitude = null;
  let stacked = false,
    frameNo = 0,
    previousVP = null,
    previousPlayer = null,
    previousSettings = "",
    previousClock = -1;
  let history = [];
  const samples = [
    [0.0, -0.1667],
    [-0.25, 0.1667],
    [0.25, -0.3889],
    [-0.375, -0.0556],
    [0.125, 0.2778],
    [-0.125, -0.2778],
    [0.375, 0.0556],
    [-0.4375, 0.3889],
  ];
  function release(t) {
    if (t) {
      G.deleteTexture(t.z);
      G.deleteTexture(t.rgb);
      G.deleteFramebuffer(t.f);
    }
  }
  function resetHistory() {
    history.forEach(release);
    history = [];
    previousVP = null;
    frameNo = 0;
  }
  function resize(scale, split = false) {
    const budget = scale > 1 ? 12300000 : scale >= 1 ? 8400000 : 3100000;
    const ratio = min(
      devicePixelRatio * scale,
      Math.sqrt(budget / (innerWidth * innerHeight)),
      5120 / max(innerWidth, innerHeight),
    );
    const W = (canvas.width = max(1, Math.round(innerWidth * ratio))),
      H = (canvas.height = max(1, Math.round(innerHeight * ratio)));
    stacked = split && W < 1.12 * H;
    const w = split && !stacked ? Math.ceil(W / 2) : W,
      h = stacked ? Math.ceil(H / 2) : H;
    allocate(w, h);
  }
  function allocate(w, h) {
    [main, mirror].forEach(release);
    resetHistory();
    main = target(w, h);
    mirror = target(Math.ceil(w * 0.64), Math.ceil(h * 0.64));
    bind(2, main.rgb);
    bind(3, main.z);
    bind(4, mirror.rgb);
  }
  function draw(target, program, params) {
    G.bindFramebuffer(F, target.f);
    G.viewport(0, 0, target.w, target.h);
    G.clear(G.COLOR_BUFFER_BIT | G.DEPTH_BUFFER_BIT);
    program(params);
    G.drawArrays(G.TRIANGLES, 0, count);
  }
  const reflect = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * H, 0, 1];
  let first = true;
  async function headsetLayer(session) {
    await G.makeXRCompatible();
    return new XRWebGLLayer(session, G, {
      alpha: false,
      depth: false,
      antialias: false,
      framebufferScaleFactor: 0.85,
    });
  }
  return {
    resize,
    wide,
    headsetLayer,
    render(player, settings, clock, walking, panel = 0, xr = null) {
      if (xr) {
        const { width, height } = xr.viewport;
        // Reuse the same buffers for the two eyes, including headsets with an
        // odd framebuffer width where one viewport is a pixel wider.
        if (Math.abs(main.w - width) > 1 || Math.abs(main.h - height) > 1) allocate(width, height);
      }
      const { yaw, pitch, bob, lean } = player,
        { w, h } = main;
      const motion = walking || player.travel ? settings.motion : 0;
      const eye = [player.x, player.y + motion * bob, player.z];
      const f = [sin(yaw) * cos(pitch), sin(pitch), -cos(yaw) * cos(pitch)];
      const side = [cos(yaw), 0, sin(yaw)],
        r = unit(add(side, mul(cross(side, f), lean * motion)));
      const u = cross(r, f),
        tan = Math.tan((settings.fov * PI) / 360);
      const vp = product(projection(w / h, tan), viewMatrix(eye, r, u, f));
      const alt = (settings.altitude * PI) / 180;
      const sun = unit([0.116 * cos(alt), sin(alt), -cos(alt)]);
      const lightVP = sunlightMatrix(sun);
      const pose = diveRig(player, eye, f, r, u) || armRig(player),
        ripple = player.ripple || [0, 0, 2];
      const cabin = player.lift ?? tower.low,
        impact = player.impact || 0;
      const exposure = walking ? (settings.blur * 0.015) / max(tan, 0.1) : 0;
      const shutter = [
        clamp(((player.sweep || 0) * exposure * h) / w, -0.046, 0.046),
        clamp(
          ((player.nudge || 0) + (player.plunge ? player.vy * 0.071 : 0)) * exposure,
          -0.055,
          0.055,
        ),
      ];
      const params = {
        ...settings,
        displayPeak: 1,
        cabin,
        impact,
        shutter,
        ripple,
        "bones[0]": pose,
        bones: pose,
        sun,
        lightVP,
        eye,
        clock,
        vp,
        fw: f,
        rt: mul(r, (tan * w) / h),
        up: mul(u, tan),
        size: [w, h],
        noiseTex: 0,
        shade: 1,
        worldTex: 2,
        depthTex: 3,
        mirrorTex: 4,
        mirrored: 0,
      };
      if (xr) Object.assign(params, xr.camera);
      const temporal = !panel && !xr && settings.temporal;
      const signature = JSON.stringify(settings);
      // The comparison must always start with identical pixels in both halves.
      if (temporal) {
        if (!history.length) history = [target(w, h, false, true), target(w, h, false, true)];
        if (
          player !== previousPlayer ||
          previousSettings !== signature ||
          clock - previousClock > 0.3 ||
          clock <= previousClock
        ) {
          previousVP = null;
          frameNo = 0;
        }
        if (previousVP) {
          const delta = samples[frameNo % 8],
            projectionSample = new Float32Array(vp);
          for (let i = 0; i < 16; i += 4) {
            projectionSample[i] += (vp[i + 3] * 2 * delta[0]) / w;
            projectionSample[i + 1] += (vp[i + 3] * 2 * delta[1]) / h;
          }
          params.vp = projectionSample;
        }
      } else if (history.length) resetHistory();
      G.bindVertexArray(vao);
      G.enable(G.DEPTH_TEST);
      G.clearColor(0, 0, 0, 0);
      if (prevAltitude !== alt) {
        G.enable(G.POLYGON_OFFSET_FILL);
        G.polygonOffset(1.25, 2.5);
        draw(map, shadow, params);
        G.disable(G.POLYGON_OFFSET_FILL);
        prevAltitude = alt;
        bind(1, map.z);
      }
      const center = params.eye;
      if (settings.reflections && center[1] >= H)
        draw(mirror, mesh, {
          ...params,
          mirrored: 1,
          vp: product(xr ? params.vp : vp, reflect),
          eye: [center[0], 2 * H - center[1], center[2]],
        });
      draw(main, mesh, params);
      bind(2, main.rgb);
      if (temporal) {
        const dest = history[frameNo % 2];
        G.bindFramebuffer(F, dest.f);
        G.viewport(0, 0, w, h);
        G.disable(G.DEPTH_TEST);
        G.bindVertexArray(null);
        bind(6, history[1 - (frameNo % 2)].rgb);
        resolve({
          ...params,
          previousTex: 6,
          previousVP: previousVP || vp,
          elapsed: clock - previousClock,
          historyWeight: previousVP ? 0.81 : 0,
        });
        G.drawArrays(G.TRIANGLES, 0, 3);
        bind(2, dest.rgb);
        previousVP = vp;
        previousClock = clock;
        previousPlayer = player;
        previousSettings = signature;
        frameNo++;
      }
      const extent = xr?.viewport || {
        x: !stacked && panel === 2 ? canvas.width - w : 0,
        y: stacked && panel === 1 ? canvas.height - h : 0,
        width: w,
        height: h,
      };
      G.bindFramebuffer(F, xr?.buffer ?? null);
      G.viewport(extent.x, extent.y, extent.width, extent.height);
      G.disable(G.DEPTH_TEST);
      G.bindVertexArray(null);
      params.viewOrigin = [extent.x, extent.y];
      params.viewSize = [extent.width, extent.height];
      screen(params);
      G.drawArrays(G.TRIANGLES, 0, 3);
      if (first) {
        const code = G.getError();
        if (code !== G.NO_ERROR) throw Error("WebGL error " + code);
        first = false;
      }
    },
  };
}

// xr.js
// The flat game stays usable in browsers without WebXR. No session is
// requested until the player explicitly chooses the headset button.
function headsetCamera(player, view, origin) {
  const M = view.transform.matrix,
    projection = view.projectionMatrix;
  const c = cos(player.yaw),
    s = sin(player.yaw);
  const rotate = ([x, y, z]) => [c * x - s * z, y, s * x + c * z];
  const right = rotate([M[0], M[1], M[2]]),
    upAxis = rotate([M[4], M[5], M[6]]);
  const forward = rotate([-M[8], -M[9], -M[10]]);
  const eye = add(
    [player.x, player.y, player.z],
    rotate([M[12] - origin.x, M[13] - origin.y, M[14] - origin.z]),
  );
  const rt = mul(right, 1 / projection[0]),
    up = mul(upAxis, 1 / projection[5]);
  // A headset generally has asymmetric eye frusta. Treat the offset as
  // part of the central ray so depth reconstruction also works at the rim.
  const fw = add(forward, add(mul(rt, projection[8]), mul(up, projection[9])));
  return { vp: product(projection, viewMatrix(eye, right, upAxis, forward)), fw, rt, up, eye };
}
function controllerInput(sources, stick, player, heading) {
  const value = (x) => (Math.abs(x || 0) > 0.16 ? x : 0);
  let forward = 0,
    strafe = 0,
    turn = 0,
    down = false,
    rise = false,
    fast = false;
  for (const input of sources) {
    const g = input.gamepad;
    if (!g) continue;
    const n = g.axes.length;
    const x = value(g.axes[n - 2]),
      y = value(g.axes[n - 1]);
    if (input.handedness === "right") {
      turn = x;
      down = y > 0.47 || !!g.buttons[4]?.pressed;
      rise = y < -0.47 || !!g.buttons[1]?.pressed;
    } else {
      forward = -y;
      strafe = x;
      fast = !!g.buttons[3]?.pressed;
    }
  }
  if (!stick.latched && Math.abs(turn) > 0.74) {
    lookBy(player, (Math.sign(turn) * PI) / 6, 0);
    stick.latched = true;
  }
  if (Math.abs(turn) < 0.29) stick.latched = false;
  return {
    fw: forward * cos(heading) - strafe * sin(heading),
    side: strafe * cos(heading) + forward * sin(heading),
    turn: 0,
    tilt: 0,
    fast,
    down,
    rise,
  };
}
function configureHeadset() {
  if (typeof navigator === "undefined" || !navigator.xr || typeof XRWebGLLayer === "undefined")
    return;
  const button = $("headset");
  navigator.xr
    .isSessionSupported("immersive-vr")
    .then((ok) => {
      button.hidden = !ok;
    })
    .catch(() => {});
  button.onclick = async () => {
    if (immersive || mode !== "home") return;
    button.disabled = true;
    let session;
    try {
      session = await navigator.xr.requestSession("immersive-vr", {
        optionalFeatures: ["hand-tracking"],
      });
      const layer = await renderer.headsetLayer(session);
      const space = await session.requestReferenceSpace("local");
      session.updateRenderState({ baseLayer: layer, depthNear: 0.045, depthFar: 600 });
      let origin,
        last = 0;
      const stick = { latched: false };
      space.addEventListener("reset", () => {
        origin = null;
      });
      session.addEventListener("select", () => (use = true));
      session.addEventListener("squeezestart", () => (jump = true));
      session.addEventListener(
        "end",
        () => {
          if (immersive !== session) return;
          immersive = null;
          button.disabled = false;
          lastFrame = 0;
          state("home");
          resizeScene(false);
          queueFlatFrame();
        },
        { once: true },
      );
      function draw(now, xrFrame) {
        if (session !== immersive) return;
        const pose = xrFrame.getViewerPose(space);
        const dt = last ? clamp((now - last) * 0.001, 0, 0.06) : 1 / 90;
        last = now;
        if (pose && session.visibilityState === "visible") {
          origin ??= pose.transform.position;
          const head = pose.transform.matrix;
          const input = controllerInput(
            session.inputSources,
            stick,
            player,
            Math.atan2(-head[8], head[10]),
          );
          input.jump = jump;
          input.use = use;
          jump = use = false;
          const cue = player.cueIndex;
          for (let time = dt; time > 0;) {
            const step = min(time, 0.01);
            advance(player, input, step);
            time -= step;
            input.jump = input.use = false;
          }
          clock += dt;
          if (settings.sound)
            runAudio?.(true, player.y < H, cue !== player.cueIndex ? player.cue : 0);
          const options = { ...settings, temporal: 0, lens: 0, blur: 0, motion: 0 };
          for (const view of pose.views) {
            const viewport = layer.getViewport(view);
            if (!viewport) continue;
            renderer.render(player, options, clock, true, 0, {
              camera: headsetCamera(player, view, origin),
              viewport,
              buffer: layer.framebuffer,
            });
          }
        }
        session.requestAnimationFrame(draw);
      }
      if (flatFrame) {
        cancelAnimationFrame(flatFrame);
        flatFrame = 0;
      }
      immersive = session;
      state("headset");
      session.requestAnimationFrame(draw);
    } catch (e) {
      if (session) await session.end().catch(() => {});
      button.disabled = false;
      toast("Headset unavailable. " + e.message);
    }
  };
}

// app.js
const $ = (id) => document.getElementById(id);
const canvas = $("world"),
  keys = new Set(),
  touch = { side: 0, fw: 0 };
const coarse = matchMedia("(pointer: coarse)").matches;
let flatFrame = 0,
  immersive = null,
  mode = "home",
  lastMode = "home",
  renderer,
  grab = null,
  clock = 0,
  lastFrame = 0,
  noticeTimer;
let jump = false,
  use = false,
  runAudio,
  settings = {
    altitude: 6.5,
    ev: -0.31,
    fov: 66,
    lens: 0.26,
    motion: 0.61,
    sharpness: 0.53,
    temporal: 1,
    smoothing: 1,
    blur: 0.48,
    traffic: 1,
    bounce: 1,
    shafts: 1,
    reflections: 1,
    flash: 0,
    sound: 0,
  };
let replay = null,
  replayTime = 0,
  replayCue = 0;
const inputStart = new URLSearchParams(location.search).get("start");
const starting = Object.hasOwn(views, inputStart) ? inputStart : "terrace";
let player = place(starting);
function toast(s) {
  $("notice").textContent = s;
  $("notice").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("notice").hidden = true), 2400);
}
function getAudio() {
  const a = new AudioContext(),
    count = a.sampleRate * 6,
    noise = a.createBuffer(2, count, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const values = noise.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < count; i++) {
      const sample = Math.random() - 0.5;
      low = 0.98 * low + 0.12 * sample;
      values[i] = low + sample * 0.3;
    }
  }
  const src = a.createBufferSource(),
    filter = a.createBiquadFilter(),
    vol = a.createGain();
  src.buffer = noise;
  src.loop = true;
  filter.type = "lowpass";
  vol.gain.value = 0;
  src.connect(filter).connect(vol).connect(a.destination);
  src.start();
  const lfo = a.createOscillator(),
    amp = a.createGain();
  lfo.frequency.value = 0.11;
  amp.gain.value = 0.032;
  lfo.connect(amp).connect(vol.gain);
  lfo.start();
  const clips = [1, 2, 3, 4].map((code) => {
    const samples = contactSound(code),
      clip = a.createBuffer(1, samples.length, 24000);
    clip.copyToChannel(samples, 0);
    return clip;
  });
  return (on, under, cue = 0) => {
    if (on && cue) {
      const hit = a.createBufferSource();
      hit.buffer = clips[cue - 1];
      const gain = a.createGain();
      gain.gain.value = 0.55;
      hit.connect(gain).connect(a.destination);
      hit.start();
      return;
    }
    if (on && a.state === "suspended") a.resume().catch(() => {});
    amp.gain.setTargetAtTime(on ? 0.035 : 0, a.currentTime, 0.14);
    vol.gain.setTargetAtTime(on ? 0.112 : 0, a.currentTime, 0.14);
    filter.frequency.setTargetAtTime(under ? 235 : 1350, a.currentTime, 0.08);
  };
}
function toggle(name, val) {
  if (name === "sound") {
    try {
      if (!runAudio) runAudio = getAudio();
      runAudio(val, player.y < H);
    } catch {
      val = 0;
      toast("Sound is unavailable in this browser.");
    }
    $("sound").setAttribute("aria-pressed", val ? "true" : "false");
    $("soundIcon").setAttribute("d", val ? "M16 8q4 4 0 8m3-11q7 7 0 14" : "M16 10l5 5m-5 0l5-5");
  }
  settings[name] = Number(val);
  $("opt-" + name).checked = !!val;
}
function configure() {
  for (const [key, [name]] of Object.entries(views)) $("arrival").add(new Option(name, key));
  $("arrival").value = starting;
  $("arrival").onchange = () => {
    clock = 0;
    player = place($("arrival").value);
  };
  for (const [id, label, lo, hi, step, unit] of [
    ["altitude", "Sun angle", -2, 58, 0.5, "°"],
    ["ev", "Exposure", -2, 1.5, 0.05, " EV"],
    ["fov", "Field of view", 44, 89, 1, "°"],
    ["lens", "Lens curvature", 0, 1, 0.01, "%"],
    ["motion", "Head movement", 0, 1, 0.01, "%"],
    ["blur", "Motion blur", 0, 1, 0.01, "%"],
    ["sharpness", "Sharpness", 0, 1, 0.01, "%"],
    ["temporal", "Temporal AA"],
    ["smoothing", "Edge smoothing"],
    ["traffic", "Ferry traffic"],
    ["reflections", "Reflections"],
    ["bounce", "Bounced light"],
    ["shafts", "Sunbeams"],
    ["flash", "Flashlight"],
    ["sound", "Ocean sound"],
  ]) {
    const line = document.createElement("label"),
      input = document.createElement("input");
    input.id = "opt-" + id;
    line.append(label);
    if (input.setAttribute) input.setAttribute("aria-label", label);
    if (lo != null) {
      const out = document.createElement("output");
      Object.assign(input, { type: "range", min: lo, max: hi, step, value: settings[id] });
      line.append(out);
      input.oninput = () => {
        settings[id] = +input.value;
        out.value = (unit === "%" ? Math.round(settings[id] * 100) : settings[id]) + unit;
      };
      input.oninput();
    } else {
      input.type = "checkbox";
      input.checked = !!settings[id];
      input.onchange = () => toggle(id, +input.checked);
    }
    line.append(input);
    $("settings").append(line);
  }
}
function state(next) {
  if (next === "menu") lastMode = mode;
  mode = next;
  keys.clear();
  jump = use = false;
  grab = null;
  resetPad();
  for (const id of ["intro", "top"]) $(id).hidden = next !== "home";
  $("walk").hidden = next !== "play";
  $("veil").hidden = next !== "home";
  $("panel").hidden = next !== "menu";
  $("notice").hidden = true;
  $("panelTitle").textContent = lastMode === "play" ? "Paused" : "Settings";
  $("resume").textContent = lastMode === "home" ? "Explore" : "Resume";
  if (next !== "play" && document.pointerLockElement) document.exitPointerLock();
  if (next === "play") {
    canvas.focus();
    if (!coarse && canvas.requestPointerLock) {
      try {
        canvas.requestPointerLock()?.catch(() => toast("Drag to look, or use the arrow keys."));
      } catch {}
    }
  }
}
function save() {
  const a = document.createElement("a");
  a.download = "Breakwater-" + Date.now() + ".png";
  a.href = canvas.toDataURL();
  a.click();
  toast("Still captured");
}
function resetPad() {
  touch.fw = touch.side = 0;
  $("stick").style.transform = "";
}
function look(dx, dy) {
  lookBy(player, dx * 0.00255, -dy * 0.00255);
}
function resizeScene(split) {
  renderer.resize(+$("scale").value, split);
  $("graphicsInfo").textContent =
    canvas.width +
    " × " +
    canvas.height +
    " · " +
    (renderer.wide ? "16-bit float" : "8-bit") +
    " scene · SDR";
}
function compareClimb(on) {
  if (on) {
    replay = ladderReplay();
    replayTime = replayCue = 0;
    state("compare");
  } else {
    replay = null;
    state("home");
  }
  $("comparison").hidden = !on;
  resizeScene(on);
}
function tryClimb() {
  compareClimb(false);
  $("arrival").value = "ladder";
  player = place("ladder");
  state("play");
  use = true;
}
function drawReplay(dt) {
  const length = replay.length / 30;
  replayTime += dt;
  if (replayTime >= length) {
    replayTime %= length;
    replayCue = 0;
  }
  const frame = replay[min(replay.length - 1, Math.floor(replayTime * 30))];
  const aspect = innerWidth / innerHeight;
  const panelAspect = aspect < 1.12 ? aspect * 2 : aspect * 0.5;
  const opts = { ...settings, fov: replayFov(panelAspect) };
  renderer.render(frame.before, opts, frame.time, true, 1);
  renderer.render(frame.after, opts, frame.time, true, 2);
  $("press").classList.toggle("hit", frame.key);
  if (frame.after.cueIndex > replayCue) {
    replayCue = frame.after.cueIndex;
    if (settings.sound) runAudio?.(true, false, frame.after.cue);
  }
}
function control() {
  $("compare").onclick = () => compareClimb(true);
  $("leave").onclick = () => compareClimb(false);
  $("tryClimb").onclick = tryClimb;
  $("ladderHint").onclick = () => {
    use = true;
    canvas.focus();
  };
  $("start").onclick = $("resume").onclick = () => state("play");
  $("pause").onclick = $("tune").onclick = () => state("menu");
  $("close").onclick = () => state(lastMode);
  $("home").onclick = () => {
    clock = 0;
    player = place($("arrival").value);
    state("home");
  };
  $("light").onclick = () => toggle("flash", !settings.flash);
  $("sound").onclick = () => toggle("sound", !settings.sound);
  $("save").onclick = save;
  document.addEventListener("pointerlockchange", () => {
    document.body.classList.toggle("locked", !!document.pointerLockElement);
    if (!document.pointerLockElement && mode === "play") state("menu");
  });
  window.addEventListener("keydown", (e) => {
    if (immersive) return;
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    if (mode === "compare") {
      if (e.code === "Escape" || e.code === "KeyX") compareClimb(false);
      else if (e.code === "KeyE") tryClimb();
      return;
    }
    if (e.code === "KeyX" && mode === "home") {
      compareClimb(true);
      return;
    }
    if (/^Digit[0-9]$/.test(e.code) && mode !== "menu") {
      const dest = Object.keys(views)[(Number(e.code[5]) || 10) - 1];
      $("arrival").value = dest;
      clock = 0;
      player = place(dest);
      use = jump = false;
      $("ladderHint").hidden = true;
      return;
    }
    if (e.code === "Escape") {
      if (mode === "play") state("menu");
      else if (mode === "menu") state(lastMode);
      return;
    }
    if (mode === "home" && e.code === "Space" && player.board) {
      e.preventDefault();
      state("play");
      jump = true;
      return;
    }
    if (mode === "home" && e.code === "KeyE" && (nearby(player) || towerPrompt(player))) {
      state("play");
      use = true;
      return;
    }
    if (mode !== "play") {
      if (
        e.code === "Enter" &&
        mode === "home" &&
        !["BUTTON", "SELECT"].includes(e.target.nodeName)
      )
        state("play");
      return;
    }
    keys.add(e.code);
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code))
      e.preventDefault();
    if (e.code === "Space") jump = true;
    if (e.code === "KeyE") use = true;
    if (e.code === "KeyF" && e.shiftKey) {
      if (document.fullscreenElement)
        document.exitFullscreen().catch(() => toast("Could not exit fullscreen"));
      else
        document.documentElement.requestFullscreen?.().catch(() => toast("Fullscreen unavailable"));
    } else if (e.code === "KeyF") toggle("flash", !settings.flash);
    if (e.code === "KeyG") toggle("bounce", !settings.bounce);
    if (e.code === "KeyM") toggle("sound", !settings.sound);
    if (e.code === "KeyP") save();
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => {
    if (mode === "play") state("menu");
  });
  document.addEventListener("mousemove", (e) => {
    if (document.pointerLockElement && mode === "play") look(e.movementX, e.movementY);
  });
  canvas.onpointerdown = (e) => {
    if (mode === "compare" || mode === "menu" || document.pointerLockElement) return;
    canvas.setPointerCapture(e.pointerId);
    grab = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  canvas.onpointermove = (e) => {
    if (e.pointerId !== grab?.id || document.pointerLockElement) return;
    look((e.clientX - grab.x) * 1.8, (e.clientY - grab.y) * 1.8);
    grab.x = e.clientX;
    grab.y = e.clientY;
  };
  canvas.onpointerup = canvas.onpointercancel = () => (grab = null);
  const pad = $("pad");
  function dragPad(e) {
    if (!pad.hasPointerCapture(e.pointerId)) return;
    const box = pad.getBoundingClientRect(),
      x = e.clientX - box.left - box.width / 2,
      y = e.clientY - box.top - box.height / 2;
    const m = max(35, Math.hypot(x, y));
    touch.side = x / m;
    touch.fw = -y / m;
    $("stick").style.transform = "translate(" + touch.side * 34 + "px," + -touch.fw * 34 + "px)";
  }
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId);
    dragPad(e);
  };
  pad.onpointermove = dragPad;
  pad.onlostpointercapture = resetPad;
  for (const [id, key] of [
    ["sink", "KeyC"],
    ["rise", "Space"],
  ]) {
    const b = $(id);
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      keys.add(key);
      if (id === "rise") jump = true;
    };
    b.onlostpointercapture = () => keys.delete(key);
  }
  const resize = () => {
    if (immersive) return;
    lastPausedFrame = null;
    resizeScene(!!replay);
  };
  window.addEventListener("resize", resize);
  $("scale").onchange = resize;
  resize();
}
let audioUnder = false,
  lastPausedFrame;
function queueFlatFrame() {
  if (!flatFrame) flatFrame = requestAnimationFrame(frame);
}
function frame(now) {
  flatFrame = 0;
  if (immersive) return;
  const dt = min(0.08, max(0, (now - lastFrame) / 1000));
  if (mode !== "play" && now - lastFrame < 32) {
    queueFlatFrame();
    return;
  }
  lastFrame = now;
  if (mode === "compare") {
    try {
      drawReplay(dt);
      $("load").hidden = true;
    } catch (e) {
      showError(e);
      return;
    }
    queueFlatFrame();
    return;
  }
  if (mode !== "menu") clock += dt;
  if (mode === "play") {
    const key = (c) => Number(keys.has(c));
    const input = {
      fw: key("KeyW") - key("KeyS") + touch.fw,
      side: key("KeyD") - key("KeyA") + touch.side,
      tilt: key("ArrowUp") - key("ArrowDown"),
      turn: key("ArrowRight") - key("ArrowLeft"),
      fast: key("ShiftLeft") || key("ShiftRight"),
      down: key("KeyC"),
      rise: key("Space"),
      jump,
      use,
    };
    const lastCue = player.cueIndex;
    let remain = dt;
    while (remain > 0) {
      const step = min(remain, 1 / 100);
      advance(player, input, step);
      remain -= step;
      input.jump = input.use = false;
    }
    if (player.cueIndex !== lastCue && settings.sound) runAudio?.(true, player.y < H, player.cue);
    const action = promptFor(player),
      hint = $("ladderHint");
    hint.hidden = !action || action === 4;
    if (!hint.hidden) {
      hint.disabled = action === 7 || action === 8;
      const title =
        (coarse || hint.disabled ? "" : "E  ·  ") +
        [
          "",
          "Climb ladder",
          "Descend ladder",
          "Reverse climb",
          "",
          "Ride to 10 m",
          "Return to deck",
          "Lift moving",
          "Walk to the edge",
          "Dive from 10 m",
        ][action];
      if (hint.textContent !== title) hint.textContent = title;
    }
    jump = use = false;
  }
  if (player.y < H !== audioUnder) {
    audioUnder = player.y < H;
    runAudio?.(settings.sound, audioUnder);
  }
  // The paused camera can be left open without continuously redrawing both passes.
  const pausedFrame =
    mode === "menu" ? JSON.stringify([settings, canvas.width, canvas.height]) : null;
  if (pausedFrame && pausedFrame === lastPausedFrame) {
    queueFlatFrame();
    return;
  }
  lastPausedFrame = pausedFrame;
  try {
    renderer.render(player, settings, clock, mode === "play");
    $("load").hidden = true;
  } catch (error) {
    showError(error);
    return;
  }
  queueFlatFrame();
}
function showError(e) {
  $("load").hidden = false;
  $("load").textContent = e.message || String(e);
  console.error(e);
}
canvas.addEventListener("webglcontextlost", (e) => {
  e.preventDefault();
  showError(new Error("Graphics context lost. Reload to restart."));
});
try {
  configure();
  renderer = createRenderer(canvas);
  control();
  configureHeadset();
  state("home");
  if (inputStart === "compare") compareClimb(true);
  queueFlatFrame();
} catch (e) {
  showError(e);
}
