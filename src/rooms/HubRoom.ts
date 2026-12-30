import { Room, Client, CloseCode } from "colyseus";

import * as C from "../constants.js";
import * as boxity from "../boxity.js";
import { BOARD_KEYS, boardValue, db, type Boards, type Profile } from "../db.js";
import { DOORS, HALL, SPAWN, onPad } from "../shared/layout.js";
import { CRATES, FREE_GIFT, MONSTER_GAME } from "../shared/economy.js";
import * as rules from "../shared/rules.js";
import { matchFor, Parties } from "../shared/parties.js";
import type { Game } from "../game.js";
import { monsterGame, seatParty, type Guest } from "../games.js";
import { HubDoor, HubPlayer, HubState } from "./schema/HubState.js";

interface Match {
  mode: string;
  difficulty: string;
  lightsOut: boolean;
  partyId: string;
  startedAt: number;
}
interface Session {
  client: Client;
  uid: string; // where progress is saved, "" = this visit only
  profile: Profile;
  rev: number;
  readonly: boolean; // the save could not be read: never overwrite it
  queue: Promise<unknown>; // one change at a time
  match: Match | null;
  game: Game | null; // the game they are in, or on their way to
}
type Result = { ok: boolean; error?: string; [k: string]: unknown };
interface Auth {
  id: boxity.Identity | null;
  devId: string;
}

const MARGIN = 8; // the little rooms reach this far behind the walls
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const cleanName = (raw: unknown) => (typeof raw === "string" ? raw.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, C.NAME_MAX) : "");

// Boards are read once per process and shared by every room in it.
let boardCache: { at: number; boards: Promise<Boards> } | null = null;
function topBoards(): Promise<Boards> {
  if (!boardCache || Date.now() - boardCache.at > C.BOARD_EVERY_MS - 1000) {
    const last = boardCache?.boards;
    boardCache = {
      at: Date.now(),
      boards: (db().boards() as Promise<Boards>).catch((err): Boards | Promise<Boards> => {
        console.warn("[boards] read failed", err);
        return last ?? ({} as Boards);
      }),
    };
  }
  return boardCache.boards;
}

/**
 * The hub: up to 20 players walking around, shopping and forming parties. Movement is relayed
 * (cosmetic, bounded); parties, countdowns, Coins, crates, stock and unlocks are decided here.
 */
export class HubRoom extends Room<{ state: HubState }> {
  state = new HubState();
  maxClients = C.ROOM_MAX_CLIENTS;
  maxMessagesPerSecond = 100; // a game's messages come this way too
  patchRate = C.PATCH_MS;

  private sessions = new Map<string, Session>();
  private parties = new Parties({
    onChange: (d: any) => this.syncDoor(d),
    onStart: (d: any, members: string[]) => this.startParty(d, members),
  });

  messages = {
    // [x, y, z, yaw, speed, air], ~12 times a second while moving.
    move: (client: Client, m: unknown) => {
      const p = this.state.players.get(client.sessionId);
      if (!p || !Array.isArray(m) || m.length < 6 || !m.every((v) => typeof v === "number" && Number.isFinite(v))) return;
      p.x = clamp(m[0], HALL.minX - MARGIN, HALL.maxX + MARGIN);
      p.y = clamp(m[1], -2, HALL.height);
      p.z = clamp(m[2], HALL.minZ - MARGIN, HALL.maxZ + MARGIN);
      p.yaw = Math.atan2(Math.sin(m[3]), Math.cos(m[3]));
      p.speed = clamp(m[4], 0, 30);
      p.air = Math.sign(m[5]);
    },
    // The Boxity look. Cosmetic only, so the player's own word is enough.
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
    // Signed in or out mid-visit: re-check who this is without leaving the room.
    identify: async (client: Client, m: any) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return;
      const id = await boxity.verifyPlayer(m?.token);
      const p = this.state.players.get(client.sessionId);
      if (!p || this.sessions.get(client.sessionId) !== s) return;
      p.name = id ? cleanName(id.name) || "Player" : cleanName(m?.name) || p.name;
      const uid = id?.uid ?? "";
      if (uid !== s.uid) s.queue = s.queue.then((): Promise<void> => this.loadProfile(client, s, p, id, uid));
    },

