// The hub's rules as pure functions over a player's profile. The server runs them for real; the
// client only runs them itself when it has no server at all (local development, offline).
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { GEAR, CRATES, EQUIPMENT, FREE_GIFT, MATCH_REWARDS, MEDIC, MEDIC_MAX, MONSTER_GAME, SKINS, UNLOCKS, VIDEO_ITEMS } from './economy.js'
import { newGame, sanitizeGame, starCount } from './game/campaign.js'

export const FAST_KEYS = ['normal-easy', 'normal-medium', 'normal-hard', 'lightsOut-easy', 'lightsOut-medium', 'lightsOut-hard']
const MAX = 1e9

export const newProfile = () => ({
  coins: 0,
  coinsEarned: 0, // lifetime, for the board
  wins: 0,
  runs: 0,
  guided: false, // has joined a party once: no more arrow trail
  medic: {}, // id -> count
  equipment: [], // owned ids
  hand: '',
  wear: '',
  skins: [],
  skin: '',
  giftAt: 0, // epoch ms the next Free Gift is ready (0 = now)
  gifts: 0,
  best: {}, // FAST_KEYS -> ms
  videos: {}, // VIDEO_ITEMS id -> videos watched so far
  game: newGame(), // the campaign: see game/campaign.js
})

const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k)
const int = (v, max = MAX) => (Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0)

// A stored (or forged) document -> a profile that is safe to play with.
export function sanitizeProfile(raw) {
  const p = newProfile()
  if (!raw || typeof raw !== 'object') return p
  for (const k of ['coins', 'coinsEarned', 'wins', 'runs', 'gifts']) p[k] = int(raw[k])
  p.giftAt = int(raw.giftAt, 1e14)
  p.guided = raw.guided === true
  for (const id in MEDIC) if (int(raw.medic?.[id])) p.medic[id] = int(raw.medic[id], MEDIC_MAX)
  p.equipment = [...new Set(Array.isArray(raw.equipment) ? raw.equipment : [])].filter((id) => has(EQUIPMENT, id))
  p.skins = [...new Set(Array.isArray(raw.skins) ? raw.skins : [])].filter((id) => has(SKINS, id))
  for (const slot of ['hand', 'wear']) if (p.equipment.includes(raw[slot]) && EQUIPMENT[raw[slot]].slot === slot) p[slot] = raw[slot]
  if (p.skins.includes(raw.skin)) p.skin = raw.skin
  for (const k of FAST_KEYS) if (int(raw.best?.[k])) p.best[k] = int(raw.best[k])
  for (const v of VIDEO_ITEMS) if (int(raw.videos?.[v.id])) p.videos[v.id] = int(raw.videos[v.id], 20)
  p.game = sanitizeGame(raw.game)
  return p
}

export const boostOf = (p) => (has(SKINS, p.skin) ? SKINS[p.skin].boost : 0)
export const winsNeeded = (door) => UNLOCKS[door.mode][door.difficulty]
export const isUnlocked = (p, door) => p.wins >= winsNeeded(door)

// The one place Coins are added. `eventMult` is the live Boxity event knob.
export function earn(p, base, eventMult = 1) {
  const n = int(base * (1 + boostOf(p)) * eventMult)
  p.coins = Math.min(MAX, p.coins + n)
  p.coinsEarned = Math.min(MAX, p.coinsEarned + n)
  return n
}

const fail = (error) => ({ ok: false, error })
const spend = (p, price) => p.coins >= price && ((p.coins -= price), true)

// Numbers about a player that ribbons and boards ask for.
export const statOf = (p, stat) => ({ stage: p.game.cleared, stars: starCount(p.game), found: p.game.found.length, endless: p.game.endless.ever })[stat] ?? p[stat] ?? 0

export function owns(p, kind, id) {
  return kind === 'equipment' ? p.equipment.includes(id) : kind === 'skin' ? p.skins.includes(id) : false
}

function grant(p, drop, eventMult) {
  const { kind, id } = drop
  if (kind === 'coins') return { kind, qty: earn(p, drop.qty, eventMult) }
  if (kind === 'medic') {
    p.medic[id] = Math.min(MEDIC_MAX, (p.medic[id] || 0) + (drop.qty || 1))
    return { kind, id, qty: drop.qty || 1 }
  }
  if (kind === 'gear') {
    p.game.gear[id] = Math.min(GEAR[id].most, (p.game.gear[id] ?? 0) + (drop.qty || 1))
    return { kind, id, qty: drop.qty || 1 }
  }
  if (owns(p, kind, id)) {
    p.coins = Math.min(MAX, p.coins + (drop.dupe || 0))
    return { kind, id, dupe: drop.dupe || 0 }
  }
  if (kind === 'equipment') {
    p.equipment.push(id)
    if (!p[EQUIPMENT[id].slot]) p[EQUIPMENT[id].slot] = id
  } else {
    p.skins.push(id)
    if (!p.skin || SKINS[id].boost > boostOf(p)) p.skin = id
  }
  return { kind, id }
}

