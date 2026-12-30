import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { MemoryStore, __setStoreForTest } from "../src/db.js";
import { DOORS, padCentre } from "../src/shared/layout.js";
import { CRATES } from "../src/shared/economy.js";
import { limitedSeason, newProfile } from "../src/shared/rules.js";
import { sleep, testServer, until } from "./server.js";
import { openGame } from "./wire.js";

describe("hub room", function () {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let store: MemoryStore;
  let room: any;
  before(async () => (colyseus = await testServer()));
  beforeEach(async () => {
    await colyseus.cleanup();
    __setStoreForTest((store = new MemoryStore()));
    room = await colyseus.createRoom("hub", {});
  });

  async function join(name: string, options: object = {}) {
    const client: any = await colyseus.connectTo(room, { name, ...options });
    client.log = [] as any[];
    client.onMessage("*", (type: string, msg: any) => client.log.push([type, msg]));
    client.got = (type: string) => client.log.filter((e: any) => e[0] === type).map((e: any) => e[1]);
    return client;
  }
  const standAt = (c: any, i: number) => {
    const { x, z } = padCentre(DOORS[i]);
    c.send("move", [x, 0, z, 0, 0, 0]);
    c.send("joinDoor", { door: DOORS[i].id });
  };
  const members = (i: number) => room.state.doors[i].members.split(",").filter(Boolean);
  const save = (uid: string, patch: object) => store.docs.set(uid, { profile: { ...newProfile(), ...patch }, rev: 1, name: "x" });

  it("forms a party, hands the lead on, and caps it at four", async () => {
    const cs = [];
    for (let i = 0; i < 5; i++) cs.push(await join(`P${i}`));
    for (const c of cs) standAt(c, 0); // all five at once
    await sleep(120);
    assert.deepStrictEqual(members(0), cs.slice(0, 4).map((c) => c.sessionId));
    assert.strictEqual(cs[4].got("result").pop().error, "full");
    assert.strictEqual(room.state.doors[0].status, "open");

    cs[1].send("startNow"); // not the leader
    await sleep(60);
    assert.strictEqual(room.state.doors[0].status, "open");
    cs[0].send("leaveParty");
    await sleep(60);
    assert.deepStrictEqual(members(0), cs.slice(1, 4).map((c) => c.sessionId));
    cs[1].send("startNow"); // now they are
    await sleep(80);
    assert.strictEqual(room.state.doors[0].status, "teleporting");
    const match = cs[2].got("startMatch")[0];
    assert.strictEqual(match.difficulty, "easy");
    assert.deepStrictEqual(match.players.map((p: any) => p.leader), [true, false, false]);
    standAt(cs[4], 0);
    await sleep(60);
    assert.strictEqual(cs[4].got("result").pop().error, "teleporting");
  });

  it("drops a disconnected member at once and lets them come back to the hub", async () => {
    const a = await join("A");
    const b = await join("B");
    standAt(a, 1);
    standAt(b, 1);
    await sleep(80);
    a.connection.close(4010); // not a goodbye
    await sleep(80);
    assert.deepStrictEqual(members(1), [b.sessionId]);
    assert.ok(room.state.players.has(a.sessionId), "keeps its place for a while");
    b.leave();
    await sleep(80);
    assert.strictEqual(room.state.doors[1].status, "idle");
  });

  it("refuses locked doors and players who are not there", async () => {
    const a = await join("A");
    standAt(a, 3);
    await until(() => a.got("result").length);
    assert.strictEqual(a.got("result").pop().error, "locked");
    a.send("move", [-4, 0, 4, 0, 0, 0]);
    a.send("joinDoor", { door: DOORS[0].id });
    await until(() => a.got("result").length > 1);
    assert.strictEqual(a.got("result").pop().error, "far");
  });

  it("charges once per purchase, however fast they are sent, and saves", async () => {
    save("dev_rich", { coins: 300 });
    const a = await join("A", { devId: "rich" });
    for (let i = 0; i < 5; i++) a.send("buy", { kind: "equipment", id: "flashlight" });
    await sleep(120);
    assert.deepStrictEqual(a.got("result").map((r: any) => r.error ?? "ok"), ["ok", "owned", "owned", "owned", "owned"]);
    assert.strictEqual((await store.load("dev_rich"))!.profile.coins, 50);
    assert.strictEqual(room.state.players.get(a.sessionId).hand, "flashlight");
  });

  it("never sells more limited crates than there are", async () => {
    const { price, stock } = CRATES.limited;
    save("dev_one1", { coins: price * 3 });
    save("dev_two2", { coins: price * 3 });
    store.sold.set(limitedSeason().id, stock - 2);
    const a = await join("A", { devId: "one1" });
    const b = await join("B", { devId: "two2" });
    for (let i = 0; i < 3; i++) for (const c of [a, b]) c.send("crate", { id: "limited" });
    await sleep(200);
    const all = [...a.got("result"), ...b.got("result")];
    assert.strictEqual(all.filter((r: any) => r.ok).length, 2);
    assert.strictEqual(all.filter((r: any) => r.error === "soldOut").length, 4);
    assert.strictEqual(room.state.limitedLeft, 0);
  });

  it("refuses a write when the account changed elsewhere, then takes the newer save", async () => {
    save("dev_both", { coins: 300 });
    const a = await join("A", { devId: "both" });
    await store.save("dev_both", "x", { ...newProfile(), coins: 7 }, 1); // another pod spent it
    a.send("buy", { kind: "equipment", id: "flashlight" });
    await sleep(80);
    assert.strictEqual(a.got("result").pop().error, "retry");
    assert.strictEqual(a.got("profile").pop().coins, 7);
  });

  it("charges Coins for a monster game", async () => {
    save("dev_mons", { coins: 700 });
    const a = await join("A", { devId: "mons" });
    // There has to be a game to join.
    const b = await join("B");
    standAt(b, 0);
    await sleep(60);
    b.send("startNow");
    await sleep(120);
    openGame(b, b.got("startMatch")[0].game).send("ready");
    await sleep(60);
    a.send("monster");
    await sleep(120);
    assert.strictEqual(a.got("startMatch")[0].mode, "monster");
    assert.strictEqual(a.got("profile").pop().coins, 100);
  });

  it("holds twenty players", () => assert.strictEqual(room.maxClients, 20));
});
