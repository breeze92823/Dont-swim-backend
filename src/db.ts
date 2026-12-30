import { MongoClient, type Collection } from "mongodb";

import { BOARD_SIZE } from "./constants.js";
import { FAST_KEYS, newProfile, sanitizeProfile } from "./shared/rules.js";
import { CRATES } from "./shared/economy.js";

export type Profile = ReturnType<typeof newProfile>;
export interface Loaded {
  profile: Profile;
  rev: number; // 0 = never saved
}
export interface Row {
  id: string;
  name: string;
  value: number;
}
export type Boards = Record<string, Row[]>; // 'runs' | 'coins' | FAST_KEYS

export const BOARD_KEYS = ["runs", "coins", ...FAST_KEYS];
export const boardValue = (p: Profile, key: string): number =>
  key === "runs" ? p.runs : key === "coins" ? p.coinsEarned : ((p.best as Record<string, number>)[key] ?? 0);

// Everything that must survive a restart. save() is compare-and-set on `rev`: if the same account
// is also playing on another pod, the slower write is refused (-> 0) instead of undoing the other.
export interface Store {
  load(uid: string): Promise<Loaded | null>;
  save(uid: string, name: string, profile: Profile, rev: number): Promise<number>;
  // A guest's progress, handed over once to the account that browser signed in to.
  claimGuest(guest: string, account: string): Promise<Profile | null>;
  takeLimited(season: number): Promise<boolean>;
  returnLimited(season: number): Promise<void>;
  limitedLeft(season: number): Promise<number>;
  boards(): Promise<Boards>;
}

const emptyBoards = (): Boards => Object.fromEntries(BOARD_KEYS.map((k): [string, Row[]] => [k, []]));

// Used when MONGODB_URI is unset or unreachable (local development, tests): lasts as long as the process.
export class MemoryStore implements Store {
  docs = new Map<string, { profile: Profile; rev: number; name: string; movedTo?: string }>();
  sold = new Map<number, number>();

  async load(uid: string) {
    const d = this.docs.get(uid);
    return d ? { profile: structuredClone(d.profile), rev: d.rev } : null;
  }
  async save(uid: string, name: string, profile: Profile, rev: number) {
    const d = this.docs.get(uid);
    if ((d?.rev ?? 0) !== rev) return 0;
    this.docs.set(uid, { ...d, profile: structuredClone(profile), rev: rev + 1, name });
    return rev + 1;
  }
  async claimGuest(guest: string, account: string) {
    const d = this.docs.get(guest);
    if (!d || d.movedTo) return null;
    d.movedTo = account;
    return structuredClone(d.profile);
  }
  async takeLimited(season: number) {
    const sold = this.sold.get(season) ?? 0;
    if (sold >= CRATES.limited.stock) return false;
    this.sold.set(season, sold + 1);
    return true;
  }
  async returnLimited(season: number) {
    this.sold.set(season, Math.max(0, (this.sold.get(season) ?? 0) - 1));
  }
  async limitedLeft(season: number) {
    return CRATES.limited.stock - (this.sold.get(season) ?? 0);
  }
  async boards() {
    const out = emptyBoards();
    for (const key of BOARD_KEYS) {
      const dir = FAST_KEYS.includes(key) ? 1 : -1;
      out[key] = [...this.docs]
        .map(([id, d]) => ({ id, name: d.name, value: boardValue(d.profile, key) }))
        .filter((r) => r.value > 0)
        .sort((a, b) => dir * (a.value - b.value))
        .slice(0, BOARD_SIZE);
    }
    return out;
  }
}

interface PlayerDoc {
  _id: string;
  rev: number;
  name: string;
  profile: Profile;
  score: Record<string, number>; // BOARD_KEYS -> value, indexed; absent when 0
  movedTo?: string;
  updatedAt: Date;
}
interface StockDoc {
  _id: string;
  sold: number;
}

class MongoStore implements Store {
  constructor(
    private players: Collection<PlayerDoc>,
    private stock: Collection<StockDoc>,
  ) {
    for (const key of BOARD_KEYS) {
      players.createIndex({ [`score.${key}`]: 1 }, { sparse: true }).catch((err) => console.warn(`[db] index on ${key} failed`, err));
    }
  }

  async load(uid: string) {
    const d = await this.players.findOne({ _id: uid });
    return d ? { profile: sanitizeProfile(d.profile), rev: d.rev } : null;
  }
  async save(uid: string, name: string, profile: Profile, rev: number) {
    const score: Record<string, number> = {};
    for (const key of BOARD_KEYS) if (boardValue(profile, key) > 0) score[key] = boardValue(profile, key);
    const set = { rev: rev + 1, name, profile, score, updatedAt: new Date() };
    if (rev > 0) return (await this.players.updateOne({ _id: uid, rev }, { $set: set })).modifiedCount ? rev + 1 : 0;
    try {
      await this.players.insertOne({ _id: uid, ...set });
      return 1;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return 0; // someone else saved it first
      throw err;
    }
  }
  async claimGuest(guest: string, account: string) {
    const d = await this.players.findOneAndUpdate({ _id: guest, movedTo: { $exists: false } }, { $set: { movedTo: account } });
    return d ? sanitizeProfile(d.profile) : null;
  }
  private key = (season: number) => `limited-${season}`;
  async takeLimited(season: number) {
    const _id = this.key(season);
    await this.stock.updateOne({ _id }, { $setOnInsert: { sold: 0 } }, { upsert: true });
    return !!(await this.stock.updateOne({ _id, sold: { $lt: CRATES.limited.stock } }, { $inc: { sold: 1 } })).modifiedCount;
  }
  async returnLimited(season: number) {
    await this.stock.updateOne({ _id: this.key(season), sold: { $gt: 0 } }, { $inc: { sold: -1 } });
  }
  async limitedLeft(season: number) {
    return CRATES.limited.stock - ((await this.stock.findOne({ _id: this.key(season) }))?.sold ?? 0);
  }
  async boards() {
    const out = emptyBoards();
    await Promise.all(
      BOARD_KEYS.map(async (key) => {
        const f = `score.${key}`;
        const docs = await this.players
          .find({ [f]: { $gt: 0 }, movedTo: { $exists: false } } as object, { projection: { name: 1, score: 1 } })
          .sort({ [f]: FAST_KEYS.includes(key) ? 1 : -1 })
          .limit(BOARD_SIZE)
          .toArray();
        out[key] = docs.map((d) => ({ id: d._id, name: d.name, value: d.score[key] }));
      }),
    );
    return out;
  }
}

let store: Store = new MemoryStore();
export const db = () => store;

export async function connectDb(): Promise<void> {
  const uri = process.env.MONGODB_URI; // injected by Boxity hosting, one isolated database per channel
  if (!uri) return console.warn("[db] MONGODB_URI not set -- progress is kept in memory only");
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
    await client.connect();
    store = new MongoStore(client.db().collection("hubPlayers"), client.db().collection("hubStock"));
    console.log("[db] connected to MongoDB");
  } catch (err) {
    console.warn("[db] connect failed -- progress is kept in memory only:", err);
  }
}

export function __setStoreForTest(s: Store): void {
  store = s;
}
