import { randomUUID } from "crypto";
import { matchMaker } from "colyseus";

import * as C from "./constants.js";
import * as boxity from "./boxity.js";
import { closed, listed, type Guest } from "./games.js";
import type { Profile } from "./db.js";
import { GameCore, THINK } from "./shared/game/core.js";
import * as campaign from "./shared/game/campaign.js";
import * as rules from "./shared/rules.js";
import type { HubRoom } from "./rooms/HubRoom.js";

// What the others know about a player besides where they are. Sent when it changes.
export interface Shown {
  name: string;
  uid: string; // verified Boxity id without prefix, "" = guest
  wins: number;
  hearts: number;
  stage: number;
  hall: number;
  hand: string;
  wear: string;
  skin: string;
  outfitKey: string;
  equipped: string;
  emote: string;
  emoteAt: number;
  monster: boolean;
  party: string;
  away: boolean; // connection lost, place kept
}
interface Client {
  sessionId: string;
  send(type: string, message: unknown): void;
}
interface Seat extends Guest {
  client: Client;
  owed: (() => Promise<unknown>)[]; // rewards that could not be saved yet
  played: number; // s since 2x Coins was last counted down
  done: boolean;
}
type Result = { ok: boolean; error?: string; [k: string]: any };

/**
 * One game: up to ten players from the same kind of door. The rules are shared/game/core.js; this
 * gives them a clock, a wire, and the hub's saves.
 *
 * It is not a Colyseus room. Everything travels over the connection the player already has to their
 * hub (HubRoom, messages "g"), because Boxity's relay refuses some players a second one (seen on the
 * dev channel, 2026-12-30: "4404 room not found"). A player's id in here is their hub session id.
 */
export class Game {
  readonly id = randomUUID().slice(0, 8);
  readonly key: string;
  readonly core: any;
  // By session id, and what everybody has last been told of it.
  readonly players = new Map<string, Shown>();
  private told = new Map<string, string>();
  private knobs = "";
  private seats = new Map<string, Seat>();
  private waiting = new Map<string, Guest & { until: number }>(); // on their way through the door
  private timers: NodeJS.Timeout[] = [];
  private last = Date.now();
  private tellAt = 0;
  closing = false;
  cost = 0; // ms a step takes, smoothed

  constructor(o: { mode: string; difficulty: string; key: string }) {
    this.key = o.key;
    this.core = new GameCore({
      level: o.difficulty,
      lightsOut: o.mode === "lightsOut",
      send: (id: string, type: string, m: unknown) => this.seats.get(id)?.client.send(type, m),
      bank: {
        profile: (id: string) => this.profileOf(id),
        change: (id: string, action: string, fn: (q: Profile) => Result, keep?: boolean) => this.pay(id, action, fn, keep),
      },
      eventMult: () => boxity.knobs.coinsMultiplier,
      knobs: () => boxity.knobs,
    } as any);
    listed(this, true);
    this.timers.push(setInterval(() => this.tick(), THINK * 1000), setInterval(() => this.minute(), 20_000));
    for (const t of this.timers) t.unref();
  }

  get count(): number {
    return this.seats.size;
  }
  get free(): number {
    return this.closing ? 0 : C.GAME_MAX_CLIENTS - this.seats.size - this.waiting.size;
  }
  get canHaveMonster(): boolean {
    return this.free > 0 && !this.core.monster && this.core.players.size > 0 && ![...this.waiting.values()].some((g) => g.monster);
  }
  // Keeps a place until their browser has loaded the game and says "ready".
  expect(guest: Guest): void {
    this.waiting.set(guest.sid, { ...guest, until: Date.now() + C.READY_SECONDS * 1000 });
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const from = performance.now();
    this.core.step(dt, now / 1000);
    this.cost += (performance.now() - from - this.cost) * 0.02;
    for (const [id, p] of this.core.players) {
      const s = this.players.get(id);
      if (s) Object.assign(s, { hearts: p.run.hearts, stage: p.stage, hall: p.hall });
    }
    if (now > this.tellAt) {
      this.tellAt = now + 200;
      this.tell();
      for (const [sid, g] of this.waiting) if (now > g.until) this.waiting.delete(sid);
      if (!this.seats.size && !this.waiting.size) this.close();
    }
  }
  // Tells everybody what has changed about the others.
  private tell() {
    const set: Record<string, Shown> = {};
    const gone: string[] = [];
    for (const [id, p] of this.players) {
      const text = JSON.stringify(p);
      if (this.told.get(id) === text) continue;
      this.told.set(id, text);
      set[id] = p;
    }
    for (const id of this.told.keys()) if (!this.players.has(id)) (gone.push(id), this.told.delete(id));
    const knobs = JSON.stringify(boxity.knobs);
    if (Object.keys(set).length || gone.length || knobs !== this.knobs) this.broadcast("players", { set, gone, knobs: (this.knobs = knobs) });
  }
  private broadcast(type: string, m: unknown) {
    for (const [id, s] of this.seats) if (!this.players.get(id)?.away) s.client.send(type, m);
  }
  private close() {
    if (this.closing) return;
    this.closing = true;
    for (const t of this.timers) clearInterval(t);
    listed(this, false);
    closed(this);
  }

