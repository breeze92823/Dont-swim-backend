import { randomUUID } from "crypto";
import { CloseCode, matchMaker, Room, type Client } from "colyseus";

import * as C from "../constants.js";
import * as boxity from "../boxity.js";
import { listed, type Guest } from "../games.js";
import type { Profile } from "../db.js";
import { GameCore, THINK } from "../shared/game/core.js";
import * as campaign from "../shared/game/campaign.js";
import * as rules from "../shared/rules.js";
import type { HubRoom } from "./HubRoom.js";
import { GamePlayer, GameState } from "./schema/GameState.js";

interface Seat extends Guest {
  client: Client;
  owed: (() => Promise<unknown>)[]; // rewards that wait for the hub session to come back
  played: number; // s since 2x Coins was last counted down
  done: boolean;
}
type Result = { ok: boolean; error?: string; [k: string]: any };

/**
 * One game: up to ten players from the same kind of door. The rules are shared/game/core.js; this
 * room gives them a clock, a wire, and the hub's saves. Players keep their hub session while they
 * play, and only that session ever writes their profile.
 */
export class GameRoom extends Room<{ state: GameState }> {
  state = new GameState();
  maxClients = C.GAME_MAX_CLIENTS;
  maxMessagesPerSecond = 80;
  patchRate = 200;
  key = "";
  pass = randomUUID();
  expected = 0;
  closing = false;

  core!: any;
  private seats = new Map<string, Seat>();
  private last = Date.now();
  cost = 0; // ms a step takes, smoothed

  get listing(): any {
    return (this as any)._listing ?? (this as any).listing;
  }
  get free(): number {
    return this.maxClients - this.clients.length - this.expected - Object.keys((this as any)._reservedSeats ?? {}).length;
  }
  get canHaveMonster(): boolean {
    return this.free > 0 && !this.core.monster && this.core.players.size > 0 && !this.closing;
  }

  async onCreate(o: any) {
    this.key = String(o?.key ?? "");
    const lightsOut = o?.mode === "lightsOut";
    this.core = new GameCore({
      level: o?.difficulty ?? "easy",
      lightsOut,
      send: (id: string, type: string, m: unknown) => this.seats.get(id)?.client.send(type, m),
      bank: {
        profile: (id: string) => this.profileOf(id),
        change: (id: string, action: string, fn: (q: Profile) => Result, keep?: boolean) => this.pay(id, action, fn, keep),
      },
      eventMult: () => boxity.knobs.coinsMultiplier,
      knobs: () => boxity.knobs,
    } as any);
    this.state.level = this.core.level;
    this.state.lightsOut = lightsOut;
    this.state.variant = this.core.variant;
    await this.setPrivate(true); // found through a hub, never through a list
    listed(this, true);
    this.setSimulationInterval(() => this.tick(), THINK * 1000); // (clock timers only run at the patch rate)
    this.clock.setInterval(() => this.minute(), 20_000);
  }

  private tick() {
    const now = Date.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    const from = performance.now();
    this.core.step(dt, now / 1000);
    this.cost += (performance.now() - from - this.cost) * 0.02;
    for (const [id, p] of this.core.players) {
      const s = this.state.players.get(id);
      if (!s) continue;
      if (s.hearts !== p.run.hearts) s.hearts = p.run.hearts;
      if (s.stage !== p.stage) s.stage = p.stage;
      if (s.hall !== p.hall) s.hall = p.hall;
    }
    const knobs = JSON.stringify(boxity.knobs);
    if (knobs !== this.state.knobs) this.state.knobs = knobs;
  }

  // --- The player's save, through their hub session -------------------------------------------------
  private hubOf(s: Seat): HubRoom | undefined {
    return matchMaker.getLocalRoomById(s.hub) as unknown as HubRoom | undefined;
  }
  profileOf(id: string): Profile | null {
    const s = this.seats.get(id);
    return (s && this.hubOf(s)?.profileFor(s.sid)) || null;
  }
  // Runs one change on the profile. Rewards ("stage", "chest") wait if the hub session is gone.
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
    const s = this.state.players.get(id);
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

