import assert from "assert";

import { courseOf } from "../src/shared/game/stages/index.js";
import { buildSolids } from "../src/shared/game/place.js";
import { move, newBody, newInput } from "../src/shared/game/move.js";
import { Pilot } from "../src/shared/game/pilot.js";
import { Solids } from "../src/shared/game/solid.js";
import { DECK, SWIM } from "../src/shared/game/tuning.js";

const DT = 1 / 60;
const stage: any = courseOf(1);

function play(route: any, start = 0) {
  const solids: any = buildSolids(stage);
  solids.byId.bars.off = true; // the wheels are another test's business
  const b: any = newBody(route.path[0][0], DECK, -3, Math.PI);
  const input: any = newInput();
  const pilot = new Pilot(route.path);
  let t = start;
  let swum = 0;
  let longest = 0;
  let swim = 0;
  while (!pilot.done && t - start < 180) {
    pilot.update(b, input, solids, DT);
    move(b, input, solids, (t += DT), DT);
    swum += b.swum;
    swim = b.mode === "swim" ? swim + DT : 0;
    longest = Math.max(longest, swim);
    assert.ok(b.y > -5.01 && Math.abs(b.x) < 38 && Number.isFinite(b.z), `out of the world at ${b.x},${b.y},${b.z}`);
    assert.ok(pilot.stuck < 25, `${route.id}: stuck before point ${pilot.at} (${route.path[pilot.at]}) at ${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)} ${b.mode}`);
  }
  return { done: pilot.done, time: t - start, swum, longest };
}

