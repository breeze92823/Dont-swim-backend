import assert from "assert";

import { courseOf } from "../src/shared/game/stages/index.js";
import { buildSolids } from "../src/shared/game/place.js";
import { move, newBody, newInput } from "../src/shared/game/move.js";
import { Pilot } from "../src/shared/game/pilot.js";
import { DECK, SWIM } from "../src/shared/game/tuning.js";
import { LEAST_WARNING, LEVELS, Worm, levelAt } from "../src/shared/game/worm.js";
import { hopsOf } from "../src/shared/game/hops.js";
import { caught, comeBack, newRun, HEARTS } from "../src/shared/game/run.js";
import { fly, toss } from "../src/shared/game/throw.js";

const DT = 1 / 60;
const stage: any = courseOf(1);
const rng = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// A small world: bodies steered by brains, and one worm thinking 20 times a second.
// at: which stage it has the temper of; course: where.
function world(seed: number, level = "easy", brains: any[], at = 1, course: any = stage) {
  const solids: any = buildSolids(course);
  const rand = rng(seed);
  const worm: any = new Worm(solids, { level, rand, stage: at, hops: hopsOf(course) });
  const players = brains.map((brain, i) => Object.assign(newBody(0, DECK, -4), { id: `p${i}`, brain, input: newInput(), safe: false }));
  const log: any[] = [];
  const w = { solids, worm, players, log, time: seed * 7.3, rand };
  let owed = 0;
  return Object.assign(w, {
    tick() {
      w.time += DT;
      for (const p of players as any[]) {
        const was = p.mode;
        p.brain(p, w);
        move(p, p.input, solids, w.time, DT);
        if (was !== "swim" && p.mode === "swim" && p.splash > 2) worm.hear(p.x, p.z, "splash");
      }
      owed += DT;
      if (owed < 0.05) return;
      owed -= 0.05;
      worm.step(0.05, players);
      for (const e of worm.events.splice(0)) {
        const p: any = players.find((q: any) => q.id === e.id);
        log.push({ ...e, from: p ? Math.hypot(p.x - e.x, p.z - e.z) : 0, pz: p?.z ?? 0, at: w.time, mode: p?.mode, y: p?.y, on: p?.on });
      }
    },
  });
}
const near = { box: null, nx: 0, nz: 0, d: 0 } as any;
const ashore = (p: any, solids: any, sprint: boolean) => {
  solids.ledgeNear(p.x, p.z, 60, 1.35, near);
  Object.assign(p.input, { x: near.nx, z: near.nz, sprint, jump: false, dive: false });
};
// Puts a player in open water, `edge` m from the nearest platform, the worm not on top of them.
function drop(w: any, edge: number) {
  const { nav } = w.worm;
  for (let i = 0; i < 4000; i++) {
    const c = nav.cells[Math.floor(w.rand() * nav.cells.length)];
    const [x, z] = [nav.xOf(c), nav.zOf(c)];
    w.solids.ledgeNear(x, z, 60, 1.35, near);
    if (Math.abs(near.d - edge) < 0.8) return Object.assign(w.players[0], newBody(x, SWIM.floatY, z), { mode: "swim" });
  }
  throw new Error("no such place");
}

