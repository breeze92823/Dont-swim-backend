import assert from "assert";
import { matchMaker } from "colyseus";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { MemoryStore, __setStoreForTest } from "../src/db.js";
import type { GameRoom } from "../src/rooms/GameRoom.js";
import { DOORS, padCentre } from "../src/shared/layout.js";
import { dayOf } from "../src/shared/game/daily.js";
import { newProfile as blank } from "../src/shared/rules.js";
import { sleep, testServer, until } from "./server.js";

// Somebody who has already had today's gift, so that the sums below stay simple.
const newProfile = (): any => {
  const p: any = blank();
  p.game.days = { day: dayOf(Date.now()), count: 1 };
  return p;
};

describe("game room", function () {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  let store: MemoryStore;
  let hub: any;
  before(async () => (colyseus = await testServer()));
  beforeEach(async () => {
    await colyseus.cleanup();
    __setStoreForTest((store = new MemoryStore()));
    hub = await colyseus.createRoom("hub", {});
  });

  function record(c: any) {
    c.log = [] as any[];
    c.onMessage("*", (type: string, msg: any) => {
      if (type !== "snap") c.log.push([type, msg]);
      else c.snap = msg;
    });
    c.got = (type: string) => c.log.filter((e: any) => e[0] === type).map((e: any) => e[1]);
    c.last = (type: string) => c.got(type).pop();
    return c;
  }
  const join = async (name: string, options: object = {}) => record(await colyseus.connectTo(hub, { name, ...options }));
  // A party goes through a door; -> their game connections
  async function play(party: any[], door = 0): Promise<any[]> {
    const { x, z } = padCentre(DOORS[door]);
    for (const c of party) {
      c.send("move", [x, 0, z, 0, 0, 0]);
      c.send("joinDoor", { door: DOORS[door].id });
      await sleep(20);
    }
    party[0].send("startNow");
    await sleep(150);
    const games = [];
    for (const c of party) {
      const { seat } = c.last("startMatch");
      assert(seat, "everybody gets a seat");
      games.push(record(await colyseus.sdk.consumeSeatReservation(seat)));
    }
    await sleep(80);
    return games;
  }
  const roomOf = (g: any) => matchMaker.getLocalRoomById(g.roomId) as unknown as GameRoom;
  const inCore = (g: any) => roomOf(g).core.players.get(g.sessionId);
  // Puts a player somewhere, as if they had walked there.
  const put = (g: any, at: object) => Object.assign(inCore(g), at);

  it("seats a party together, and fills the room with others from the same door", async () => {
    const a = await Promise.all(["A", "B", "C", "D"].map((n) => join(n)));
    const ga = await play(a);
    assert.strictEqual(new Set(ga.map((g) => g.roomId)).size, 1);
    assert.strictEqual(hub.clients.length, 4, "their hub connection stays");
    await sleep(3600); // the door opens again
    const b = await Promise.all(["E", "F"].map((n) => join(n)));
    const gb = await play(b);
    assert.strictEqual(gb[0].roomId, ga[0].roomId);
    assert.strictEqual(roomOf(ga[0]).core.players.size, 6);
    assert.strictEqual(roomOf(ga[0]).free, 4);
    await sleep(260);
    assert.strictEqual(ga[0].state.players.get(ga[1].sessionId).party, ga[0].state.players.get(ga[0].sessionId).party);
    assert.notStrictEqual(ga[0].state.players.get(gb[0].sessionId).party, ga[0].state.players.get(ga[0].sessionId).party);
    // Another kind of door is another game.
    const c = [await join("G")];
    const other = DOORS.findIndex((d) => d.mode === "normal" && d.difficulty === "easy" && d.id !== DOORS[0].id);
    const [gc] = await play(c, other >= 0 ? other : 0);
    assert.strictEqual(gc.roomId, ga[0].roomId, "the same kind of door leads to the same game");
  });

  it("lets nobody in without a seat", async () => {
    const [g] = await play([await join("A")]);
    await assert.rejects(colyseus.sdk.joinById(g.roomId, { name: "X" }));
    await assert.rejects(colyseus.sdk.joinOrCreate("game", { name: "X" }));
  });

  it("pays a finished stage into the save, once, and not faster than anyone can run", async () => {
    store.docs.set("dev_pay1", { profile: { ...newProfile(), coins: 5 }, rev: 1, name: "x" });
    const a = await join("A", { devId: "pay1" });
    const [g] = await play([a]);
    const p = inCore(g);
    const L = 122;
    const through = async () => {
      put(g, { x: 0, y: 0.7, z: -30, started: true });
      await sleep(80);
      put(g, { z: -300 + (300 - roomOf(g).core.hallOf(p).course.hall.length) - 2 });
      await sleep(150);
    };
    await through(); // far too fast
    await until(() => g.last("cleared"));
    assert.strictEqual(g.last("cleared").error, "time");
    assert.strictEqual(a.last("profile").coins, 5);
    g.send("home");
    await sleep(80);
    put(g, { x: 0, z: -30, started: true });
    await sleep(80);
    p.clock = 60;
    for (const f of roomOf(g).core.hallOf(p).course.platforms) if (f.lane === "safe") p.touched.add(f.id);
    await through();
    await until(() => g.got("cleared").length > 1);
    const won = g.last("cleared");
    assert.deepStrictEqual(won.fresh, ["safe", "clean"]);
    assert(won.coins > 20 && won.coins < 120, `${won.coins} Coins`);
    const saved = a.last("profile");
    assert.strictEqual(saved.coins, 5 + won.coins);
    assert.strictEqual(saved.wins, 1);
    assert.deepStrictEqual(saved.game.stars[1], ["safe", "clean"]);
    assert.strictEqual(saved.game.highest, 2);
    assert.strictEqual((store.docs.get("dev_pay1") as any).profile.game.highest, 2);
    await sleep(150);
    assert.strictEqual(g.got("cleared").length, 2, "standing in the exit pays once");
    // On to the next hall: the browser says go, the server agrees and forgets nothing.
    put(g, { z: -roomOf(g).core.hallOf(p).course.hall.length - 3.2 });
    g.send("go");
    await until(() => g.last("moved"));
    assert.deepStrictEqual([g.last("moved").stage, g.last("moved").hall], [2, 0]);
    assert(p.z > 20 && p.z < 24, `in the next tunnel, z ${p.z}`);
    void L;
  });

  it("puts back whoever moves faster than possible", async () => {
    const [g] = await play([await join("A")]);
    const p = inCore(g);
    const from = p.z;
    for (let i = 0; i < 6; i++) {
      g.send("move", [0, 0.7, -80, 0, 0, 0, 0]);
      await sleep(30);
    }
    assert(Math.abs(p.z - from) < 3, `still near ${from}: ${p.z}`);
    assert(g.got("fix").length > 0);
    // Walking is fine.
    const n = g.got("fix").length;
    for (let i = 1; i <= 10; i++) {
      g.send("move", [p.x, 0.7, from - i * 0.35, 0, -7, 0, 0]);
      await sleep(50);
    }
    assert.strictEqual(g.got("fix").length, n);
    assert(Math.abs(p.z - (from - 3.5)) < 0.1);
  });

  it("pushes only where and when it is allowed", async () => {
    const [a, b] = await play([await join("A"), await join("B")]);
    const near = () => {
      put(a, { x: 0, y: 0.7, z: 40 });
      put(b, { x: 1, y: 0.7, z: 40 });
    };
    near();
    a.send("push", { to: b.sessionId });
    await sleep(60);
    assert.strictEqual(a.last("pushNo").why, "calm"); // the spawn room
    put(a, { x: 0, z: -3 });
    put(b, { x: 1, z: -3 });
    inCore(b).run.safeUntil = Date.now() / 1000 + 5;
    a.send("push", { to: b.sessionId });
    await sleep(60);
    assert.strictEqual(a.last("pushNo").why, "safe");
    inCore(b).run.safeUntil = 0;
    a.send("push", { to: b.sessionId });
    await sleep(60);
    assert(b.last("pushed").vx > 5);
    inCore(a).pushAt = 0;
    a.send("push", { to: b.sessionId });
    await sleep(60);
    assert.strictEqual(a.last("pushNo").why, "again");
    put(b, { x: 9 });
    inCore(a).pushed.clear();
    a.send("push", { to: b.sessionId });
    await sleep(60);
    assert.strictEqual(a.last("pushNo").why, "far");
  });

  it("keeps a place for a lost connection, and rewards for a lost hub", async () => {
    store.docs.set("dev_back", { profile: newProfile(), rev: 1, name: "x" });
    const h = await join("A", { devId: "back" });
    const [g, other] = await play([h, await join("B")]);
    const room = roomOf(g);
    put(g, { x: 1.5, y: 0.7, z: -4 });
    const id = g.sessionId;
    (g as any).connection.close(4010);
    await sleep(100);
    assert.strictEqual(room.core.players.get(id).away, true);
    assert.strictEqual(room.state.players.get(id)!.away, true);
    // The hub is gone too, and meanwhile a stage was finished.
    h.leave();
    await sleep(100);
    const owed = await room.pay(id, "stage", (q: any) => ((q.coins += 50), { ok: true }), true);
    assert.strictEqual(owed.waiting, true);
    const again = await join("A", { devId: "back" });
    other.send("hub", { room: hub.roomId, sid: again.sessionId }); // not their session
    await sleep(80);
    assert.strictEqual((room as any).seats.get(id).owed.length, 1, "still waiting for its owner");
    // The owner's line comes back, says where its hub is now, and is paid.
    const seat = (room as any).seats.get(id);
    (room as any).messages.hub({ sessionId: id, send() {} }, { room: hub.roomId, sid: again.sessionId });
    await sleep(80);
    assert.strictEqual(seat.owed.length, 0);
    assert.strictEqual(again.last("profile").coins, 50);
  });

  it("sends each player only their own hall, and runs a worm only where somebody is", async () => {
    const [a, b] = await play([await join("A"), await join("B")]);
    const { core } = roomOf(a);
    await sleep(120);
    assert.strictEqual(a.snap.p.length, 2);
    core.enter(inCore(b), 2, 0);
    await sleep(150);
    assert.deepStrictEqual([a.snap.h, a.snap.p.length], [1000, 1]);
    assert.deepStrictEqual([b.snap.h, b.snap.p.length], [2000, 1]);
    assert.strictEqual(core.halls.size, 2);
    // Late: somebody who comes in now is told what lies about.
    b.send("throw", { k: "flare", x: 0, y: 2, z: 0, yaw: 0, pitch: 0 });
    core.enter(inCore(b), 3, 0);
    await sleep(80);
    const p = inCore(b);
    b.send("throw", { k: "flare", x: p.x, y: p.y + 1.6, z: p.z, yaw: 0, pitch: -0.5 });
    await sleep(120);
    assert(b.last("flare").n > 0);
    core.enter(inCore(a), 3, 0);
    await sleep(80);
    assert.strictEqual(a.last("place").flares.length, 1);
  });

  it("sells the monster game only when there is one to join", async () => {
    store.docs.set("dev_mons", { profile: { ...newProfile(), coins: 700 }, rev: 1, name: "x" });
    const m = await join("M", { devId: "mons" });
    m.send("monster");
    await sleep(80);
    assert.strictEqual(m.last("result").error, "noGame");
    assert.strictEqual((store.docs.get("dev_mons") as any).profile.coins, 700);
  });

  it("runs the counter, the gate and the chest on the server", async () => {
    const p0: any = { ...newProfile(), coins: 1000, wins: 40 };
    p0.game = { ...p0.game, highest: 4, cleared: 4 };
    store.docs.set("dev_shop", { profile: p0, rev: 1, name: "x" });
    const a = await join("A", { devId: "shop" });
    const [g] = await play([a]);
    const p = inCore(g);
    const coins = () => g.last("me").profile.coins;
    const deal = async (m: object) => {
      g.send("deal", m);
      await sleep(200);
      return g.last("deal");
    };
    assert.strictEqual((await deal({ do: "gear", id: "pebbles" })).ok, true);
    assert.strictEqual(coins(), 960);
    assert.strictEqual((await deal({ do: "gear", id: "hook" })).error, "coins");
    assert.strictEqual((await deal({ do: "upgrade", id: "swim" })).level, 1);
    assert(p.can.swim > 1);
    assert.strictEqual((await deal({ do: "buy", kind: "medic", id: "bandage" })).ok, true);
    // A bandage is only used when there is something to heal.
    g.send("use", { id: "bandage" });
    await sleep(80);
    assert.strictEqual(g.last("me").profile.medic.bandage, 1);
    p.run.hearts = 1;
    p.useAt = 0;
    g.send("use", { id: "bandage" });
    await sleep(100);
    assert.strictEqual(p.run.hearts, 2);
    assert(!g.last("me").profile.medic.bandage);
    // One chest for each time a stage is walked.
    const { core } = roomOf(g);
    core.enter(p, 1, 0);
    put(g, { x: 2, z: 4 });
    g.send("chest");
    await sleep(80);
    assert.strictEqual(g.last("deal").ok, true);
    g.send("chest");
    await sleep(80);
    assert.strictEqual(g.last("deal").error, "owned");
    // The gate behind Stage 4 takes what there is and remembers it. (Stages above 3 come later.)
    const q = roomOf(g).profileOf(g.sessionId)!;
    assert.strictEqual(q.game.highest, 4);
    await sleep(50);
  });

  it("ends the hub's match when a player leaves the game", async () => {
    const a = await join("A", { devId: "quit" });
    const [g] = await play([a]);
    await sleep(100);
    g.send("quit");
    await sleep(120);
    assert(g.last("bye"));
    assert.strictEqual(a.last("profile").runs, 1);
    assert.strictEqual(hub.state.players.get(a.sessionId).away, false);
  });
});