describe("game movement", () => {
  it("every route of Stage 1 can be finished without gear, and they differ", () => {
    const out: any = {};
    for (const r of stage.routes) {
      // Whatever the raft is doing.
      const runs = [0, 3, 7, 11].map((s) => play(r, s));
      assert.ok(runs.every((x) => x.done), `${r.id} not finished`);
      out[r.id] = runs[0];
      console.log(`      ${r.id}: ${runs[0].time.toFixed(0)} s, ${runs[0].swum.toFixed(0)} m swum, longest swim ${runs[0].longest.toFixed(1)} s`);
    }
    assert.ok(out.safe.swum < out.normal.swum / 3 && out.normal.longest < out.risky.longest, "swimming");
    assert.ok(out.safe.time > out.normal.time && out.normal.time > out.risky.time, "time");
  });

  it("nobody gets trapped: clumsy players who miss jumps and drift off course still arrive", () => {
    let q = 7;
    const rand = () => ((q = (q * 1103515245 + 12345) % 2147483648) / 2147483648);
    let falls = 0;
    for (const r of stage.routes) for (let n = 0; n < 70; n++) {
      const solids: any = buildSolids(stage);
      solids.byId.bars.off = true;
      const b: any = newBody(r.path[0][0] + (rand() - 0.5) * 4, DECK, -3, Math.PI);
      const input: any = newInput();
      const pilot = new Pilot(r.path);
      let t = rand() * 60;
      let veer = 0;
      let next = 0;
      let was = "";
      while (!pilot.done) {
        pilot.update(b, input, solids, DT);
        if ((next -= DT) < 0) {
          veer = rand() < 0.5 ? (rand() - 0.5) * 1.6 : 0;
          next = 0.3 + rand();
        }
        const { x, z } = input;
        input.x = x * Math.cos(veer) - z * Math.sin(veer);
        input.z = z * Math.cos(veer) + x * Math.sin(veer);
        if (rand() < 0.3) input.jump = false;
        move(b, input, solids, (t += DT), DT);
        if (b.mode === "swim" && was !== "swim") falls++;
        was = b.mode;
        assert.ok(pilot.stuck < 25, `${r.id} #${n}: trapped at ${b.x.toFixed(2)}, ${b.y.toFixed(2)}, ${b.z.toFixed(2)} (${b.mode}) before ${r.path[pilot.at]}`);
      }
    }
    console.log(`      210 crossings, ${falls} falls into the water, nobody trapped`);
    assert.ok(falls > 300);
  });

  it("a swimmer can climb out on every side of every platform, still or moving", () => {
    for (const p of stage.platforms) {
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const solids: any = buildSolids(stage);
        const box = solids.byId[p.id];
        const x = nx ? (nx > 0 ? box.x1 : box.x0) + nx * 1.6 : (box.x0 + box.x1) / 2;
        const z = nz ? (nz > 0 ? box.z1 : box.z0) + nz * 1.6 : (box.z0 + box.z1) / 2;
        if (!solids.inWater(x, z)) continue; // against the wall
        const b: any = Object.assign(newBody(x, SWIM.floatY, z), { mode: "swim" });
        const input: any = { ...newInput(), x: -nx, z: -nz };
        let t = 0;
        while (t < 6 && b.on !== box) move(b, input, solids, (t += DT), DT);
        assert.strictEqual(b.on, box, `${p.id} from ${nx},${nz}`);
        assert.ok(Math.abs(b.y - DECK) < 1e-6);
      }
    }
  });

  it("leaves no gap too narrow to swim through", () => {
    const boxes: any[] = stage.platforms.filter((p: any) => !p.move);
    const near = (p: any, x: number, z: number) => Math.hypot(Math.max(0, Math.abs(x - p.x) - p.w / 2), Math.max(0, Math.abs(z - p.z) - p.d / 2));
    for (const c of stage.columns) for (const p of boxes) {
      const gap = c.square ? Math.max(Math.abs(c.x - p.x) - (c.square + p.w) / 2, Math.abs(c.z - p.z) - (c.square + p.d) / 2) : near(p, c.x, c.z) - c.r * 1.55;
      assert.ok(gap > 1.2, `${p.id} and the column at ${c.x},${c.z}: ${gap.toFixed(2)} m`);
    }
    for (const a of boxes) for (const b of boxes) {
      if (a === b) continue;
      const gx = Math.abs(a.x - b.x) - (a.w + b.w) / 2;
      const gz = Math.abs(a.z - b.z) - (a.d + b.d) / 2;
      assert.ok(Math.hypot(Math.max(0, gx), Math.max(0, gz)) >= 1, `${a.id} and ${b.id}`);
    }
  });

  it("a raft carries whoever stands on it, exactly", () => {
    const c: any = courseOf(2);
    const solids: any = buildSolids(c);
    const raft = solids.byId[c.platforms.find((p: any) => p.move?.z).id];
    const b: any = newBody((raft.x0 + raft.x1) / 2, DECK, (raft.z0 + raft.z1) / 2);
    let t = 0;
    for (let i = 0; i < 10; i++) move(b, newInput(), solids, (t += DT), DT);
    const dz = b.z - raft.z0;
    let travelled = 0;
    for (let i = 0; i < 60 * 40; i++) {
      const z = b.z;
      move(b, newInput(), solids, (t += DT), DT);
      travelled += Math.abs(b.z - z);
      assert.strictEqual(b.mode, "ground");
      assert.ok(Math.abs(b.z - raft.z0 - dz) < 1e-6, "slid on the raft");
    }
    assert.ok(travelled > 10);
  });

  it("has one speed on land: Shift changes nothing there, and still helps in the water", () => {
    const far = (sprint: boolean, wet: boolean) => {
      const solids: any = buildSolids(stage);
      const b: any = wet ? Object.assign(newBody(-10, SWIM.floatY, -28), { mode: "swim" }) : newBody(-20, DECK, -4.5);
      for (let i = 1; i <= 120; i++) move(b, { ...newInput(), x: 1, sprint }, solids, i * DT, DT);
      return b.x;
    };
    assert.strictEqual(far(true, false), far(false, false));
    assert.ok(far(true, true) > far(false, true) + 0.8);
  });

  it("jumps as far at 30 frames a second as at 144", () => {
    const leap = (dt: number) => {
      const solids: any = buildSolids(stage);
      const b: any = newBody(0, DECK, 20);
      const input: any = { ...newInput(), z: -1, sprint: true };
      let t = 0;
      while (b.z > 14) move(b, input, solids, (t += dt), dt);
      const from = b.z;
      move(b, { ...input, jump: true }, solids, (t += dt), dt);
      while (b.mode === "air") move(b, input, solids, (t += dt), dt);
      return from - b.z;
    };
    const [slow, fast] = [leap(1 / 30), leap(1 / 144)];
    assert.ok(Math.abs(slow - fast) < 0.35, `${slow} vs ${fast}`);
    assert.ok(fast > 3.8 && fast < 4.6, `jump ${fast}`);
  });

  it("remembers a jump pressed just too early or just too late", () => {
    const solids: any = buildSolids(stage);
    const b: any = newBody(0, DECK + 0.15, 20); // falling, about to land
    let t = 0;
    move(b, { ...newInput(), jump: true }, solids, (t += DT), DT);
    let jumped = b.jumped;
    for (let i = 0; i < 12 && !jumped; i++) (move(b, newInput(), solids, (t += DT), DT), (jumped = b.jumped));
    assert.ok(jumped, "buffered");
    const c: any = newBody(0, DECK, -8.8);
    const go: any = { ...newInput(), z: -1 };
    while (c.mode !== "air" || c.sinceGround === 1) move(c, go, solids, (t += DT), DT);
    for (let i = 0; i < 3; i++) move(c, go, solids, (t += DT), DT);
    move(c, { ...go, jump: true }, solids, (t += DT), DT);
    assert.ok(c.jumped, "coyote time");
  });

  it("holds its breath, comes up when it runs out, and tires", () => {
    const solids: any = buildSolids(stage);
    const b: any = Object.assign(newBody(-10, SWIM.floatY, -28), { mode: "swim" });
    let t = 0;
    for (let i = 0; i < 60 * 3; i++) move(b, { ...newInput(), dive: true }, solids, (t += DT), DT);
    assert.ok(b.under && b.y < -3);
    for (let i = 0; i < 60 * 18.5; i++) move(b, { ...newInput(), dive: true }, solids, (t += DT), DT);
    assert.ok(b.y > -2.6, "forced up");
    const c: any = Object.assign(newBody(-10, SWIM.floatY, -28), { mode: "swim" });
    for (let i = 0; i < 60 * 6.2; i++) move(c, { ...newInput(), x: Math.sin(i / 20), z: Math.cos(i / 20), sprint: true }, solids, (t += DT), DT);
    assert.ok(c.tired && !c.sprinting);
  });

  it("is cheap: ten bodies cost a small part of a server tick", () => {
    const solids: any = buildSolids(stage);
    const bodies = Array.from({ length: 10 }, (_, i) => newBody(i * 3 - 15, DECK, -4));
    const input: any = { ...newInput(), z: -0.5 };
    const from = performance.now();
    for (let i = 1; i <= 2000; i++) for (const b of bodies) move(b, input, solids, i * DT, DT);
    const ms = (performance.now() - from) / 2000;
    console.log(`      ${ms.toFixed(3)} ms for ten players per tick`);
    assert.ok(ms < 1);
  });
});