describe("the worm", function () {
  this.timeout(170_000); // seconds of calculating; small machines need several times longer

  it("reaches all open water and never swims through a platform", () => {
    const w: any = world(1, "easy", [(p: any) => (p.z = -55, p.x = -5)]);
    assert.ok(w.worm.nav.cells.length > 3000);
    let far = 0;
    for (let i = 0; i < 60 * 240; i++) {
      const { x, z } = w.worm;
      w.tick();
      far += Math.hypot(w.worm.x - x, w.worm.z - z);
      for (const b of w.worm.nav.boxes) assert.ok(!(w.worm.x > b.x0 && w.worm.x < b.x1 && w.worm.z > b.z0 && w.worm.z < b.z1), "inside a platform");
    }
    assert.ok(far > 200, `only swam ${far}`);
  });

  it("never takes anyone out of reach of the water, or without a sign (20 minutes, ten restless players)", () => {
    let catches = 0;
    const dry: Record<string, number> = { air: 0, ground: 0 };
    for (const level of ["easy", "hard"]) {
      const restless = (p: any, w: any) => {
        p.next = (p.next ?? 0) - DT;
        if (p.next < 0) {
          const a = w.rand() * 6.3;
          Object.assign(p.input, { x: Math.sin(a), z: Math.cos(a), sprint: w.rand() < 0.4, dive: w.rand() < 0.15 });
          p.next = 0.4 + w.rand() * 2.5;
        }
        p.input.jump = w.rand() < 0.02;
        if (p.z > -2) p.z = -4;
        if (p.z < -118) p.z = -110;
      };
      const w: any = world(level === "easy" ? 3 : 4, level, Array.from({ length: 10 }, () => restless), level === "easy" ? 1 : 12);
      w.players.forEach((p: any, i: number) => Object.assign(p, { x: i * 5 - 24, z: -4 }));
      for (let i = 0; i < 60 * 60 * 10; i++) {
        w.tick();
        const e = w.log.at(-1);
        if (e?.type === "catch" && !e.seen) {
          e.seen = true;
          catches++;
          assert.ok(["swim", "air", "ground"].includes(e.mode), e.mode);
          if (e.mode === "swim") continue;
          dry[e.mode]++;
          assert.ok(e.pz < -8 && e.pz > -112, "on a shore");
          const sign = w.log.findLast((s: any) => s.type === (e.mode === "air" ? "shadow" : "warn"));
          const least = levelAt(level, level === "easy" ? 1 : 12).warn;
          if (e.mode === "ground") assert.ok(sign && e.at - sign.at >= least - 0.06 && e.from < 1.6, `on a floor, ${e.at - sign?.at} s after the sign`);
          else assert.ok(w.log.some((s: any) => ["shadow", "warn", "notice"].includes(s.type) && e.at - s.at >= least - 0.06 && e.at - s.at < 12), "in the air without a sign");
        }
      }
    }
    console.log(`      ${catches} catches: ${dry.air} in the air, ${dry.ground} at an edge`);
    assert.ok(catches > 50);
  });

  it("an ambush shows itself first; whoever waits is left alone, whoever jumps is not", () => {
    // A gap of the long way in Stage 1: from s1b to s2.
    const hop = hopsOf(stage).find((h: any) => h.r === 0 && h.z < -26 && h.z > -30)!;
    const out: any = { jump: 0, wait: 0, first: 0 };
    for (const how of ["jump", "wait", "first"]) for (let s = 1; s <= 40; s++) {
      const w: any = world(s, "easy", [(p: any, q: any) => {
        const sign = q.log.find((e: any) => e.type === "shadow");
        Object.assign(p.input, { x: 0, z: 0, jump: false });
        if (how !== "wait" && sign && q.time - sign.at > 1.6) Object.assign(p.input, { z: -1, jump: p.z < -25.4 });
      }], 6);
      const [p] = w.players;
      Object.assign(p, { x: hop.x, z: -24.2 });
      const c = w.worm.nav.near(hop.x, hop.z);
      if (how !== "first") w.worm.teach = false;
      else w.worm.teach = true;
      Object.assign(w.worm, { x: w.worm.nav.xOf(c), z: w.worm.nav.zOf(c), y: -3, target: p.id, hold: 5 });
      w.worm.go("ambush");
      w.worm.say("shadow");
      for (let i = 0; i < 60 * 7 && w.worm.state !== "feast"; i++) w.tick();
      const leap = w.log.find((e: any) => e.type === "leap");
      if (leap) assert.ok(leap.at - w.log.find((e: any) => e.type === "shadow").at >= LEAST_WARNING - 0.06);
      if (w.log.some((e: any) => e.type === "catch" && (!leap || e.at - leap.at < 0.6))) out[how]++;
    }
    console.log(`      of 40: ${out.jump} taken who jumped, ${out.wait} who waited, ${out.first} by the first leap in Stage 1`);
    assert.ok(out.jump > 18 && out.jump < 38 && out.wait === 0 && out.first === 0);
  });

  it("comes for whoever stands at an edge for too long, and misses whoever steps back", () => {
    for (const back of [false, true]) {
      let taken = 0;
      for (let s = 1; s <= 30; s++) {
        const w: any = world(s, "easy", [(p: any, q: any) => {
          const sign = q.log.some((e: any) => e.type === "warn");
          Object.assign(p.input, { x: 0, z: back && sign && p.z > -36 ? -1 : 0 });
        }]);
        Object.assign(w.players[0], { x: 8, z: -31.9 }); // n2 begins at -31.5
        const until = w.time + 60;
        while (w.time < until && w.worm.state !== "feast" && !w.log.some((e: any) => e.type === "warn" && w.time - e.at > 3)) w.tick();
        assert.ok(w.log.some((e: any) => e.type === "warn"), "it never came");
        if (w.worm.state === "feast") taken++;
      }
      console.log(`      ${taken} of 30 taken who ${back ? "stepped back" : "stayed"}`);
      assert.ok(back ? taken === 0 : taken > 20);
    }
  });

  it("a pipe trembles before it is hit", () => {
    const pipes: any = courseOf(6, 0, 0);
    const pipe = pipes.platforms.find((p: any) => p.pipe && p.lane === "normal");
    let hits = 0;
    for (let s = 1; s <= 20; s++) {
      const w: any = world(s, "easy", [(p: any) => {
        // Up and down the pipe, never still
        p.dir = p.z < pipe.z - 4 ? 1 : p.z > pipe.z + 4 ? -1 : p.dir ?? -1;
        Object.assign(p.input, { x: (pipe.x - p.x) * 2, z: p.dir });
      }], 6, pipes);
      Object.assign(w.players[0], { x: pipe.x, y: 1.95, z: pipe.z });
      for (let i = 0; i < 60 * 40; i++) w.tick();
      for (const ram of w.log.filter((e: any) => e.type === "ram")) {
        hits++;
        const sign = w.log.findLast((e: any) => e.type === "tremble" && e.at < ram.at);
        assert.ok(sign && ram.at - sign.at >= levelAt("easy", 6).warn + 0.1, "without a sign");
      }
    }
    assert.ok(hits > 10, `${hits}`);
  });

  // Swims about without a care until warned, then heads for the nearest edge after `react` seconds.
  const alert = (react: number, sprint: boolean) => (p: any, w: any) => {
    const n = w.log.findLast?.((e: any) => e.type === "notice");
    if (n && w.time - n.at > react) ashore(p, w.solids, sprint);
    else {
      // Round and round one spot, so the edge stays as far away as it was.
      p.home ??= { x: p.x, z: p.z };
      const a = w.time * 1.6;
      Object.assign(p.input, { x: (p.home.x + Math.sin(a) - p.x) * 2, z: (p.home.z + Math.cos(a) - p.z) * 2, sprint: false });
    }
  };
  function trial(level: string, react: number, sprint: boolean, edge: number, n = 60) {
    let hunted = 0;
    let taken = 0;
    for (let s = 1; s <= n; s++) {
      const w: any = world(s, level, [alert(react, sprint)]);
      drop(w, edge);
      w.worm.calm = 0;
      const until = w.time + 40;
      while (w.time < until && w.players[0].mode === "swim" && w.worm.state !== "feast") w.tick();
      if (w.log.some((e: any) => e.type === "notice")) hunted++;
      if (w.worm.state === "feast") taken++;
    }
    return { hunted, escaped: 1 - taken / Math.max(1, hunted) };
  }

  it("a player who reacts to the first warning nearly always escapes", () => {
    for (const [level, least, mid] of [["easy", 0.97, 0.8], ["medium", 0.95, 0.6], ["hard", 0.9, 0.4]] as any) {
      const calm = trial(level, 0.7, false, 3);
      const far = trial(level, 0.7, true, 5);
      console.log(`      ${level}: ${(calm.escaped * 100).toFixed(0)}% from 3 m swimming normally, ${(far.escaped * 100).toFixed(0)}% from 5 m sprinting (${calm.hunted}+${far.hunted} hunts)`);
      const deep = trial(level, 0.7, true, 7.5);
      console.log(`        and ${(deep.escaped * 100).toFixed(0)}% from the middle of a long swim, 7.5 m out`);
      assert.ok(calm.escaped >= least && far.escaped >= least && deep.escaped >= mid, level);
    }
  });

  it("being quiet buys time, but nobody is safe in the water for ever", () => {
    const wait = (how: object) => {
      const t: number[] = [];
      for (let s = 1; s <= 40; s++) {
        const w: any = world(s, "easy", [(p: any) => {
          p.home ??= { x: p.x, z: p.z };
          const a = w.time * 1.6;
          Object.assign(p.input, { x: (p.home.x + Math.sin(a) - p.x) * 2, z: (p.home.z + Math.cos(a) - p.z) * 2 }, how);
        }]);
        const p = drop(w, 3);
        const c = w.worm.nav.near(p.x + 7, p.z); // it is already about
        Object.assign(w.worm, { calm: 0, x: w.worm.nav.xOf(c), z: w.worm.nav.zOf(c) });
        const from = w.time;
        while (w.time - from < 90 && !w.log.some((e: any) => e.type === "notice")) w.tick();
        t.push(w.time - from);
      }
      return t.sort((a, b) => a - b)[20];
    };
    const [still, swim, loud] = [wait({ x: 0, z: 0 }), wait({}), wait({ sprint: true })];
    console.log(`      noticed after ${still.toFixed(0)} s floating still, ${swim.toFixed(0)} s swimming, ${loud.toFixed(0)} s sprinting (median)`);
    assert.ok(still < 45 && still > swim * 1.3 && loud < swim);
  });

  it("a player who ignores it is usually taken", () => {
    const lost = trial("easy", 99, false, 4, 80);
    console.log(`      ${((1 - lost.escaped) * 100).toFixed(0)}% of careless swimmers taken`);
    assert.ok(lost.escaped < 0.4);
  });

  it("always warns first, twice", () => {
    for (const level of Object.keys(LEVELS)) {
      for (let s = 1; s <= 60; s++) {
        const w: any = world(s, level, [alert(99, false)]);
        drop(w, 4);
        const until = w.time + 60;
        while (w.time < until && w.worm.state !== "feast") w.tick();
        const c = w.log.find((e: any) => e.type === "catch");
        if (!c) continue;
        const notice = w.log.find((e: any) => e.type === "notice");
        const warn = w.log.findLast((e: any) => e.type === "warn");
        assert.ok(c.at - warn.at >= LEAST_WARNING, `${level}: ${c.at - warn.at}`);
        assert.ok(c.at - notice.at >= 2, `${level}: caught ${c.at - notice.at} s after the first sign`);
      }
    }
  });

  // Not a perfect swimmer: takes a second to get their bearings, does not swim quite straight, and
  // never reacts to anything.
  const person = (pilot: any, p: any, q: any) => {
    pilot.update(p, p.input, q.solids, DT);
    p.wet = p.mode === "swim" ? (p.wet ?? 0) + DT : 0;
    if (!p.wet) return;
    const k = p.wet < 1 ? 0.15 : 0.85;
    const a = Math.sin(p.wet * 1.3) * 0.45;
    const { x, z } = p.input;
    p.input.x = (x * Math.cos(a) - z * Math.sin(a)) * k;
    p.input.z = (z * Math.cos(a) + x * Math.sin(a)) * k;
  };
  it("never comes up right under somebody", () => {
    const from: number[] = [];
    let taken = 0;
    for (const level of Object.keys(LEVELS)) {
      for (let s = 1; s <= 60; s++) {
        const w: any = world(s, level, [alert(99, false)]);
        const p = drop(w, 2 + (s % 4) * 1.5);
        if (s % 3 === 0) Object.assign(w.worm, { x: p.x + 0.5, z: p.z }); // even if it happened to be there
        w.worm.calm = 0;
        const until = w.time + 40;
        while (w.time < until && w.worm.state !== "feast") w.tick();
        if (w.worm.state === "feast") taken++;
        from.push(...w.log.filter((e: any) => e.type === "warn").map((e: any) => e.from));
      }
    }
    console.log(`      opened its mouth ${Math.min(...from).toFixed(1)} to ${Math.max(...from).toFixed(1)} m away, ${from.length} times; ${taken} of 180 careless swimmers taken`);
    assert.ok(from.length > 150 && Math.min(...from) >= 2.9);
    assert.ok(taken > 100, "standing in a corner must not make anyone safe");
  });

  it("no way across is free any more, none is hopeless in Stage 1, and later stages are worse", () => {
    const all: any = { 1: 0, 6: 0 };
    for (const at of [1, 6]) for (const r of stage.routes) {
      let taken = 0;
      const n = 20;
      for (let s = 1; s <= n; s++) {
        const pilot = new Pilot(r.path);
        const w: any = world(s, "easy", [(p: any, q: any) => person(pilot, p, q)], at);
        Object.assign(w.players[0], { x: r.path[0][0], z: -3 });
        for (let i = 0; i < 20 * 20; i++) w.worm.step(0.05, [{ ...w.players[0], x: 0, z: -40, mode: "ground", facing: 0, safe: true }]); // it has been about for a while
        w.worm.events.length = 0;
        const until = w.time + 200;
        while (!pilot.done && w.worm.state !== "feast" && w.time < until) w.tick();
        if (w.worm.state === "feast") taken++;
      }
      all[at] += taken / n / 3;
      console.log(`      temper of Stage ${at}, ${r.id}: careless people taken in ${((taken / n) * 100).toFixed(0)}%`);
      if (at === 1) assert.ok(taken / n < 0.7, r.id);
    }
    assert.ok(all[6] > all[1] && all[6] > 0.25, JSON.stringify(all));
  });

  it("comes up to stare now and then, not all the time, and never attacks from it", () => {
    const w: any = world(9, "easy", [(p: any) => Object.assign(p, { x: 8, z: -36 })]);
    for (let i = 0; i < 60 * 60 * 15; i++) w.tick();
    const rises = w.log.filter((e: any) => e.type === "rise").map((e: any) => e.at);
    const gaps = rises.slice(1).map((t: number, i: number) => t - rises[i]);
    console.log(`      ${rises.length} times in 15 minutes, ${Math.min(...gaps).toFixed(0)} to ${Math.max(...gaps).toFixed(0)} s apart`);
    assert.ok(rises.length >= 3 && rises.length <= 20 && Math.min(...gaps) > 40);
    assert.ok(!w.log.some((e: any) => ["warn", "catch"].includes(e.type)));
  });

  it("a pebble can draw it off a swimmer, but not forever", () => {
    let fooled = 0;
    let later = 0;
    for (let s = 1; s <= 60; s++) {
      const w: any = world(s, "easy", [alert(99, false)]);
      drop(w, 4);
      w.worm.calm = 0;
      const until = w.time + 40;
      while (w.time < until && w.worm.state !== "hunt") w.tick();
      if (w.worm.state !== "hunt") continue;
      if (w.worm.hear(w.worm.x + 5, w.worm.z, "pebble")) fooled++;
      for (let i = 0; i < 5; i++) w.worm.hear(w.worm.x, w.worm.z, "pebble");
      if (w.worm.hear(w.worm.x, w.worm.z, "pebble")) later++;
    }
    assert.ok(fooled > 40 && later < fooled / 3, `${fooled} then ${later}`);
  });

  it("shares its attention between swimmers", () => {
    const paddle = (k: number) => (p: any, w: any) => {
      Object.assign(p.input, { x: Math.sin(w.time + k), z: Math.cos(w.time + k) });
      const h = p.home;
      if (h && Math.hypot(p.x - h.x, p.z - h.z) > 3) Object.assign(p.input, { x: (h.x - p.x) / 3, z: (h.z - p.z) / 3 });
      if (h && p.mode !== "swim") Object.assign(p, newBody(h.x, SWIM.floatY, h.z), { mode: "swim" });
    };
    const w: any = world(5, "easy", [paddle(0), paddle(1), paddle(2)]);
    w.players.forEach((p: any, i: number) => {
      p.home = { x: 15 + (i - 1) * 2, z: -43 + i * 2 };
      Object.assign(p, newBody(p.home.x, SWIM.floatY, p.home.z), { mode: "swim" });
    });
    for (let i = 0; i < 60 * 60 * 8; i++) w.tick();
    const n = w.log.filter((e: any) => e.type === "notice").reduce((m: any, e: any) => ((m[e.id] = (m[e.id] ?? 0) + 1), m), {});
    const all: number[] = Object.values(n);
    assert.ok(all.length === 3 && Math.max(...all) < 0.6 * all.reduce((a, b) => a + b), JSON.stringify(n));
  });

  it("leaves a player who has just come back alone", () => {
    const w: any = world(2, "hard", [(p: any) => (p.safe = true)]);
    drop(w, 5);
    for (let i = 0; i < 60 * 60; i++) w.tick();
    assert.ok(!w.log.some((e: any) => ["notice", "warn", "catch"].includes(e.type)));
  });

  it("hearts: three catches, then the streak goes and they refill", () => {
    const r: any = newRun();
    r.streak = 4;
    assert.deepStrictEqual([caught(r), r.hearts, r.streak], [false, 2, 4]);
    comeBack(r, 10);
    assert.deepStrictEqual([r.hearts, r.safeUntil], [2, 13]);
    caught(r);
    assert.deepStrictEqual([caught(r), r.hearts, r.streak], [true, 0, 0]);
    comeBack(r, 20);
    assert.strictEqual(r.hearts, HEARTS);
  });

  it("pebbles land in the water or bounce off tiles", () => {
    const solids: any = buildSolids(stage);
    const land = (yaw: number, pitch: number, x = 0, z = -8) => {
      const p: any = toss(x, DECK + 1.65, z, yaw, pitch);
      let hit = "";
      for (let i = 0; i < 300 && !hit; i++) hit = fly(p, solids, DT);
      return { hit, d: Math.hypot(p.x - x, p.z - z) };
    };
    assert.strictEqual(land(-0.9, 0.1).hit, "water");
    assert.strictEqual(land(0, -1.4).hit, "solid");
    const d = land(-0.75, 0.35, 10, -8).d;
    assert.ok(d > 12 && d < 40, `threw ${d} m`);
  });

  it("is cheap enough for a small server", () => {
    const w: any = world(6, "hard", Array.from({ length: 10 }, (_, i) => (p: any) => Object.assign(p, { mode: "swim", x: 15, z: -20 - i * 8, vx: 2, vz: 0 })));
    const from = performance.now();
    for (let i = 0; i < 4000; i++) w.worm.step(0.05, w.players);
    const ms = (performance.now() - from) / 4000;
    console.log(`      ${ms.toFixed(3)} ms a step, 20 steps a second`);
    assert.ok(ms < 1);
  });
});
