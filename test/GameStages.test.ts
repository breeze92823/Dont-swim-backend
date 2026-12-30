import assert from "assert";

import { ENDLESS, STAGES, VARIANTS, courseOf, weekOf } from "../src/shared/game/stages/index.js";
import { buildSolids, routesWalked } from "../src/shared/game/place.js";
import { move, newBody, newInput } from "../src/shared/game/move.js";
import { Pilot } from "../src/shared/game/pilot.js";
import { Dynamics } from "../src/shared/game/dynamics.js";
import { DECK } from "../src/shared/game/tuning.js";

const DT = 1 / 60;
// STAGE=7 checks one stage only.
const only = Number(process.env.STAGE) || 0;
// PART=2/6 (run.mjs): every sixth of what follows.
const [part, parts] = (process.env.PART || "0/1").split("/").map(Number);
const mine = (n: number) => n % parts === part;

export function walk(course: any, route: any, start = 0) {
  const solids: any = buildSolids(course, false);
  const dyn = new Dynamics(course, solids);
  const b: any = newBody(route.path[0][0], DECK, -3, Math.PI);
  const input: any = newInput();
  const pilot = new Pilot(route.path);
  const touched = new Set<string>();
  const ids = new Map(course.platforms.map((p: any) => [solids.byId[p.id], p.id]));
  let t = start;
  let swum = 0;
  let worstAir = 99;
  while (!pilot.done) {
    pilot.update(b, input, solids, DT);
    if (pilot.turn >= 0) {
      if (!dyn.valves[pilot.turn].turned) dyn.turn(pilot.turn);
      pilot.turn = -1;
    }
    move(b, input, solids, (t += DT), DT);
    dyn.step(DT, t, [b]);
    dyn.events.length = 0;
    swum += b.swum;
    worstAir = Math.min(worstAir, b.air);
    if (b.on && ids.has(b.on)) touched.add(ids.get(b.on) as string);
    if (pilot.stuck > 26 || t - start > 400) return { ok: false, where: `before ${route.path[pilot.at]} at ${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)} (${b.mode})`, time: t - start, swum, touched, air: worstAir };
  }
  return { ok: true, where: "", time: t - start, swum, touched, air: worstAir };
}

describe("stages", function () {
  this.timeout(170_000); // seconds of calculating; small machines need several times longer
  for (const s of STAGES as any[]) {
    if ((only && s.id !== only) || !mine(s.id)) continue;
    it(`${s.id}. ${s.name}: every route of every layout works without gear and earns its star`, () => {
      const line: string[] = [];
      const wrong: string[] = [];
      for (let hall = 0; hall < s.halls.length; hall++) for (let v = 0; v < VARIANTS; v++) {
        const c: any = courseOf(s.id, hall, v);
        assert.ok(c.routes.length >= 3);
        for (const r of c.routes) {
          const w = walk(c, r, v * 5.3);
          if (!w.ok) wrong.push(`hall ${hall + 1} layout ${v}, ${r.id}: ${w.where}`);
          else if (!routesWalked(c, w.touched).includes(r.id)) wrong.push(`hall ${hall + 1} layout ${v}: no star for ${r.id}`);
          if (w.air < 5) wrong.push(`hall ${hall + 1} layout ${v}, ${r.id}: only ${w.air.toFixed(1)} s of air left`);
          if (!v) line.push(`${r.id} ${w.time.toFixed(0)}s/${w.swum.toFixed(0)}m`);
        }
      }
      console.log(`      ${line.join("  ")}`);
      assert.deepStrictEqual(wrong, []);
    });
  }
});

describe("endless", function () {
  this.timeout(170_000); // seconds of calculating; small machines need several times longer
  const now = weekOf(Date.now() / 1000);
  // Spread over WEEK=0..3 so that they can run side by side.
  const part = process.env.WEEK === undefined ? [0, 1, 2] : [Number(process.env.WEEK) * 3, Number(process.env.WEEK) * 3 + 1, Number(process.env.WEEK) * 3 + 2];
  for (const w of part) {
    if ((only && only !== ENDLESS) || !mine(w + 3)) continue;
    it(`week +${w}: the first 24 halls can be crossed by every route`, () => {
      const wrong: string[] = [];
      for (let n = 0; n < 24; n++) {
        const c: any = courseOf(ENDLESS, n, 0, now + w);
        for (const r of c.routes) {
          const got = walk(c, r, n * 3.1);
          if (!got.ok) wrong.push(`hall ${n + 1} ${r.id}: ${got.where}`);
          else if (got.air < 4) wrong.push(`hall ${n + 1} ${r.id}: out of air`);
        }
      }
      assert.deepStrictEqual(wrong, []);
    });
  }
});
