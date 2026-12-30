// Times a bot on every route of every hall (layout 0), for the pacing simulator.
//   npx tsx scripts/halls.ts      -> scripts/halls.json
import { writeFileSync } from "fs";
import { Dynamics } from "../src/shared/game/dynamics.js";
import { move, newBody, newInput } from "../src/shared/game/move.js";
import { Pilot } from "../src/shared/game/pilot.js";
import { buildSolids } from "../src/shared/game/place.js";
import { STAGES, courseOf } from "../src/shared/game/stages/index.js";

const out: Record<string, Record<string, number>> = {};
for (const s of STAGES as any[]) for (let hall = 0; hall < s.halls.length; hall++) {
  const c: any = courseOf(s.id, hall, 0);
  const row: Record<string, number> = (out[`${s.id}/${hall}`] = {});
  for (const r of c.routes) {
    const solids: any = buildSolids(c, false);
    const dyn = new Dynamics(c, solids);
    for (const w of dyn.wheels) dyn.unlock(w.k, w);
    const b: any = newBody(r.path[0][0], 0.7, -3, Math.PI);
    const input: any = newInput();
    const pilot = new Pilot(r.path);
    let t = 0;
    while (!pilot.done && t < 400) {
      pilot.update(b, input, solids, 1 / 60);
      if (pilot.turn >= 0) (dyn.valves[pilot.turn].turned || dyn.turn(pilot.turn), (pilot.turn = -1));
      move(b, input, solids, (t += 1 / 60), 1 / 60);
      dyn.step(1 / 60, t, [b]);
      dyn.events.length = 0;
    }
    row[r.id] = Math.round(t * 10) / 10;
  }
}
writeFileSync(new URL("./halls.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(Object.keys(out).length, "halls");
