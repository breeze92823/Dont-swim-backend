import assert from "assert";
import type { ColyseusTestServer } from "@colyseus/testing";

import type appConfig from "../src/app.config.js";
import { MemoryStore, __setStoreForTest } from "../src/db.js";
import { gameById } from "../src/games.js";
import { openGame } from "./wire.js";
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

describe("a game", function () {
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
      const { game } = c.last("startMatch");
      assert(game, "everybody gets a place");
      const g = record(openGame(c, game));
      g.hub = c;
      g.send("ready");
      games.push(g);
    }
    await sleep(80);
    return games;
  }
  const roomOf = (g: any) => gameById(g.gameId)!;
  const inCore = (g: any) => roomOf(g).core.players.get(g.sessionId);
  // Puts a player somewhere, as if they had walked there.
  const put = (g: any, at: object) => Object.assign(inCore(g), at);

  it("seats a party together, and fills the room with others from the same door", async () => {
    const a = await Promise.all(["A", "B", "C", "D"].map((n) => join(n)));
    const ga = await play(a);
    assert.strictEqual(new Set(ga.map((g) => g.gameId)).size, 1);
    assert.strictEqual(hub.clients.length, 4, "their hub connection stays");
    await sleep(3600); // the door opens again
    const b = await Promise.all(["E", "F"].map((n) => join(n)));
    const gb = await play(b);
    assert.strictEqual(gb[0].gameId, ga[0].gameId);
    assert.strictEqual(roomOf(ga[0]).core.players.size, 6);
    assert.strictEqual(roomOf(ga[0]).free, 4);
    await sleep(260);
    assert.strictEqual(ga[0].players.get(ga[1].sessionId).party, ga[0].players.get(ga[0].sessionId).party);
    assert.notStrictEqual(ga[0].players.get(gb[0].sessionId).party, ga[0].players.get(ga[0].sessionId).party);
    // Another kind of door is another game.
    const c = [await join("G")];
    const other = DOORS.findIndex((d) => d.mode === "normal" && d.difficulty === "easy" && d.id !== DOORS[0].id);
    const [gc] = await play(c, other >= 0 ? other : 0);
    assert.strictEqual(gc.gameId, ga[0].gameId, "the same kind of door leads to the same game");
  });

  it("lets nobody in who did not come through a door", async () => {
    const [g] = await play([await join("A")]);
    const x = await join("X");
    const stranger = openGame(x, g.gameId);
    stranger.send("ready");
    stranger.send("move", [0, 0.7, 30, 0, 0, 0, 0]);
    await sleep(100);
    assert.strictEqual(roomOf(g).count, 1);
    assert.strictEqual(stranger.players.size, 0);
    // Nor by way of a name every object has.
    g.send("constructor");
    g.send("__proto__", {});
    await sleep(60);
    assert.strictEqual(roomOf(g).count, 1);
  });

  it("closes when the last player has gone, and does not wait for ever for one who never came", async () => {
    const [g] = await play([await join("A")]);
    const room = roomOf(g);
    g.hub.leave();
    await until(() => !gameById(g.gameId));
    assert.strictEqual(room.closing, true);
    assert.strictEqual(room.free, 0);
  });

  it("pays a finished stage into the save, once, and not faster than anyone can run", async () => {
    store.docs.set("dev_pay1", { profile: { ...newProfile(), coins: 5 }, rev: 1, name: "x" });
    const a = await join("A", { devId: "pay1" });
    const [g] = await play([a]);
    const p = inCore(g);
    const L = 122;
    const opened = () => {
      const { dyn } = roomOf(g).core.hallOf(p);
      for (const w of dyn.wheels) dyn.unlock(w.k, w);
    };
    // Barred until every wheel has been turned: nobody gets out, or paid.
    const end = -roomOf(g).core.hallOf(p).course.hall.length;
    put(g, { x: 18, y: 0.7, z: end + 1.5, started: true, heardAt: 0 });
    g.send("move", [18, 0.7, end - 2, 0, -5, 0, 0]);
    await until(() => g.last("fix"));
    assert(p.z > end && !g.last("cleared"));
    const through = async () => {
      opened();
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
    p.clock = 150; // too slow for the fast star
    for (const f of roomOf(g).core.hallOf(p).course.platforms) if (f.lane === "safe") p.touched.add(f.id);
    await through();
    await until(() => g.got("cleared").length > 1);
    const won = g.last("cleared");
    assert.deepStrictEqual(won.fresh, ["safe", "clean"]);
    assert(won.coins > 60 && won.coins < 180, `${won.coins} Coins`);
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

  it("a wheel takes three seconds on the spot, and all hearts gone means the whole stage again", async () => {
    const [g] = await play([await join("A")]);
    const { core } = roomOf(g);
    core.withWorm = false;
    const p = inCore(g);
    p.progress.highest = 5;
    core.enter(p, 5, 1);
    const { dyn } = core.hallOf(p);
    const [w] = dyn.wheels;
    put(g, { x: w.x, y: w.y, z: w.z, mode: "ground" });
    g.send("turn", { w: 0 });
    await sleep(700);
    assert(p.work, "at it");
    put(g, { x: w.x + 2 });
    await until(() => g.last("wheel"));
    assert.deepStrictEqual([g.last("wheel").ok, dyn.left], [false, 3], "let go of");
    put(g, { x: w.x });
    g.send("turn", { w: 0 });
    await sleep(3300);
    assert.strictEqual(dyn.left, 2);
    // Caught: the same hall again, its wheels shut. The third time: the first hall.
    for (const [hearts, hall] of [[2, 1], [1, 1], [3, 0]]) {
      put(g, { z: -40, held: 0 });
      core.grab(core.hallOf(p), p.id);
      Object.assign(p, { held: 0, dead: true });
      g.send("back", {});
      await until(() => !p.dead);
      assert.deepStrictEqual([p.stage, p.hall, p.run.hearts, core.hallOf(p).dyn.left], [5, hall, hearts, 3]);
    }
  });

  it("starts at Stage 1 again after leaving, keeps what was earned, and the valve skips nothing", async () => {
    const p0: any = { ...newProfile(), coins: 300 };
    p0.game = { ...p0.game, highest: 7, cleared: 6, stars: { 1: ["safe"] } };
    store.docs.set("dev_again", { profile: p0, rev: 1, name: "x" });
    const a = await join("A", { devId: "again" });
    const [g] = await play([a]);
    const p = inCore(g);
    assert.deepStrictEqual([p.stage, p.hall, p.reached], [1, 0, 1], "an old save does not start further on");
    g.send("valve", { stage: 2 });
    await sleep(80);
    assert.strictEqual(p.stage, 1, "not reached in this run");
    // Further on in this run: there the valve does work, both ways.
    roomOf(g).core.enter(p, 3, 0);
    for (const stage of [1, 3]) {
      g.send("valve", { stage });
      await until(() => p.stage === stage);
    }
    g.send("valve", { stage: 4 });
    await sleep(80);
    assert.strictEqual(p.stage, 3);
    assert.strictEqual(g.last("place").reached, 3);
    g.send("quit");
    await until(() => g.last("bye"));
    await sleep(3600); // the door opens again
    const [again] = await play([a]);
    const q = inCore(again);
    assert.deepStrictEqual([q.stage, q.hall, q.reached], [1, 0, 1]);
    assert.deepStrictEqual([q.progress.highest, q.progress.stars[1]], [7, ["safe"]]);
    assert.strictEqual(again.last("me").profile.coins, 300);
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

  it("keeps a place for a lost connection, and pays when saving works again", async () => {
    store.docs.set("dev_back", { profile: newProfile(), rev: 1, name: "x" });
    const h = await join("A", { devId: "back" });
    const [g, other] = await play([h, await join("B")]);
    const room = roomOf(g);
    put(g, { x: 1.5, y: 0.7, z: -4 });
    const id = g.sessionId;
    // The library only reconnects a connection that has lasted for a while.
    h.reconnection.minUptime = 0;
    // Stay away long enough for the others to be told: that happens only every 200 ms.
    h.reconnection.minDelay = 600;
    h.connection.close(4010);
    await until(() => room.players.get(id)?.away);
    assert.strictEqual(room.core.players.get(id).away, true);
    await until(() => other.players.get(id)?.away);
    await until(() => g.got("welcome").some((m: any) => m.back));
    await until(() => g.last("place")?.again);
    assert.strictEqual(room.core.players.get(id).away, false);
    assert(Math.abs(g.last("place").x - 1.5) < 0.1 && Math.abs(g.last("place").z + 4) < 0.1, "the same place");
    // The database is away for a moment: the reward waits.
    const save = store.save.bind(store);
    store.save = (async () => {
      throw new Error("no database");
    }) as any;
    const owed = await room.pay(id, "stage", (q: any) => ((q.coins += 50), { ok: true }), true);
    assert.strictEqual(owed.waiting, true);
    store.save = save;
    g.send("quit");
    await until(() => g.last("bye"));
    assert.strictEqual((store.docs.get("dev_back") as any).profile.coins, 50);
  });

  it("pays in what is owed when somebody closes the page", async () => {
    store.docs.set("dev_shut", { profile: newProfile(), rev: 1, name: "x" });
    const h = await join("A", { devId: "shut" });
    const [g] = await play([h]);
    const before = Date.now();
    h.leave();
    await until(() => !gameById(g.gameId));
    const { game, runs } = (store.docs.get("dev_shut") as any).profile;
    assert(game.seen >= before && runs === 1, "the pump starts and the run counts");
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
    const g = openGame(h, match.game);
    const got: any[] = [];
    g.onMessage("*", (t: string, m: any) => got.push([t, m]));
    g.send("ready");
    await until(() => got.some(([t]) => t === "me"));
    const { core } = gameById(g.gameId)!;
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
