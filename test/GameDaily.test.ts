import assert from "assert";

import * as d from "../src/shared/game/daily.js";
import * as c from "../src/shared/game/campaign.js";
import { GameCore, solo } from "../src/shared/game/core.js";
import { STAGES, courseOf } from "../src/shared/game/stages/index.js";
import { earn, newProfile, sanitizeProfile } from "../src/shared/rules.js";

const DAY = 86400000;
const NOW = Date.UTC(2027, 0, 5, 12);
const reload = (p: any): any => sanitizeProfile(JSON.parse(JSON.stringify(p)));

describe("coming back", () => {
  it("rolls three different quests once a day, pays each and the grand prize once", () => {
    let p: any = newProfile();
    p.game.highest = 6;
    assert(d.roll(p, NOW, Math.random).ok);
    assert.strictEqual(new Set(p.game.daily.list.map((q: any) => q.id)).size, 3);
    p = reload(p);
    assert.strictEqual(d.roll(p, NOW + 3600e3, Math.random).error, "rolled");
    const all: any = Object.fromEntries(Object.keys(d.QUESTS).map((k) => [k, 999]));
    all.finished = 6;
    const got: any = d.count(p, all, NOW, earn);
    assert.strictEqual(got.done.length, 3);
    assert(got.grand.coins > got.done[0].coins);
    const coins = p.coins;
    p = reload(p);
    const again: any = d.count(p, all, NOW, earn);
    assert(again.done.length === 0 && !again.grand && p.coins === coins);
    assert(d.roll(p, NOW + DAY, Math.random).ok, "a new day, new quests");
    assert.strictEqual((d.count(p, {}, NOW + DAY, earn) as any).moved, false);
  });
  it("every quest can be asked of the players it is offered to", () => {
    for (let h = 1; h <= 20; h++) {
      const p: any = newProfile();
      p.game.highest = h;
      for (let i = 0; i < 40; i++) {
        p.game.daily = d.newDaily();
        d.roll(p, NOW, Math.random);
        for (const q of p.game.daily.list) assert(q.goal > 0 && (d.QUESTS as any)[q.id].text(q.goal, p.game).length > 5);
      }
    }
  });
  it("the pump earns about 15% of normal income, for 8 hours at most, and can't be emptied twice", () => {
    const p: any = newProfile();
    p.game.highest = 10;
    p.game.days = { day: d.dayOf(NOW), count: 1 };
    p.game.seen = NOW - 3600e3;
    assert(Math.abs(d.pumped(p.game, NOW) - c.incomeAt(10) * 0.15 * 60) < 2);
    p.game.seen = NOW - 100 * 3600e3;
    assert(Math.abs(d.pumped(p.game, NOW) - c.incomeAt(10) * 0.15 * 480) < 2);
    const got: any = d.welcome(p, NOW, earn);
    assert(got.pump > 0);
    assert.strictEqual((d.welcome(reload(p), NOW + 1000, earn) as any).quiet, true);
    assert.strictEqual(d.pumped({ ...p.game, seen: NOW + DAY }, NOW), 0, "a clock that runs backward");
  });
  it("a missed day costs one step of the streak, not all of it", () => {
    const p: any = newProfile();
    for (let i = 0; i < 6; i++) assert.strictEqual((d.welcome(p, NOW + i * DAY, earn) as any).day, i + 1);
    assert.strictEqual((d.welcome(p, NOW + 5 * DAY, earn) as any).day, undefined);
    assert.strictEqual((d.welcome(p, NOW + 7 * DAY, earn) as any).day, 6); // one day missed: 6 - 1 + 1
    assert.strictEqual((d.welcome(p, NOW + 60 * DAY, earn) as any).day, 1);
  });
  it("hides one thing in every stage, on a floor of every layout, and gives it once", () => {
    for (let s = 1; s <= 20; s++) for (let v = 0; v < 3; v++) {
      const at = Array.from({ length: (STAGES as any)[s - 1].halls.length }, (_, h) => [courseOf(s, h, v), d.findIn(courseOf(s, h, v))] as any).filter((x: any) => x[1]);
      assert.strictEqual(at.length, 1, `stage ${s}`);
      const [course, f] = at[0];
      assert(course.platforms.some((q: any) => Math.abs(q.x - f.x) <= q.w / 2 && Math.abs(q.z - f.z) <= q.d / 2 && Math.abs((q.y ?? 0.7) + 0.7 - f.y) < 0.01));
    }
    const p: any = newProfile();
    assert(d.find(p, 3, earn).ok);
    assert.strictEqual(d.find(reload(p), 3, earn).error, "owned");
  });
  it("counts swimming, pebbles and finished stages while playing", async () => {
    const p: any = newProfile();
    p.game.daily = { day: d.dayOf(Date.now()), list: [{ id: "swim", goal: 5, n: 0, stage: 0, paid: false }, { id: "coins", goal: 15, n: 0, stage: 0, paid: false }, { id: "stages", goal: 1, n: 0, stage: 0, paid: false }], grand: false };
    const said: any[] = [];
    const core: any = new GameCore({ send: (_: string, t: string, m: any) => said.push([t, m]), bank: solo(p), withWorm: false } as any);
    const me = core.join("a");
    for (let i = 0; i < 200; i++) {
      Object.assign(me, { x: 0, y: -1.3, z: -14, vx: 2.6, vz: 0, mode: "swim", hover: 0 });
      core.step(0.05, 1000 + i * 0.05);
      await null;
    }
    await new Promise((r) => setTimeout(r, 20));
    assert(said.some(([t, m]) => t === "quest" && m.done[0].id === "swim"), "the swimming quest is done");
  });
  it("a player's worm obeys the same rules: swimmers only, after a warning, and is paid for catches", async () => {
    const said: any[] = [];
    const p: any = newProfile();
    const core: any = new GameCore({ send: (id: string, t: string, m: any) => said.push([id, t, m]), bank: solo(p) } as any);
    const a = core.join("a");
    core.joinMonster("w", { name: "W" });
    const w = core.halls.get("1/0").worms[0];
    let t = 2000;
    const run = (s: number, mode: string) => {
      for (let i = 0; i < s * 20; i++) {
        Object.assign(a, { x: 0, y: mode === "swim" ? -1.35 : 0.7, z: -13.5, vx: 0, vz: 0, mode, hover: 0, safe: false });
        a.run.safeUntil = 0;
        a.dead = false;
        core.receive("w", "steer", [a.x - w.x, a.z - w.z, 1, 1, 0]);
        core.step(0.05, (t += 0.05));
        if (a.held) return true;
      }
      return false;
    };
    w.x = 0;
    w.z = -20;
    assert.strictEqual(run(25, "ground"), false, "never takes anyone on solid ground");
    w.x = 0;
    w.z = -19;
    said.length = 0;
    assert.strictEqual(run(25, "swim"), true);
    const order = said.filter((e) => e[1] === "worm").map((e) => e[2].type);
    assert(order.indexOf("notice") >= 0 && order.indexOf("notice") < order.indexOf("warn") && order.indexOf("warn") < order.indexOf("catch"), order.join());
    await new Promise((r) => setTimeout(r, 10));
    assert.strictEqual(core.monster.catches, 1);
    assert(core.monster.coins >= 75);
    core.leave("w");
    assert.strictEqual(w.driver, null);
  });
});