    // --- Parties ---
    joinDoor: (client: Client, m: any) => {
      const s = this.sessions.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      const door = DOORS.find((d) => d.id === m?.door);
      if (!s || !p || p.away || !door) return;
      const error = !onPad(door, p.x, p.z, 2.5) ? "far" : this.parties.join(client.sessionId, door.id, rules.isUnlocked(s.profile, door));
      if (error) return client.send("result", { action: "joinDoor", ok: false, error, door: door.id });
      if (!s.profile.guided) void this.act(client, "guided", (q): Result => ((q.guided = true), { ok: true }));
    },
    leaveParty: (client: Client): void => {
      this.parties.leave(client.sessionId);
    },
    startNow: (client: Client): void => {
      this.parties.startNow(client.sessionId);
    },

    // --- Economy: every answer is `result` { action, ok, error?, got? } followed by `profile` ---
    buy: (client: Client, m: any): Promise<Result> => this.act(client, "buy", (p): Result => rules.buy(p, m?.kind, m?.id)),
    equip: (client: Client, m: any): Promise<Result> => this.act(client, "equip", (p): Result => rules.equip(p, m?.kind, m?.id)),
    crate: (client: Client, m: any): Promise<Result> => (m?.id === "limited" ? this.openLimited(client) : this.act(client, "crate", (p): Result => rules.openCrate(p, m?.id))),
    gift: (client: Client): Promise<Result> => this.act(client, "gift", (p): Result => rules.claimGift(p, Date.now(), Math.random, boxity.knobs.coinsMultiplier)),
    // A finished rewarded video, proven by Boxity's token: shortens the gift's wait...
    adGift: (client: Client, m: any): Promise<Result> =>
      this.act(client, "adGift", async (p) => {
        const uid = this.sessions.get(client.sessionId)?.uid ?? "";
        if (Date.now() >= p.giftAt || !(await boxity.verifyAd(m?.token, "free-gift", uid))) return { ok: false, error: "ad" };
        p.giftAt -= FREE_GIFT.adSkipMs;
        return { ok: true };
      }),
    // ...or counts toward an item that costs videos.
    videoItem: (client: Client, m: any): Promise<Result> =>
      this.act(client, "videoItem", async (p) => {
        const uid = this.sessions.get(client.sessionId)?.uid ?? "";
        const videos = typeof m?.id === "string" ? boxity.videosFor(m.id) : 0;
        if (!videos || !(await boxity.verifyAd(m?.token, `item-${m.id}`, uid))) return { ok: false, error: "ad" };
        return rules.addVideo(p, m.id, videos);
      }),

