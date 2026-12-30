// Fills a game with bots that really play it: they go through a hub door in parties, cross the halls
// with the player's own movement code, get caught, and start again.
//   npx tsx test/gamebots.ts 10 [ws://localhost:2567] [seconds] [door] [spread]
// spread: every bot in another stage, the most work a room can have (development servers only).
import { Client } from "@colyseus/sdk";

import { DOORS, padCentre } from "../src/shared/layout.js";
import { openGame } from "./wire.js";
import { Dynamics } from "../src/shared/game/dynamics.js";
import { move, newBody, newInput, place } from "../src/shared/game/move.js";
import { Pilot } from "../src/shared/game/pilot.js";
import { buildSolids, nextOrigin } from "../src/shared/game/place.js";
import { after, courseOf } from "../src/shared/game/stages/index.js";

const count = Number(process.argv[2]) || 9;
const url = process.argv[3] || "ws://localhost:2567";
const seconds = Number(process.argv[4]) || 600;
const door = Number(process.argv[5]) || 0;
const spread = process.argv[6] === "spread";
const names = ["Splash", "Bubbles", "Finn", "Coral", "Marina", "Wade", "Pearl", "Gill", "Dory", "Squirt"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const where = new Map<number, string>();
const seen = { caught: 0, cleared: 0, fix: 0, pushed: 0, bytes: 0, cost: [] as number[], rooms: new Set<string>() };

async function play(client: any, seat: string, i: number) {
  const room: any = openGame(client, seat);
  seen.rooms.add(room.gameId);
  const b: any = newBody();
  const input = newInput();
  let variant = 0;
  let offset = 0;
  let course: any = null;
  let solids: any = null;
  let dyn: any = null;
  let pilot: any = null;
  let still = 0;
  const lane = ["safe", "normal", "risky"][i % 3];
  const enter = (stage: number, hall: number, roomed: boolean) => {
    course = courseOf(stage, hall, variant);
    solids = buildSolids(course, roomed);
    dyn = new Dynamics(course, solids);
    const r = course.routes.find((x: any) => x.id === lane) ?? course.routes[0];
    pilot = new Pilot([...(roomed ? [[0, 28]] : []), [0, 6], [r.path[0][0] * 0.3, -3], ...r.path, [course.hall.exit.x, -course.hall.length - 5]] as any);
  };
  const on: Record<string, (m: any) => void> = {
    welcome: (m) => ((variant = m.variant), (offset = m.now - Date.now())),
    place: (m) => {
      enter(m.stage, m.hall, true);
      where.set(i, `${m.stage}.${m.hall}`);
      dyn.load(m.dyn);
      place(b, m.x, m.y, m.z, m.facing);
      still = 1 + Math.random() * 4;
    },
    caught: () => {
      seen.caught++;
      still = 99;
      setTimeout(() => room.send("back", {}), 3000 + Math.random() * 3000);
    },
    cleared: () => seen.cleared++,
    fix: ([x, y, z]) => (seen.fix++, place(b, x, y, z)),
    pushed: (m) => (seen.pushed++, Object.assign(b, { vx: m.vx, vz: m.vz, vy: m.up, mode: "air", on: null, dazed: 0.5 })),
    snap: (m) => {
      if (m.d && course && m.h === course.stage * 1000 + course.index) dyn.load(m.d);
      if (Math.random() < 0.002) for (const r of m.p) if (r[0] !== room.sessionId && Math.hypot(r[1] - b.x, r[3] - b.z) < 2) room.send("push", { to: r[0] });
    },
    pong: (m) => m.cost !== undefined && seen.cost.push(m.cost),
  };
  room.onMessage("*", (type: string, m: any) => {
    seen.bytes += JSON.stringify(m ?? null).length;
    on[type]?.(m);
  });
  room.send("ready");
  let last = Date.now();
  room.timer = setInterval(() => {
    if (!course) return;
    const now = Date.now();
    const dt = Math.min(0.2, (now - last) / 1000);
    last = now;
    if ((still -= dt) > 0) return;
    pilot.update(b, input, solids, dt);
    move(b, input, solids, (now + offset) / 1000, dt);
    dyn.step(dt, (now + offset) / 1000, [b]);
    room.send("move", [b.x, b.y, b.z, b.vx, b.vz, b.facing, (b.sprinting ? 4 : 0) | (b.mode === "climb" ? 8 : 0)]);
    if (pilot.turn >= 0) {
      room.send("turn", { i: pilot.turn });
      pilot.turn = -1;
    }
    if (pilot.stuck > 30) room.send("home", {});
    if (Math.random() < 0.004) room.send("throw", { k: "pebble", x: b.x, y: b.y + 1.6, z: b.z, yaw: Math.random() * 6, pitch: 0.2 });
    if (b.z < -course.hall.length - 3) {
      const o = nextOrigin(course);
      const to = after(course.stage, course.index);
      if (!to) return room.send("home", {});
      room.send("go", {});
      b.x -= o.x;
      b.z -= o.z;
      enter(to.stage, to.hall, false);
    }
  }, 50);
  if (spread) setTimeout(() => room.send("test", { stage: 3 + i * 2 > 20 ? 20 : 3 + i * 2 }), 800);
  if (!i) setInterval(() => room.send("ping", { a: 0 }), 2000);
  return room;
}

const games: any[] = [];
for (let i = 0; i < count; i += 4) {
  const party = [];
  for (let k = i; k < Math.min(count, i + 4); k++) {
    const client = new Client(url);
    const hub: any = await client.joinOrCreate("hub", { name: `${names[k % names.length]}${k + 1}` });
    hub.reconnection.enabled = false;
    hub.onMessage("*", () => {});
    const { x, z } = padCentre(DOORS[door]);
    const seat = new Promise((r) => hub.onMessage("startMatch", (m: any) => r(m.game)));
    hub.send("move", [x, 0, z, 0, 0, 0]);
    hub.send("joinDoor", { door: DOORS[door].id });
    party.push({ client, hub, seat, k });
    await wait(60);
  }
  party[0].hub.send("startNow");
  for (const p of party) games.push(await play(p.hub, (await p.seat) as string, p.k));
  await wait(3800); // the door shuts for a moment
}
console.log(`${games.length} bots in ${seen.rooms.size} game(s)`);
const from = Date.now();
seen.bytes = 0;
setTimeout(() => {
  const s = (Date.now() - from) / 1000;
  const c = seen.cost.sort((a, b) => a - b);
  console.log("stages", [...where.values()].join(" "));
  console.log(JSON.stringify({ seconds: Math.round(s), caught: seen.caught, cleared: seen.cleared, putBack: seen.fix, pushed: seen.pushed, kBperPlayerPerSecond: +(seen.bytes / 1024 / s / games.length).toFixed(1), stepMs: c.length ? +c[Math.floor(c.length / 2)].toFixed(3) : null, worstStepMs: c.at(-1) }));
  for (const g of games) {
    clearInterval(g.timer);
    g.send("quit");
  }
  setTimeout(() => process.exit(0), 400);
}, seconds * 1000);
