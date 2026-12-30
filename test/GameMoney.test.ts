import assert from "assert";

import { CHEST_LOOT, GATES as TABLE, GEAR, UPGRADES } from "../src/shared/economy.js";
import * as c from "../src/shared/game/campaign.js";
import { earn, newProfile, sanitizeProfile } from "../src/shared/rules.js";

const report = (x: object = {}) => ({ stage: 1, halls: 1, routes: ["safe"], time: 60, real: true, streak: 1, level: "easy", lightsOut: false, found: 0, ...x });

const GATES = TABLE as Record<number, number>;
describe("the campaign's money", () => {
  it("pays for stages, stars, streaks and brave routes, and never for an unbelievable time", () => {
    const p: any = newProfile();
    const first: any = c.finishStage(p, report(), earn);
    assert(first.ok && first.fresh.length === 1 && p.game.highest === 2 && p.wins === 1);
    const again: any = c.finishStage(p, report(), earn);
    assert(again.coins < first.coins && again.fresh.length === 0);
    const brave: any = c.finishStage(p, report({ routes: ["risky"] }), earn);
    assert(brave.coins > first.coins);
    const streak: any = c.finishStage(p, report({ streak: 99 }), earn);
    assert(streak.coins <= Math.ceil(again.coins * 1.5));
    const before = JSON.stringify(p);
    assert.strictEqual(c.finishStage(p, report({ real: false }), earn).ok, false);
    assert.strictEqual(c.finishStage(p, report({ stage: 9 }), earn).ok, false, "a stage that is not open");
    assert.strictEqual(JSON.stringify(p), before);
  });
  it("gates take part payments, remember them and never take too much", () => {
    const p: any = newProfile();
    p.game.highest = 10;
    p.coins = 100;
    assert.strictEqual(c.payGate(p, 10).error, "locked"); // Stage 10 is not finished yet
    c.finishStage(p, report({ stage: 10, halls: 3 }), earn);
    assert.strictEqual(p.game.highest, 10, "the gate is still shut");
    p.coins = 100;
    assert.deepStrictEqual(c.payGate(p, 10), { ok: true, paid: 100, left: GATES[10] - 100, open: false });
    assert.strictEqual(c.payGate(p, 10).error, "coins");
    const q: any = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    q.coins = 5000;
    assert.deepStrictEqual(c.payGate(q, 10), { ok: true, paid: GATES[10] - 100, left: 0, open: true });
    assert.strictEqual(q.coins, 5000 - GATES[10] + 100);
    assert.strictEqual(q.game.highest, 11);
    assert.strictEqual(c.payGate(q, 10).paid, 0);
  });
  it("has three gates in the whole campaign, none before Stage 10, each about one walk's pay", () => {
    assert.deepStrictEqual(Object.keys(GATES), ["10", "14", "18"]);
    for (const [stage, halls] of [[10, 3], [14, 4], [18, 4]]) {
      const p: any = newProfile();
      p.game.highest = stage;
      const { coins }: any = c.finishStage(p, report({ stage, halls }), earn);
      assert(GATES[stage] < coins * 1.05 && GATES[stage] > coins * 0.4, `${stage}: pays ${coins}`);
    }
    // Somebody who stood before a gate that is gone walks on.
    assert.strictEqual(c.sanitizeGame({ highest: 4, cleared: 4, gates: { 4: 100 } }).highest, 5);
    assert.strictEqual(c.sanitizeGame({ highest: 10, cleared: 10 }).highest, 10);
  });
  it("sells everything for Coins only, at the listed price", () => {
    for (const id in GEAR) {
      const p: any = newProfile();
      p.coins = (GEAR as any)[id].price - 1;
      assert.strictEqual(c.buyGear(p, id).error, "coins");
      p.coins++;
      assert.strictEqual(c.buyGear(p, id).ok, true);
      assert.strictEqual(p.coins, 0);
    }
    assert.strictEqual(c.buyGear(newProfile() as any, "__proto__").error, "unknown");
    assert.strictEqual(c.upgrade(newProfile() as any, "constructor").error, "unknown");
  });
  it("upgrades cost about 1.5 times more each level, ten levels, swimming +35% at most", () => {
    const p: any = newProfile();
    p.coins = 1e9;
    let last = 0;
    for (let i = 0; i < 10; i++) {
      const price = c.upgradePrice("swim", i);
      if (last) assert(price / last > 1.4 && price / last < 1.6);
      last = price;
      assert(c.upgrade(p, "swim").ok);
    }
    assert.strictEqual(c.upgrade(p, "swim").error, "owned");
    assert(Math.abs(c.perks(p).swim - 1.35) < 1e-9);
    for (const id in UPGRADES) assert((UPGRADES as any)[id].price > 0);
  });
  it("2x Coins costs about 20 minutes of income and runs out by playing", () => {
    const p: any = newProfile();
    p.coins = 1e6;
    assert.strictEqual(c.doublePrice(p.game), 450);
    p.game.highest = 15;
    assert(Math.abs(c.doublePrice(p.game) / c.incomeAt(15) - 20) < 1);
    assert(c.buyGear(p, "double").ok);
    const one: any = c.finishStage(p, report(), earn);
    c.playFor(p, 1800);
    const two: any = c.finishStage(p, report({ streak: 1, routes: ["normal"] }), earn);
    assert(one.coins > two.coins * 1.8);
    assert.strictEqual(p.game.double, 0);
  });
  it("chests: chances add up to 100, one for every time a stage is finished", () => {
    assert.strictEqual(CHEST_LOOT.reduce((n, d) => n + d.chance, 0), 100);
    const p: any = newProfile();
    assert(c.openChest(p, 1, earn).ok);
    assert.strictEqual(c.openChest(p, 1, earn).error, "owned");
    const q: any = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    assert.strictEqual(c.openChest(q, 1, earn).error, "owned", "a reload changes nothing");
    c.finishStage(q, report(), earn);
    assert(c.openChest(q, 1, earn).ok);
  });
  it("gives a star each for no catches, a fast time and the dark, once", () => {
    const p: any = newProfile();
    const r: any = c.finishStage(p, report({ clean: true, par: 50, time: 45, lightsOut: true }), earn);
    assert.deepStrictEqual(r.fresh, ["safe", "clean", "swift", "dark"]);
    const slow: any = c.finishStage(p, report({ clean: true, par: 50, time: 60 }), earn);
    assert.deepStrictEqual(slow.fresh, []);
    assert(slow.coins < r.coins / 2);
  });
  it("takes an average player 18 to 26 hours", async () => {
    const { report: pace } = await import("../scripts/pace.mjs" as any);
    const got = pace(40);
    console.log(`      good ${got.good.hours.toFixed(1)} h, average ${got.average.hours.toFixed(1)} h, casual ${got.casual.hours.toFixed(1)} h`);
    assert(got.average.hours > 17.5 && got.average.hours < 26.5, `${got.average.hours} hours`);
    const most = Math.max(...got.average.stages.map((s: any) => s.walks));
    assert(most < 8, `one stage is walked ${most} times`);
  });
  it("cleans a damaged save", () => {
    const g = c.sanitizeGame({ highest: 999, stars: { 1: ["safe", "cheat"], 40: ["safe"] }, gates: { 4: 1e9, 10: 1e9 }, up: { swim: 50, x: 1 }, gear: { hook: 7 }, double: -4, chests: ["a", 3, 3] });
    assert.deepStrictEqual([g.highest, g.stars, g.gates, g.up, g.gear, g.double, g.chests], [20, { 1: ["safe"] }, { 10: (GATES as any)[10] }, { swim: 10 }, { hook: 1 }, 0, [3]]);
  });
});