  messages = {
    "*": (client: Client, type: string | number, m: any) => {
      if (typeof type === "string" && /^[a-zA-Z]{1,12}$/.test(type)) this.core.receive(client.sessionId, type, m);
    },
    look: (client: Client, m: any) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      if (typeof m?.outfitKey === "string" && m.outfitKey.length <= C.OUTFIT_KEY_MAX) p.outfitKey = m.outfitKey;
      if (typeof m?.equipped === "string" && m.equipped.length <= C.EQUIPPED_MAX) p.equipped = m.equipped;
    },
    emote: (client: Client, m: any) => {
      const p = this.state.players.get(client.sessionId);
      if (!p) return;
      p.emote = typeof m?.id === "string" && /^[\w-]{1,40}$/.test(m.id) ? m.id : "";
      p.emoteAt = Date.now();
    },
    ping: (client: Client, m: any) => client.send("pong", { a: m?.a, now: Date.now(), ...(C.PROD ? {} : { cost: this.cost }) }),
    // The hub connection was made anew: rewards go there from now on.
    hub: (client: Client, m: any) => {
      const s = this.seats.get(client.sessionId);
      const hub = typeof m?.room === "string" ? (matchMaker.getLocalRoomById(m.room) as unknown as HubRoom | undefined) : undefined;
      if (!s || !hub?.isSame?.(String(m.sid), s.uid)) return;
      s.hub = m.room;
      s.sid = String(m.sid);
      hub.nowAway(s.sid);
      for (const f of s.owed.splice(0)) void f();
      this.refresh(client.sessionId);
    },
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
    },
  };

  onJoin(client: Client, o: any) {
    if (o?.pass !== this.pass) throw new Error("no seat"); // only seats this server gave out
    const s: Seat = { hub: o.hub, sid: o.sid, uid: o.uid, name: o.name, wins: o.wins, look: o.look ?? {}, client, owed: [], played: 0, done: false };
    this.seats.set(client.sessionId, s);
    const p = new GamePlayer();
    Object.assign(p, { name: s.name, uid: s.uid.startsWith("legion_") ? s.uid.slice(7) : "", wins: s.wins, monster: !!o.monster, party: o.party ?? "", ...s.look });
    this.state.players.set(client.sessionId, p);
    const q = this.profileOf(client.sessionId);
    client.send("welcome", { id: client.sessionId, now: Date.now(), level: this.core.level, lightsOut: this.core.lightsOut, variant: this.core.variant, week: this.core.week, monster: !!o.monster });
    if (o.monster) this.core.joinMonster?.(client.sessionId, { name: s.name, skin: q?.skin });
    else {
      this.core.join(client.sessionId, { name: s.name });
    }
  }

  async onLeave(client: Client, code?: number) {
    const id = client.sessionId;
    const s = this.seats.get(id);
    const p = this.core.players.get(id);
    if (code !== CloseCode.CONSENTED && s && !s.done) {
      if (p) p.away = true;
      const shown = this.state.players.get(id);
      if (shown) shown.away = true;
      try {
        s.client = await this.allowReconnection(client, C.RECONNECT_SECONDS);
        if (p) p.away = false;
        if (shown) shown.away = false;
        s.client.send("welcome", { id, now: Date.now(), level: this.core.level, lightsOut: this.core.lightsOut, variant: this.core.variant, week: this.core.week, back: true, monster: !!shown?.monster });
        if (p) this.core.again(p);
        else if (shown?.monster) (this.core.leave(id), this.core.joinMonster(id, { name: s.name }));
        return;
      } catch {
        // Did not come back.
      }
    }
    await this.finish(id);
    this.core.leave(id);
    this.state.players.delete(id);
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
    // Now and then, so that playing never counts as having been away, however the visit ends.
    if (++this.minutes % 15) return;
    for (const id of this.seats.keys()) if (this.profileOf(id)) void this.pay(id, "seen", (q): Result => ((q.game.seen = Date.now()), { ok: true }));
  }

  async onBeforeShutdown() {
    listed(this, false);
    this.closing = true;
    this.broadcast("drain", {});
    await new Promise((r) => setTimeout(r, C.DRAIN_MS));
    this.disconnect(CloseCode.SERVER_SHUTDOWN);
  }
  onDispose() {
    listed(this, false);
  }
}