  // --- The player's save, through their hub session -------------------------------------------------
  private hubOf(s: Seat): HubRoom | undefined {
    return matchMaker.getLocalRoomById(s.hub) as unknown as HubRoom | undefined;
  }
  profileOf(id: string): Profile | null {
    const s = this.seats.get(id);
    return (s && this.hubOf(s)?.profileFor(s.sid)) || null;
  }
  // Runs one change on the profile. Rewards ("keep") that can't be saved now are tried again later.
  async pay(id: string, action: string, change: (p: Profile) => Result, keep = false): Promise<Result> {
    const s = this.seats.get(id);
    if (!s) return { ok: false, error: "gone" };
    const run = async (): Promise<Result> => {
      const hub = this.hubOf(s);
      const r: Result = hub ? await hub.actFor(s.sid, action, change) : { ok: false, error: "gone" };
      if (r.ok) this.show(id);
      return r;
    };
    let r = await run();
    if (r.error === "retry") r = await run(); // changed on another server meanwhile: once more
    if (!r.ok && keep && (r.error === "gone" || r.error === "saving")) {
      s.owed.push(run);
      return { ok: true, waiting: true, coins: 0, fresh: [], stars: [] };
    }
    return r;
  }
  // What the others see of a profile.
  private show(id: string) {
    const q = this.profileOf(id);
    const s = this.players.get(id);
    if (q && s) Object.assign(s, { wins: q.wins, hand: q.hand, wear: q.wear, skin: q.skin });
  }
  // The profile changed: what it does to the player, and what they see of it.
  refresh(id: string) {
    const p = this.core.players.get(id);
    const q = this.profileOf(id);
    if (!q) return;
    this.show(id);
    if (p) this.core.outfit(p);
  }

  // Something a player said, as the hub passes it on.
  receive(id: string, type: unknown, m: any): void {
    if (type === "ready") return this.join(id);
    const s = this.seats.get(id);
    if (!s || typeof type !== "string" || !/^[a-zA-Z]{1,12}$/.test(type)) return;
    if (Object.prototype.hasOwnProperty.call(this.messages, type)) void this.messages[type](s.client, m);
    else this.core.receive(id, type, m);
  }

  private messages: Record<string, (client: Client, m: any) => unknown> = {
    look: (client: Client, m: any) => {
      const p = this.players.get(client.sessionId);
      if (!p) return;
      if (typeof m?.outfitKey === "string" && m.outfitKey.length <= C.OUTFIT_KEY_MAX) p.outfitKey = m.outfitKey;
      if (typeof m?.equipped === "string" && m.equipped.length <= C.EQUIPPED_MAX) p.equipped = m.equipped;
    },
    emote: (client: Client, m: any) => {
      const p = this.players.get(client.sessionId);
      if (!p) return;
      p.emote = typeof m?.id === "string" && /^[\w-]{1,40}$/.test(m.id) ? m.id : "";
      p.emoteAt = Date.now();
    },
    ping: (client: Client, m: any) => client.send("pong", { a: m?.a, now: Date.now(), ...(C.PROD ? {} : { cost: this.cost }) }),
    // A rewarded video was watched; Boxity's token proves it. what: 'revive', 'double', 'reroll' or an item.
    video: async (client: Client, m: any) => {
      const s = this.seats.get(client.sessionId);
      const p = this.core.players.get(client.sessionId);
      const what = String(m?.what ?? "");
      if (!s || !p) return;
      const placement = { revive: "revive", double: "double-coins", reroll: "chest-reroll" }[what] ?? `item-${what}`;
      const no = () => client.send("video", { what, ok: false });
      if (what === "revive" && (p.videoRevives ?? 0) >= boxity.videoRevives()) return no();
      if (placement.startsWith("item-") && !boxity.videosFor(what)) return no();
      if (!(await boxity.verifyAd(m?.token, placement, s.uid))) return no();
      if (what === "revive") {
        // Too late for this time? Then it is kept for the next.
        if (p.dead) this.core.revive(p, "video");
        else p.savedRevive = true;
      } else if (what === "double") this.core.double(p);
      else if (what === "reroll") this.core.reroll(p);
      else await this.core.deal(p, "videoItem", (q: Profile) => rules.addVideo(q, what, boxity.videosFor(what)), true);
      client.send("video", { what, ok: true, saved: !!p.savedRevive });
    },
    savedRevive: (client: Client) => {
      const p = this.core.players.get(client.sessionId);
      if (!p?.savedRevive || !p.dead) return;
      p.savedRevive = false;
      this.core.revive(p, "video");
    },
    // Development only: puts the player somewhere, or lets the worm have them.
    test: async (client: Client, m: any) => {
      const p = this.core.players.get(client.sessionId);
      if (C.PROD || !p) return;
      if (m?.at) {
        Object.assign(p, { x: m.at[0], y: m.at[1], z: m.at[2], wrong: 0 });
        client.send("fix", m.at);
      }
      if (m?.die) this.core.grab(this.core.hallOf(p), client.sessionId);
      if (m?.clock) p.clock = m.clock;
      if (m?.stage) {
        await this.core.deal(p, "test", (q: Profile) => ((q.game.highest = q.game.cleared = m.stage), { ok: true }));
        this.core.enter(p, m.stage, m.hall ?? 0);
      }
    },
    // Leaving for the hub.
    quit: async (client: Client) => {
      await this.finish(client.sessionId);
      client.send("bye", {});
      this.remove(client.sessionId);
    },
  };