describe("gear", () => {
  const flat = () => {
    const s: any = new Solids();
    s.box(0, 0, 60, 60, -1, 0.7);
    s.water = { y: 0, x0: -99, x1: 99, z0: -99, z1: 99 };
    return s;
  };
  // Highest point and time off the ground for one go. hold: keep jump pressed; again: press it a second time.
  const leap = (can: object, hold: boolean, again: boolean) => {
    const s = flat();
    const b: any = Object.assign(newBody(0, 0.7, 0), { can });
    const input: any = newInput();
    let top = 0;
    let air = 0;
    for (let i = 0; i < 400; i++) {
      input.jump = i === 5 || (again && i === 30);
      input.hold = hold && i > 5;
      move(b, input, s, i / 60, 1 / 60);
      top = Math.max(top, b.y - 0.7);
      if (b.mode === "air") air++;
    }
    return { top, air: air / 60, b };
  };
  it("double jump and jetpack lift further than a plain jump, and only when owned", () => {
    const plain = leap({}, true, true);
    assert.ok(plain.top < 1.7, `${plain.top}`);
    const twice = leap({ doubleJump: true }, false, true);
    assert.ok(twice.top > plain.top + 0.8 && twice.top < 4);
    const jet = leap({ jetpack: true }, true, false);
    assert.ok(jet.top > plain.top + 1.5 && jet.top < 9, `${jet.top}`);
    assert.strictEqual(jet.b.mode, "ground", "the fuel runs out");
    assert.ok(jet.b.fuel > 0.9, "and comes back on the ground");
  });
  it("the grappling hook pulls to its ring and lets go", () => {
    const b: any = newBody(0, 0.7, 20);
    b.hook = { x: 0, y: 8.6, z: 2, t: 0 };
    const s = flat();
    let near = 99;
    for (let i = 0; i < 300; i++) {
      move(b, newInput(), s, i / 60, 1 / 60);
      near = Math.min(near, Math.hypot(b.x, b.z - 2));
    }
    assert.ok(near < 2.4 && b.hook === null && b.mode === "ground", `${near} ${b.mode}`);
  });
});
