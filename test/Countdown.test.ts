import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { MemoryStore, __setStoreForTest } from "../src/db.js";
import { DOORS, padCentre } from "../src/shared/layout.js";
import { CRATES } from "../src/shared/economy.js";
import { limitedSeason, newProfile } from "../src/shared/rules.js";
import { sleep, testServer, until } from "./server.js";

describe("countdown", function () {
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

  it("starts by itself when the countdown ends", async function () {
    this.timeout(150_000);
    const a = await join("Solo");
    standAt(a, 0);
    // It counts down by ones from 20. (A busy machine counts late, never early.)
    await until(() => room.state.doors[0].seconds === 18);
    assert.strictEqual(a.got("startMatch").length, 0);
    const from = Date.now();
    await until(() => a.got("startMatch").length, 90_000);
    assert(Date.now() - from > 16_000, "not before its time");
    await until(() => room.state.doors[0].status === "idle" && room.state.players.get(a.sessionId).away, 20_000);
    assert.strictEqual(a.got("startMatch").length, 1);
    a.send("returnToHub", { result: "win", coinsEarned: 80, time: 45, wins: 1 });
    await until(() => !room.state.players.get(a.sessionId).away);
    await until(() => a.got("profile").at(-1)?.wins === 1);
    const p = a.got("profile").pop();
    assert.deepStrictEqual([p.wins, p.runs, p.coins], [1, 1, 80]);
    a.send("returnToHub", { result: "win", coinsEarned: 80, time: 45, wins: 1 }); // no match: no pay
    await sleep(80);
    assert.strictEqual(a.got("profile").pop().coins, 80);
  });
});