    // --- Matches ---
    monster: async (client: Client) => {
      if (this.parties.doorOf(client.sessionId) || this.sessions.get(client.sessionId)?.match) return;
      const game = monsterGame(); // nobody pays for a game that is not there
      if (!game) return client.send("result", { action: "monster", ok: false, error: "noGame" });
      const r = await this.act(client, "monster", (p): Result => rules.payMonster(p));
      const s = this.sessions.get(client.sessionId);
      const p = this.state.players.get(client.sessionId);
      if (!r.ok || !s || !p) return;
      const door = DOORS[Math.floor(Math.random() * DOORS.length)];
      const partyId = `monster-${Date.now().toString(36)}-${client.sessionId}`;
      if (!game.canHaveMonster) {
        await this.act(client, "refund", (q): Result => ((q.coins += MONSTER_GAME.price), { ok: true }));
        return client.send("result", { action: "monster", ok: false, error: "noGame" });
      }
      game.expect({ ...this.guest(client.sessionId)!, monster: true });
      this.handOff(s, { ...matchFor({ ...door, partyId }, [{ id: client.sessionId, name: p.name, leader: true }]), mode: "monster" }, game);
      p.away = true;
    },
    returnToHub: (client: Client, m: any) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return;
      const { game } = s;
      void (game ? game.leave(client.sessionId) : Promise.resolve()).then(() => this.finishMatchFor(client.sessionId, C.CLIENT_RESULTS ? m : { result: "quit" }));
    },
    // Everything about the game they are in: [type, message].
    g: (client: Client, m: any): void => {
      if (Array.isArray(m)) this.sessions.get(client.sessionId)?.game?.receive(client.sessionId, m[0], m[1]);
    },
  };

  async onAuth(_client: Client, options: any): Promise<Auth> {
    const id = await boxity.verifyPlayer(options?.token);
    // Local development has no Boxity accounts: let a browser keep a save under a made-up id.
    const devId = !id && !C.PROD && typeof options?.devId === "string" && /^[\w-]{4,40}$/.test(options?.devId) ? `dev_${options.devId}` : "";
    return { id, devId };
  }

  onCreate() {
    for (let i = 0; i < DOORS.length; i++) this.state.doors.push(new HubDoor());
    this.clock.setInterval(() => this.parties.tick(0.1), 100);
    this.clock.setInterval((): void => {
      void this.syncLive();
    }, 5_000);
    this.clock.setInterval(async (): Promise<void> => {
      const boards = await topBoards();
      for (const c of this.clients) c.send("boards", this.boardsFor(c, boards));
    }, C.BOARD_EVERY_MS);
    void this.syncLive();
  }

  async onJoin(client: Client, options: any, auth: Auth) {
    const p = new HubPlayer();
    p.name = cleanName(auth.id?.name || options?.name) || "Guest";
    p.outfitKey = auth.id?.outfitKey.slice(0, C.OUTFIT_KEY_MAX) ?? "";
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * SPAWN.radius;
    p.x = SPAWN.x + Math.cos(a) * r;
    p.z = SPAWN.z + Math.sin(a) * r;
    p.yaw = SPAWN.yaw;
    if (typeof options?.equipped === "string" && options.equipped.length <= C.EQUIPPED_MAX) p.equipped = options.equipped;
    if (!p.outfitKey && typeof options?.outfitKey === "string" && options.outfitKey.length <= C.OUTFIT_KEY_MAX) p.outfitKey = options.outfitKey;

    const s: Session = { client, uid: "", profile: rules.newProfile(), rev: 0, readonly: false, queue: Promise.resolve(), match: null, game: null };
    this.sessions.set(client.sessionId, s);
    this.state.players.set(client.sessionId, p);
    client.send("hello", { now: Date.now(), x: p.x, z: p.z });
    await this.loadProfile(client, s, p, auth.id, auth.id?.uid || auth.devId);
    client.send("boards", this.boardsFor(client, await topBoards()));
  }

  // Closed on purpose -> gone at once. A dropped connection leaves its party straight away, but the
  // player keeps their place in the hub for RECONNECT_SECONDS.
  async onLeave(client: Client, code?: number) {
    this.parties.leave(client.sessionId);
    const s = this.sessions.get(client.sessionId);
    if (code !== CloseCode.CONSENTED && s) {
      s.game?.dropped(client.sessionId);
      try {
        s.client = await this.allowReconnection(client, C.RECONNECT_SECONDS);
        s.client.send("hello", { now: Date.now() });
        this.sendProfile(s);
        s.game?.returned(client.sessionId);
        return;
      } catch {
        // Did not come back.
      }
    }
    if (this.sessions.get(client.sessionId) !== s) return;
    await s?.game?.leave(client.sessionId); // it still has something to pay in
    if (this.sessions.get(client.sessionId) === s) this.forget(client.sessionId);
  }

  // A deploy or scale-down: ask everyone to hop to a fresh pod, then close.
  async onBeforeShutdown() {
    this.lock();
    this.broadcast("drain", {});
    await new Promise((r) => setTimeout(r, C.DRAIN_MS));
    await boxity.flush();
    this.disconnect(CloseCode.SERVER_SHUTDOWN);
  }

  private forget(id: string) {
    const s = this.sessions.get(id);
    if (s?.uid) boxity.forgetRibbons(s.uid);
    this.sessions.delete(id);
    this.state.players.delete(id);
  }

  // --- Profiles ------------------------------------------------------------------------------------
  private async loadProfile(client: Client, s: Session, p: HubPlayer, id: boxity.Identity | null, uid: string) {
    // One live session per account in a room: the newest wins.
    if (uid) {
      for (const [sid, other] of this.sessions) {
        if (other === s || other.uid !== uid) continue;
        this.parties.leave(sid);
        void other.game?.leave(sid);
        this.forget(sid);
        other.client.send("replaced", {});
        other.client.leave(CloseCode.CONSENTED);
      }
    }
    s.uid = uid;
    s.rev = 0;
    s.readonly = false;
    s.profile = rules.newProfile();
    p.uid = uid.startsWith("legion_") ? uid.slice(7) : "";
    if (uid) {
      try {
        const saved = await db().load(uid);
        if (saved) {
          s.profile = saved.profile;
          s.rev = saved.rev;
        } else {
          // A new account keeps what this browser's guest earned, once.
          for (const guest of id?.carriedFrom ?? []) {
            if (guest === uid) continue;
            const carried = await db().claimGuest(guest, uid);
            if (!carried) continue;
            s.profile = carried;
            s.rev = await db().save(uid, p.name, carried, 0);
            break;
          }
        }
      } catch (err) {
        console.warn("[HubRoom] load failed", err);
        s.readonly = true;
        client.send("serverError", {});
      }
    }
    this.publish(p, s);
    this.sendProfile(s);
    if (uid && !s.readonly) void boxity.loadRibbons(uid, s.profile);
  }

  private publish(p: HubPlayer, s: Session) {
    p.wins = s.profile.wins;
    p.hand = s.profile.hand;
    p.wear = s.profile.wear;
    p.skin = s.profile.skin;
  }

  private sendProfile(s: Session) {
    s.client.send("profile", { ...s.profile, now: Date.now(), saved: !!s.uid && !s.readonly });
  }

  // Runs one change on a copy of the profile and keeps it only once it is saved.
  private act(client: Client, action: string, change: (p: Profile) => Result | Promise<Result>): Promise<Result> {
    const s = this.sessions.get(client.sessionId);
    if (!s) return Promise.resolve({ ok: false, error: "gone" });
    const run = async (): Promise<Result> => {
      if (s.readonly) return { ok: false, error: "saving" };
      const next = structuredClone(s.profile);
      const r = await change(next);
      if (!r.ok) return r;
      const uid = s.uid;
      if (uid) {
        const p = this.state.players.get(client.sessionId);
        const rev = await db().save(uid, p?.name || "Player", next, s.rev);
        if (!rev) {
          // Changed on another server meanwhile: take that version, and let the player try again.
          const fresh = await db().load(uid);
          if (fresh) Object.assign(s, { profile: fresh.profile, rev: fresh.rev });
          return { ok: false, error: "retry" };
        }
        s.rev = rev;
      }
      s.profile = next;
      return r;
    };
    const done = s.queue.then(run).catch((err): Result => {
      console.warn(`[HubRoom] ${action} failed`, err);
      return { ok: false, error: "saving" };
    });
    s.queue = done.then((r) => {
      const p = this.state.players.get(client.sessionId);
      if (p) this.publish(p, s);
      if (r.ok && s.uid) boxity.report(s.uid, s.profile);
      s.client.send("result", { action, ...r });
      this.sendProfile(s);
    });
    return done;
  }

  // The stock is shared by every server: reserve one first, give it back if the purchase fails.
  private openLimited(client: Client) {
    return this.act(client, "crate", async (p) => {
      if (p.coins < CRATES.limited.price) return { ok: false, error: "coins" };
      const season = rules.limitedSeason().id;
      if (!(await db().takeLimited(season))) return { ok: false, error: "soldOut" };
      const r = rules.openCrate(p, "limited");
      if (!r.ok) await db().returnLimited(season);
      return r;
    }).then(async (r) => {
      if (r.error === "retry" || r.error === "saving") await db().returnLimited(rules.limitedSeason().id).catch(() => {});
      void this.syncLive();
      return r;
    });
  }

  private async syncLive() {
    const season = rules.limitedSeason();
    this.state.limitedEnds = season.endsAt;
    this.state.knobs = JSON.stringify(boxity.knobs);
    try {
      this.state.limitedLeft = await db().limitedLeft(season.id);
    } catch {
      // Keep the last number.
    }
  }

  private boardsFor(client: Client, boards: Boards) {
    const s = this.sessions.get(client.sessionId);
    const out: Record<string, unknown> = {};
    for (const key of BOARD_KEYS) out[key] = (boards[key] ?? []).map((r) => [r.name, r.value, !!s?.uid && r.id === s.uid]);
    return { boards: out, mine: s ? Object.fromEntries(BOARD_KEYS.map((k) => [k, boardValue(s.profile, k)])) : {} };
  }

  // --- Parties and matches -----------------------------------------------------------------------------
  private syncDoor(d: any) {
    const out = this.state.doors[d.index];
    out.status = d.status;
    out.seconds = d.seconds;
    out.members = d.members.join(",");
    for (const [id, p] of this.state.players) {
      const inside = d.members.includes(id);
      if (inside) p.door = d.index;
      else if (p.door === d.index) p.door = -1;
    }
  }

  // --- For the games in this process ---
  profileFor(id: string): Profile | null {
    return this.sessions.get(id)?.profile ?? null;
  }
  // One change to a player's profile, saved like any other. The hub session is its only writer.
  async actFor(id: string, action: string, change: (p: Profile) => Result | Promise<Result>): Promise<Result> {
    const s = this.sessions.get(id);
    return s ? this.act(s.client, action, change) : { ok: false, error: "gone" };
  }
  // A game's word to one of its players.
  tellGame(id: string, type: string, m: unknown): void {
    this.sessions.get(id)?.client.send("g", [type, m]);
  }
  private guest(id: string): Guest | null {
    const s = this.sessions.get(id);
    const p = this.state.players.get(id);
    if (!s || !p) return null;
    return { hub: this.roomId, sid: id, uid: s.uid, name: p.name, wins: p.wins, look: { hand: p.hand, wear: p.wear, skin: p.skin, outfitKey: p.outfitKey, equipped: p.equipped } };
  }

  private startParty(d: any, members: string[]) {
    // Their places in a game first, all together.
    const guests = members.map((id) => this.guest(id)).filter((g): g is Guest => !!g);
    const club = (this as any)._listing?.private ? this.roomId : "";
    const game = seatParty(d.mode, d.difficulty, club, guests);
    const players = members.map((id, i) => ({ id, name: this.state.players.get(id)?.name ?? "Player", leader: i === 0 }));
    for (const id of members) {
      const s = this.sessions.get(id);
      const p = this.state.players.get(id);
      if (!s || !p) continue;
      this.handOff(s, matchFor(d, players), game);
      this.clock.setTimeout(() => {
        if (s.match) p.away = true;
      }, 1500);
    }
  }

  private handOff(s: Session, match: any, game: Game) {
    s.match = { ...match, startedAt: Date.now() };
    s.game = game;
    s.client.send("startMatch", { ...match, game: game.id });
  }

  /**
   * Ends a player's match and pays them. Match server code should call this itself with
   * { result: 'win' | 'lose' | 'quit', coinsEarned, time } -- see CLIENT_RESULTS in constants.ts.
   */
  async finishMatchFor(sessionId: string, report: any): Promise<void> {
    const s = this.sessions.get(sessionId);
    const p = this.state.players.get(sessionId);
    if (!s || !p) return;
    const match = s.match;
    s.match = null;
    s.game = null;
    p.away = false;
    if (!match) return;
    // Nobody finishes faster than the clock on this server says.
    const elapsed = (Date.now() - match.startedAt) / 1000;
    const r = { ...report };
    if (C.PROD && !(r.time <= elapsed + 1)) r.result = r.result === "win" ? "lose" : r.result;
    await this.act(s.client, "match", (q): Result => rules.finishMatch(q, match, r, boxity.knobs.coinsMultiplier));
  }
}