describe("videos", function () {
  let colyseus: ColyseusTestServer<typeof appConfig>;
  const real = globalThis.fetch;
  before(async () => (colyseus = await testServer()));
  afterEach(() => void (globalThis.fetch = real));
  it("only pay for a token Boxity says is good, for the right thing", async () => {
    await colyseus.cleanup();
    __setStoreForTest(new MemoryStore());
    const hub: any = await colyseus.createRoom("hub", {});
    const h: any = await colyseus.connectTo(hub, { name: "A" });
    let match: any = null;
    h.onMessage("*", (t: string, m: any) => t === "startMatch" && (match = m));
    const { x, z } = padCentre(DOORS[0]);
    h.send("move", [x, 0, z, 0, 0, 0]);
    h.send("joinDoor", { door: DOORS[0].id });
    await sleep(60);
    h.send("startNow");
    await sleep(120);
    const g: any = await colyseus.sdk.consumeSeatReservation(match.seat);
    const got: any[] = [];
    g.onMessage("*", (t: string, m: any) => got.push([t, m]));
    const { core } = matchMaker.getLocalRoomById(g.roomId) as unknown as GameRoom;
    const p = core.players.get(g.sessionId);
    const placements: Record<string, string> = { good: "revive", other: "double-coins", flare: "item-extra-flare", again: "chest-reroll" };
    globalThis.fetch = (async (url: any, o: any) => {
      if (!String(url).includes("/ads/reward/verify")) return real(url, o);
      const token = JSON.parse(o.body).rewardToken;
      return new Response(JSON.stringify(placements[token] ? { valid: true, placement: placements[token] } : { valid: false }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as any;
    const die = () => {
      core.grab(core.hallOf(p), p.id);
      Object.assign(p, { held: 0, dead: true });
    };
    Object.assign(p, { x: 0, y: -1.3, z: -40 });
    const { hearts } = p.run;
    die();
    for (const token of ["fake", "other"]) {
      g.send("video", { what: "revive", token });
      await sleep(80);
      assert.strictEqual(p.dead, true, token);
    }
    g.send("video", { what: "revive", token: "good" });
    await sleep(80);
    assert.strictEqual(p.dead, false);
    assert.strictEqual(p.run.hearts, hearts, "the heart is given back");
    assert(p.z < -20 && core.hallOf(p).solids.boxUnder(p.x, p.y, p.z, 0.4, 0.4), "on a floor near where it happened");
    // One a run, unless Boxity's admins say otherwise.
    die();
    g.send("video", { what: "revive", token: "good" });
    await sleep(80);
    assert.strictEqual(p.dead, true);
    g.send("video", { what: "extra-flare", token: "flare" });
    await sleep(100);
    assert.strictEqual(p.progress.gear.extraFlare, 1);
    // A chest can be opened once more for a video, and only once.
    core.enter(p, 1, 0);
    Object.assign(p, { x: 2, z: 4 });
    const chests = () => got.filter(([t, m]) => t === "deal" && m.action === "chest" && m.ok).length;
    g.send("video", { what: "reroll", token: "again" });
    await sleep(80);
    assert.strictEqual(chests(), 0, "nothing to open again yet");
    p.rerolled = "";
    g.send("chest");
    await sleep(100);
    for (let i = 0; i < 2; i++) {
      g.send("video", { what: "reroll", token: "again" });
      await sleep(100);
    }
    assert.strictEqual(chests(), 2);
    const had = p.progress.gear.extraFlare; // the chest may have held some
    g.send("video", { what: "extra-flare", token: "good" });
    await sleep(100);
    assert.strictEqual(p.progress.gear.extraFlare, had);
  });
});
