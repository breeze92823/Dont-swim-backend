// Every call this server makes to Boxity (https://docs.bloxity.io). Reports are no-ops unless Boxity
// hosting injected its token, so everything is safe locally; nothing here ever throws into the game.
import { BADGES, VIDEO_ITEMS } from "./shared/economy.js";
import { weekOf } from "./shared/game/stages/index.js";
import { starCount } from "./shared/game/campaign.js";
import { statOf } from "./shared/rules.js";
import { GAME_SLUG } from "./constants.js";
import type { Profile } from "./db.js";

const API = (process.env.BLOXITY_API_URL || "https://api.bloxity.io").replace(/\/$/, "");
const TOKEN = process.env.BLOXITY_REPORT_TOKEN;
const GAME_ID = process.env.BLOXITY_GAME_ID;
export const hosted = !!(TOKEN && GAME_ID);

const realId = (uid: string) => uid.startsWith("legion_");
const bareId = (uid: string) => uid.replace(/^legion_/, "");

// Boxity refuses some reports from the dev channel for good (403): said once, then left alone.
const refused = new Set<string>();

async function call(path: string, { body, auth = TOKEN, method = "POST" }: { body?: unknown; auth?: string; method?: string } = {}): Promise<any> {
  if (refused.has(path)) return null;
  try {
    const res = await fetch(API + path, {
      method,
      headers: { "Content-Type": "application/json", ...(auth && { Authorization: `Bearer ${auth}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      if (res.status === 403 && auth === TOKEN && auth) refused.add(path);
      if (res.status !== 401 || auth === TOKEN) console.warn(`[boxity] ${path} -> ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.warn(`[boxity] ${path} failed:`, (err as Error).message);
    return null;
  }
}

// --- Identity -------------------------------------------------------------------------------------
export interface Identity {
  uid: string; // 'legion_<id>'
  name: string;
  outfitKey: string;
  carriedFrom: string[]; // guest uids this browser played as before signing in
}

// The only source of an account id. No token or a refused one -> null (a guest).
export async function verifyPlayer(token: unknown): Promise<Identity | null> {
  if (typeof token !== "string" || !token || token.length > 4096) return null;
  const r = await call("/v1/auth/game-token/verify", { auth: token, body: { gameSlug: GAME_SLUG } });
  if (!r?.valid || !r.user?._id) return null;
  return {
    uid: `legion_${bareId(String(r.user._id))}`,
    name: String(r.user.displayName || r.user.username || "Player"),
    outfitKey: typeof r.user.outfitKey === "string" ? r.user.outfitKey : "",
    carriedFrom: (Array.isArray(r.carriedFrom) ? r.carriedFrom : []).slice(0, 5).map((id: unknown) => `legion_${bareId(String(id))}`),
  };
}

// --- Rewarded videos --------------------------------------------------------------------------------
// Each token verifies once. True only for this game, this placement and this player.
export async function verifyAd(rewardToken: unknown, placement: string, uid: string): Promise<boolean> {
  if (typeof rewardToken !== "string" || !rewardToken || rewardToken.length > 2048) return false;
  const r = await call("/v1/ads/reward/verify", { body: { gameSlug: GAME_SLUG, rewardToken }, auth: undefined });
  return !!r?.valid && r.placement === placement && (!r.userId || !realId(uid) || bareId(String(r.userId)) === bareId(uid));
}

let videoConfig: { items?: { id: string; videos: number; enabled: boolean }[]; revive?: { enabled: boolean; perRun: number } } | null = null;
// How many times a video may bring a player back in one run; 0 = switched off.
export const videoRevives = (): number => (videoConfig?.revive ? (videoConfig.revive.enabled === false ? 0 : (videoConfig.revive.perRun ?? 1)) : 1);
// Videos an item costs right now (Boxity's admins may have changed it); 0 = switched off.
export function videosFor(id: string): number {
  const own = VIDEO_ITEMS.find((v) => v.id === id);
  const live = videoConfig?.items?.find((v) => v.id === id);
  return live ? (live.enabled ? live.videos : 0) : (own?.videos ?? 0);
}

// --- Live events --------------------------------------------------------------------------------------
export const DEFAULT_KNOBS = { coinsMultiplier: 1, moveSpeed: 1, jumpPower: 1, gravity: 1, weather: "none", lightTint: "#ffffff" };
const WEATHER = ["none", "snow", "leaves", "confetti", "petals", "embers"];
export let knobs = { ...DEFAULT_KNOBS };

const KNOBS = [
  { key: "coinsMultiplier", kind: "multiplier", group: "reward", role: "coins", label: "Coins", describe: "Multiplies the Coins from matches and gifts.", min: 1, max: 3, step: 0.5, tags: ["generous", "any"], visible: true },
  { key: "moveSpeed", kind: "number", group: "rules", role: "moveSpeed", label: "Run speed", describe: "How fast players run (in the stages it only ever helps).", min: 0.8, max: 1.6, default: 1, tags: ["chaotic"] },
  { key: "jumpPower", kind: "number", group: "rules", role: "jumpPower", label: "Jump", describe: "How high players jump (in the stages it only ever helps).", min: 0.8, max: 1.6, default: 1, tags: ["chaotic"] },
  { key: "gravity", kind: "number", group: "rules", role: "gravity", label: "Gravity", describe: "How strongly players fall; lower feels floaty.", min: 0.5, max: 1, default: 1, tags: ["chaotic"] },
  { key: "weather", kind: "choice", group: "look", role: "weather", label: "Weather", describe: "Particles falling inside the hall.", choices: WEATHER, default: "none", tags: ["winter", "autumn", "festive", "spooky"] },
  { key: "lightTint", kind: "color", group: "look", role: "lightTint", label: "Light", describe: "Tints the light of the whole hub.", default: "#ffffff", tags: ["any"] },
];

const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 1);
export function readKnobs(k: any): typeof DEFAULT_KNOBS {
  return {
    coinsMultiplier: num(k?.coinsMultiplier, 1, 3),
    moveSpeed: num(k?.moveSpeed, 0.8, 1.6),
    jumpPower: num(k?.jumpPower, 0.8, 1.6),
    gravity: num(k?.gravity, 0.5, 1),
    weather: WEATHER.includes(k?.weather) ? k.weather : "none",
    lightTint: /^#[0-9a-f]{6}$/i.test(k?.lightTint) ? k.lightTint : "#ffffff",
  };
}

async function poll() {
  const [ev, vid] = await Promise.all([
    call(`/v1/game-events/hosted/${GAME_ID}/active?gameSlug=${GAME_SLUG}`, { method: "GET" }),
    call(`/v1/video-rewards/${GAME_SLUG}`, { method: "GET" }),
  ]);
  if (ev) knobs = readKnobs(ev.knobs);
  if (vid) videoConfig = vid.config;
}

// --- Leaderboards, stats, ribbons ----------------------------------------------------------------------
// Board ids are permanent. The client declares the same list (src/bloxity.js) for the trophy button.
export const BOARDS = [
  { id: "stage", label: "Highest Stage" },
  { id: "wins", label: "Most Wins" },
  { id: "coins", label: "Top Coins", format: "compact" },
  { id: "endless", label: "Endless This Week", reset: "weekly" },
  ...["normal-easy", "normal-medium", "normal-hard", "lightsOut-easy", "lightsOut-medium", "lightsOut-hard"].map((k) => {
    const [mode, diff] = k.split("-");
    return { id: `fast-${k.toLowerCase()}`, label: `Fastest ${diff[0].toUpperCase()}${diff.slice(1)}${mode === "lightsOut" ? " Lights Out" : ""}`, format: "time", order: "asc" };
  }),
];

const scores = new Map<string, { board: string; userId: string; score: number }>();
const stats = new Map<string, { userId: string; values: Record<string, number> }>();

// Queues what Boxity should know about a player. Only ever called with the server's own profile.
export function report(uid: string, p: Profile): void {
  if (!hosted || !realId(uid)) return;
  const add = (board: string, score: number): void => {
    if (score > 0) scores.set(`${board}|${uid}`, { board, userId: uid, score });
  };
  add("stage", p.game.cleared);
  add("wins", p.wins);
  if (p.game.endless.week === weekOf(Date.now() / 1000)) add("endless", p.game.endless.best);
  add("coins", p.coinsEarned);
  for (const [k, ms] of Object.entries(p.best)) add(`fast-${k.toLowerCase()}`, ms as number);
  stats.set(uid, { userId: uid, values: { stage: p.game.cleared, stars: starCount(p.game), runs: p.runs, wins: p.wins, coins_earned: p.coinsEarned } });
  void award(uid, p);
}

const DEFINITIONS = [
  { key: "stage", label: "Highest Stage", type: "number", sortOrder: 0 },
  { key: "stars", label: "Stars", type: "number", sortOrder: 4 },
  { key: "wins", label: "Stages Finished", type: "number", sortOrder: 1 },
  { key: "runs", label: "Runs", type: "number", sortOrder: 2 },
  { key: "coins_earned", label: "Coins Earned", type: "currency", sortOrder: 3 },
];

export async function flush(): Promise<void> {
  if (!hosted) return;
  const s = [...scores.values()];
  const st = [...stats.values()];
  scores.clear();
  stats.clear();
  for (let i = 0; i < s.length; i += 200) await call(`/v1/leaderboards/hosted/${GAME_ID}/report`, { body: { boards: BOARDS, scores: s.slice(i, i + 200) } });
  for (let i = 0; i < st.length; i += 200) {
    const r = await call(`/v1/games/${GAME_ID}/stats`, { body: { definitions: DEFINITIONS, players: st.slice(i, i + 200) } });
    if (r) console.log("[boxity] stats", JSON.stringify(r));
  }
}

const ribbons = new Map<string, Set<string>>(); // uid -> keys already won
// Asked once per join, for everyone: it is also how Boxity counts who played.
export async function loadRibbons(uid: string, p: Profile): Promise<void> {
  if (!hosted || !realId(uid)) return;
  const r = await call(`/v1/game-badges/hosted/${GAME_ID}/owned`, { body: { userIds: [uid] } });
  if (!r) return;
  ribbons.set(uid, new Set(r.owned?.[bareId(uid)] ?? r.owned?.[uid] ?? []));
  await award(uid, p);
}
export const forgetRibbons = (uid: string): void => {
  ribbons.delete(uid);
};

async function award(uid: string, p: Profile) {
  const own = ribbons.get(uid);
  if (!own) return;
  const won = BADGES.filter((b) => !own.has(b.key) && statOf(p, b.when.stat) >= b.when.min);
  if (!won.length) return;
  for (const b of won) own.add(b.key);
  const r = await call(`/v1/game-badges/hosted/${GAME_ID}/award`, { body: { awards: won.map((b) => ({ userId: uid, key: b.key })) } });
  if (!r) for (const b of won) own.delete(b.key); // try again on the next report
}

// --- Start-up ---------------------------------------------------------------------------------------------
export async function installBoxity(): Promise<void> {
  if (!hosted) return console.log("[boxity] not on Boxity hosting: reports are off");
  const gameSlug = GAME_SLUG;
  setInterval(() => void poll(), 60_000).unref();
  setInterval(() => void flush(), 60_000).unref();
  // Each is told once; one that fails is told again every 30 s until it is heard.
  const tell = async (path: string, body: object): Promise<void> => {
    if (!(await call(path, { body })) && !refused.has(path)) setTimeout(() => void tell(path, body), 30_000).unref();
  };
  await Promise.all([
    tell(`/v1/game-events/hosted/${GAME_ID}/declare`, { gameSlug, knobs: KNOBS }),
    tell(`/v1/game-badges/hosted/${GAME_ID}/declare`, { gameSlug, badges: BADGES.map(({ when, ...b }): object => b) }),
    tell(`/v1/video-rewards/hosted/${GAME_ID}/declare`, { gameSlug, revive: true, items: VIDEO_ITEMS.map(({ give, ...v }): object => v) }),
  ]);
  await poll();
}