  private join(id: string) {
    const g = this.waiting.get(id);
    const hub = g && (matchMaker.getLocalRoomById(g.hub) as unknown as HubRoom | undefined);
    if (!g || !hub) return;
    this.waiting.delete(id);
    const client: Client = { sessionId: id, send: (type, m) => hub.tellGame(id, type, m) };
    const { until, ...guest } = g;
    this.seats.set(id, { ...guest, client, owed: [], played: 0, done: false });
    this.players.set(id, {
      name: g.name, uid: g.uid.startsWith("legion_") ? g.uid.slice(7) : "", wins: g.wins, hearts: 3, stage: 1, hall: 0,
      hand: "", wear: "", skin: "", outfitKey: "", equipped: "", emote: "", emoteAt: 0, monster: !!g.monster, party: g.party ?? "", away: false, ...g.look,
    });
    this.welcome(id);
    if (g.monster) this.core.joinMonster(id, { name: g.name });
    else this.core.join(id, { name: g.name });
  }
  private welcome(id: string, back = false) {
    const { client } = this.seats.get(id)!;
    client.send("welcome", { id, now: Date.now(), level: this.core.level, lightsOut: this.core.lightsOut, variant: this.core.variant, week: this.core.week, monster: !!this.players.get(id)?.monster, back });
    client.send("players", { set: Object.fromEntries(this.players), gone: [], knobs: JSON.stringify(boxity.knobs) });
  }

  // --- The hub says what happens to the player's connection ---
  dropped(id: string): void {
    const p = this.core.players.get(id);
    if (p) p.away = true;
    const shown = this.players.get(id);
    if (shown) shown.away = true;
  }
  returned(id: string): void {
    const s = this.seats.get(id);
    const shown = this.players.get(id);
    if (!s || !shown) return;
    shown.away = false;
    const p = this.core.players.get(id);
    if (p) p.away = false;
    this.welcome(id, true);
    if (p) this.core.again(p);
    else if (shown.monster) (this.core.leave(id), this.core.joinMonster(id, { name: s.name }));
  }
  // Gone for good, or back in the hub: everything earned is paid first.
  async leave(id: string): Promise<void> {
    this.waiting.delete(id);
    if (!this.seats.has(id)) return;
    await this.finish(id);
    this.remove(id);
  }
  private remove(id: string) {
    this.core.leave(id);
    this.players.delete(id);
    this.seats.delete(id);
  }

  private async finish(id: string) {
    const s = this.seats.get(id);
    if (!s || s.done) return;
    s.done = true;
    this.countPlay(id, s);
    if (this.profileOf(id)) await this.pay(id, "seen", (q): Result => ((q.game.seen = Date.now()), { ok: true })); // the pump starts
    for (const f of s.owed.splice(0)) await f();
    await this.hubOf(s)?.finishMatchFor(s.sid, { result: "done", coinsEarned: 0, time: 0 });
  }
  private countPlay(id: string, s: Seat) {
    const now = Date.now();
    const seconds = s.played ? (now - s.played) / 1000 : 0;
    s.played = now;
    if (seconds > 1 && this.profileOf(id)?.game.double) void this.pay(id, "time", (q): Result => campaign.playFor(q, seconds));
  }
  private minutes = 0;
  private minute() {
    for (const [id, s] of this.seats) this.countPlay(id, s);
    // Rewards that could not be saved: once more.
    for (const s of this.seats.values()) for (const f of s.owed.splice(0)) void f();
    // Now and then, so that playing never counts as having been away, however the visit ends.
    if (++this.minutes % 15) return;
    for (const id of this.seats.keys()) if (this.profileOf(id)) void this.pay(id, "seen", (q): Result => ((q.game.seen = Date.now()), { ok: true }));
  }
}
