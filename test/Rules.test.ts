import assert from "assert";
import { existsSync, readFileSync } from "fs";

import { CRATES, EQUIPMENT, FREE_GIFT, MEDIC, SKINS, UNLOCKS } from "../src/shared/economy.js";
import * as rules from "../src/shared/rules.js";

const rich = (coins = 1e6) => Object.assign(rules.newProfile(), { coins });

describe("rules", () => {
  it("every crate's chances add up to 100 and name real items", () => {
    const lists: any = { medic: MEDIC, equipment: EQUIPMENT, skin: SKINS };
    for (const drops of [CRATES.wooden.drops, CRATES.limited.drops, FREE_GIFT.drops] as any[][]) {
      assert.ok(Math.abs(drops.reduce((s, d) => s + d.chance, 0) - 100) < 1e-9);
      for (const d of drops) if (d.kind !== "coins") assert.ok(lists[d.kind][d.id], `${d.kind} ${d.id}`);
    }
  });

  it("rolls match the advertised chances", () => {
    const n = 200_000;
    const seen: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const d: any = rules.roll(CRATES.limited.drops);
      seen[d.id] = (seen[d.id] ?? 0) + 1;
    }
    for (const d of CRATES.limited.drops) assert.ok(Math.abs((seen[d.id] / n) * 100 - d.chance) < 0.5, d.id);
  });

  it("refuses what the player can't pay for, already owns, or can only find in a crate", () => {
    const p = rich(100);
    assert.strictEqual(rules.buy(p, "equipment", "flashlight").error, "coins");
    assert.strictEqual(rules.buy(p, "equipment", "trident").error, "crateOnly");
    assert.strictEqual(rules.buy(p, "equipment", "constructor").error, "unknown");
    assert.strictEqual(rules.buy(p, "nope", "flashlight").error, "unknown");
    assert.strictEqual(p.coins, 100);
    p.coins = 1000;
    assert.ok(rules.buy(p, "equipment", "flashlight").ok);
    assert.strictEqual(p.coins, 750);
    assert.strictEqual(p.hand, "flashlight");
    assert.strictEqual(rules.buy(p, "equipment", "flashlight").error, "owned");
  });

  it("worm skins boost every coin", () => {
    const p = rich(24_000);
    rules.buy(p, "skin", "cosmic");
    assert.strictEqual(p.skin, "cosmic");
    assert.strictEqual(rules.earn(p, 100), 200);
    assert.strictEqual(rules.earn(p, 100, 2), 400);
  });

  it("the gift waits for its cooldown", () => {
    const p = rules.newProfile();
    assert.ok(rules.claimGift(p, 1000).ok);
    assert.strictEqual(p.coins, FREE_GIFT.first);
    assert.strictEqual(rules.claimGift(p, 2000).error, "wait");
    assert.ok(rules.claimGift(p, 1000 + FREE_GIFT.cooldownMs).ok);
  });

  it("bounds a match report", () => {
    const p = rules.newProfile();
    const match = { mode: "normal", difficulty: "easy", lightsOut: false };
    rules.finishMatch(p, match, { result: "win", coinsEarned: 1e9, time: 1 });
    assert.deepStrictEqual([p.wins, p.runs, p.coins], [0, 1, 160], "too fast to be a win; coins capped");
    rules.finishMatch(p, match, { result: "win", coinsEarned: 80, time: 42.5 });
    assert.deepStrictEqual([p.wins, p.best], [1, { "normal-easy": 42500 }]);
    rules.finishMatch(p, match, { result: "quit", coinsEarned: 80, time: 42 });
    assert.strictEqual(p.runs, 2);
  });

  it("never trusts a stored profile", () => {
    const p = rules.sanitizeProfile({ coins: -5, wins: "9", equipment: ["duck", "duck", "hack"], wear: "trident", hand: "duck", skin: "gold", medic: { medkit: 1e9, x: 3 } });
    assert.deepStrictEqual([p.coins, p.wins, p.equipment, p.wear, p.hand, p.skin, p.medic], [0, 0, ["duck"], "", "", "", { medkit: 99 }]);
  });

  it("only the first door is open to a new player", () => {
    const p = rules.newProfile();
    for (const mode of ["normal", "lightsOut"] as const)
      for (const difficulty of ["easy", "medium", "hard"] as const)
        assert.strictEqual(rules.isUnlocked(p, { mode, difficulty }), UNLOCKS[mode][difficulty] === 0);
  });

  it("the client has the same shared files", function () {
    const client = new URL("../../Dont-swim/src/shared/", import.meta.url);
    if (!existsSync(client)) this.skip(); // the backend repo checked out alone
    for (const f of ["layout.js", "economy.js", "rules.js", "parties.js"]) {
      assert.strictEqual(readFileSync(new URL(f, client), "utf8"), readFileSync(new URL(`../src/shared/${f}`, import.meta.url), "utf8"), `${f}: run "npm run sync-shared" in the client`);
    }
  });
});