export function roll(drops, rand = Math.random) {
  let r = rand() * drops.reduce((sum, d) => sum + d.chance, 0)
  for (const d of drops) if ((r -= d.chance) < 0) return d
  return drops[drops.length - 1]
}

export function buy(p, kind, id) {
  const list = { medic: MEDIC, equipment: EQUIPMENT, skin: SKINS }[kind]
  if (!list || !has(list, id)) return fail('unknown')
  const { price } = list[id]
  if (!price) return fail('crateOnly')
  if (owns(p, kind, id)) return fail('owned')
  if (kind === 'medic' && (p.medic[id] || 0) >= MEDIC_MAX) return fail('full')
  if (!spend(p, price)) return fail('coins')
  return { ok: true, got: grant(p, { kind, id }) }
}

// Equips an owned item; equipping what is already on takes it off.
export function equip(p, kind, id) {
  if (!owns(p, kind, id)) return fail('notOwned')
  const slot = kind === 'skin' ? 'skin' : EQUIPMENT[id].slot
  p[slot] = p[slot] === id ? '' : id
  return { ok: true }
}

export function openCrate(p, id, rand = Math.random) {
  if (!has(CRATES, id)) return fail('unknown')
  if (!spend(p, CRATES[id].price)) return fail('coins')
  return { ok: true, crate: id, got: grant(p, roll(CRATES[id].drops, rand)) }
}

// The Limited Crate's current season: its id and when it ends.
export function limitedSeason(now = Date.now()) {
  const { seasonDays, seasonEpoch } = CRATES.limited
  const len = seasonDays * 86400000
  const n = Math.floor((now - seasonEpoch) / len)
  return { id: n, endsAt: seasonEpoch + (n + 1) * len }
}

export function claimGift(p, now = Date.now(), rand = Math.random, eventMult = 1) {
  if (now < p.giftAt) return fail('wait')
  const first = p.gifts === 0
  const d = first ? { kind: 'coins', min: FREE_GIFT.first, max: FREE_GIFT.first } : roll(FREE_GIFT.drops, rand)
  const got = grant(p, d.kind === 'coins' ? { kind: 'coins', qty: d.min + Math.floor(rand() * (d.max - d.min + 1)) } : d, eventMult)
  p.gifts++
  p.giftAt = now + FREE_GIFT.cooldownMs
  return { ok: true, got }
}

export function payMonster(p) {
  return spend(p, MONSTER_GAME.price) ? { ok: true } : fail('coins')
}

// One finished match -> the profile. `match` is what the server started, `r` what is reported:
// { result: 'win' | 'lose' | 'quit', coinsEarned, time (s) }. Everything is bounded by economy.js.
export function finishMatch(p, match, r, eventMult = 1) {
  const spec = MATCH_REWARDS[match.lightsOut ? 'lightsOut' : 'normal'][match.difficulty]
  const time = Number.isFinite(r?.time) ? Math.max(0, r.time) : 0
  const won = r?.result === 'win' && time >= spec.minTime
  // A campaign run was paid stage by stage: only count it.
  if (r?.result === 'done') return ((p.runs = Math.min(MAX, p.runs + 1)), { ok: true, won: false, coins: 0 })
  if (r?.result !== 'win' && r?.result !== 'lose') return { ok: true, won: false, coins: 0 }
  p.runs++
  const coins = earn(p, int(r.coinsEarned, spec.maxCoins), eventMult)
  if (won) {
    p.wins++
    if (match.mode !== 'monster') {
      const key = `${match.lightsOut ? 'lightsOut' : 'normal'}-${match.difficulty}`
      const ms = Math.round(time * 1000)
      if (!p.best[key] || ms < p.best[key]) p.best[key] = ms
    }
  }
  return { ok: true, won, coins }
}

// One verified video toward an item; gives it when enough were watched.
export function addVideo(p, id, videosNeeded) {
  const item = VIDEO_ITEMS.find((v) => v.id === id)
  if (!item) return fail('unknown')
  if (item.kind === 'permanent' && item.give.every((g) => owns(p, g.kind, g.id))) return fail('owned')
  const n = (p.videos[id] || 0) + 1
  if (n < (videosNeeded || item.videos)) {
    p.videos[id] = n
    return { ok: true, progress: n }
  }
  delete p.videos[id]
  return { ok: true, got: item.give.map((g) => grant(p, g))[0], progress: 0 }
}
