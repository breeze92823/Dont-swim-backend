// Reasons to come back: daily quests, the Drain Pump that works while you are away, a daily streak,
// and things to find. Pure functions over the saved profile; the server gives the time and the luck,
// so nothing here can be repeated by reloading. Days are UTC.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { GEAR, MEDIC, MEDIC_MAX } from '../economy.js'
import { LAST_STAGE, UPGRADES_PER, incomeAt, starsOf } from './campaign.js'

const NEAR = 3 // the furthest stage a quest asks for
export const dayOf = (now) => Math.floor(now / 86400000)
const pickOne = (list, rand) => list[Math.floor(rand() * list.length)]

// What a quest counts. make(g) -> how much is asked, or 0 when it does not suit the player yet.
export const QUESTS = {
  stages: { text: (n) => `Finish ${n} ${n === 1 ? 'stage' : 'stages'}`, make: (g) => (g.highest > 8 ? 2 : 3) },
  risky: { text: () => 'Cross by the risky way', make: () => 1 },
  clean: { text: () => 'Finish a stage without being caught', make: () => 1 },
  star: { text: () => 'Earn a new star', make: (g) => (Array.from({ length: g.highest }, (_, i) => i + 1).some((s) => starsOf(s).some((x) => !(g.stars[s] ?? []).includes(x))) ? 1 : 0) },
  dark: { text: () => 'Finish a stage in the dark', make: (g) => (g.highest > 3 ? 1 : 0) },
  coins: { text: (n) => `Pick up ${n} floating Coins`, make: () => 15 },
  pebbles: { text: (n) => `Throw ${n} pebbles into the water`, make: () => 6 },
  swim: { text: (n) => `Swim ${n} m`, make: () => 150 },
  dive: { text: (n) => `Spend ${n} s under water`, make: () => 25 },
  chest: { text: () => 'Open a chest', make: () => 1 },
  // Every run starts at Stage 1, so never one that is hours away.
  newest: { text: (n, g) => `Finish Stage ${Math.min(NEAR, g.highest)}`, make: (g) => (g.highest > 1 ? 1 : 0) },
}
export const QUEST_PAY = { each: 5, grand: 14 } // minutes of the player's income
const PRIZES = [['medic', 'medkit'], ['medic', 'lifebuoy'], ['gear', 'extraFlare', 2], ['gear', 'powerPush', 5], ['medic', 'energy', 2]]

export const newDaily = () => ({ day: 0, list: [], grand: false })
export function sanitizeDaily(raw) {
  const d = newDaily()
  if (!raw || !Number.isInteger(raw.day) || !Array.isArray(raw.list)) return d
  d.day = raw.day
  d.list = raw.list.filter((q) => QUESTS[q?.id] && Number.isFinite(q.goal) && q.goal > 0).slice(0, 3).map((q) => ({ id: q.id, goal: Math.floor(q.goal), n: Math.max(0, Math.min(Number(q.n) || 0, q.goal)), stage: Number.isInteger(q.stage) ? q.stage : 0, paid: !!q.paid }))
  d.grand = !!raw.grand
  return d
}
export const todays = (g, now) => (g.daily.day === dayOf(now) && g.daily.list.length ? g.daily : null)

// The lever. Once a day.
export function roll(p, now, rand) {
  const g = p.game
  if (todays(g, now)) return { ok: false, error: 'rolled' }
  const fits = Object.keys(QUESTS).filter((id) => QUESTS[id].make(g) > 0)
  const list = []
  while (list.length < 3 && fits.length) {
    const id = fits.splice(Math.floor(rand() * fits.length), 1)[0]
    list.push({ id, goal: QUESTS[id].make(g), n: 0, stage: id === 'newest' ? Math.min(NEAR, g.highest) : 0, paid: false })
  }
  g.daily = { day: dayOf(now), list, grand: false }
  return { ok: true, list }
}
// what: { swim: 12.5, stages: 1, ... } happened. -> quests finished by it (paid at once)
export function count(p, what, now, earn, rand = Math.random, eventMult = 1) {
  const d = todays(p.game, now)
  const done = []
  if (!d) return { ok: true, done, moved: false }
  let moved = false
  for (const q of d.list) {
    if (q.paid) continue
    const add = q.id === 'newest' ? (what.finished === q.stage ? 1 : 0) : what[q.id] ?? 0
    if (!add) continue
    moved = true
    q.n = Math.min(q.goal, q.n + add)
    if (q.n < q.goal) continue
    q.paid = true
    done.push({ id: q.id, coins: earn(p, incomeAt(p.game.highest) * QUEST_PAY.each, eventMult) })
  }
  let grand = null
  if (!d.grand && d.list.length === 3 && d.list.every((q) => q.paid)) {
    d.grand = true
    const [kind, id, qty = 1] = pickOne(PRIZES, rand)
    if (kind === 'medic') p.medic[id] = Math.min(MEDIC_MAX, (p.medic[id] ?? 0) + qty)
    else p.game.gear[id] = Math.min(GEAR[id].most, (p.game.gear[id] ?? 0) + qty)
    grand = { coins: earn(p, incomeAt(p.game.highest) * QUEST_PAY.grand, eventMult), id, qty, name: (kind === 'medic' ? MEDIC[id] : GEAR[id]).name }
  }
  return { ok: true, done, grand, moved }
}

// --- The Drain Pump -------------------------------------------------------------------------------
export const PUMP = { share: 0.15, hours: 8, hoursPer: 0.4, least: 10 * 60 } // of normal income; h; h more a level; s away before it is worth a word
export const pumpHours = (g) => PUMP.hours + (g.up.pump ?? 0) * PUMP.hoursPer
export const pumpRate = (g) => incomeAt(g.highest) * PUMP.share * (1 + (g.up.pump ?? 0) * UPGRADES_PER.pump) // Coins a minute
export function pumped(g, now) {
  if (!g.seen || now <= g.seen) return 0
  const s = Math.min((now - g.seen) / 1000, pumpHours(g) * 3600)
  return s < PUMP.least ? 0 : Math.floor((pumpRate(g) * s) / 60)
}
// --- The streak -----------------------------------------------------------------------------------
export function streakNext(g, now) {
  const today = dayOf(now)
  if (g.days.day >= today) return null // already had today's
  const missed = g.days.day ? today - g.days.day - 1 : 0
  return Math.max(0, g.days.count - missed) + 1
}
export const streakPay = (n) => 3 + Math.min(12, n) // minutes of income
// Everything that waits for somebody who comes in: today's gift and what the pump brought up.
export function welcome(p, now, earn, eventMult = 1) {
  const g = p.game
  const away = g.seen ? Math.max(0, now - g.seen) : 0
  const water = pumped(g, now)
  const n = streakNext(g, now)
  g.seen = now
  if (!water && !n) return { ok: true, quiet: true }
  const r = { ok: true, away, pump: water ? earn(p, water, 1) : 0 }
  if (n) {
    g.days = { day: dayOf(now), count: n }
    r.day = n
    r.gift = earn(p, incomeAt(g.highest) * streakPay(n), eventMult)
    if (n % 7 === 0) {
      p.medic.lifebuoy = Math.min(MEDIC_MAX, (p.medic.lifebuoy ?? 0) + 1)
      r.extra = 'lifebuoy'
    }
  }
  return r
}

// --- Things that were left down here: one in every stage --------------------------------------------
export const FINDS = [
  ['A brass plate', 'POOL No. 1. Opened by the mayor. "The water comes from below, and it is always warm."'],
  ['A wet ticket', 'Admit one swimmer. Somebody has written on the back: count us when we leave.'],
  ['A lifeguard\'s whistle', 'It still works. Something far away answers it.'],
  ['A tile with a bite in it', 'The edge is smooth. Whatever did this has very many, very small teeth.'],
  ['A rubber duck', 'Number 001 on the bottom. It was found going against the current.'],
  ['A plumber\'s notebook', '"There is no drain on the plans. There is a drain."'],
  ['A child\'s goggles', 'A name inside: PIP. Dry, although nothing else is.'],
  ['A cracked lantern', '"Day 3 in the fog. We follow the bells. We did not hang any bells."'],
  ['A key without teeth', 'Fits every valve. Somebody wanted the water high.'],
  ['A photograph', 'The opening day. Sixty people by the water. One very long shadow.'],
  ['A burned glove', '"The steam is how it breathes. Wait for it to breathe out."'],
  ['A diving helmet', 'The twin of the keeper\'s. The glass is broken from the inside.'],
  ['Half a bridge plan', '"Build it again." "Again." "Again."'],
  ['A fuse', 'Not burnt out. Taken out.'],
  ['A ball of string', 'It leads into the maze and is tied to nothing.'],
  ['A water gauge', 'The needle has been past FULL for a hundred years.'],
  ['A piece of shell', 'Pink inside, and warm. It was not a chicken.'],
  ['A sign', 'QUIET PLEASE. Somebody has crossed out PLEASE.'],
  ['A letter', '"Dear Pip, it does not want to eat us. It wants us to stay out of its bed."'],
  ['A small round light', 'The keeper turns the helmet away. "So you found it. Then go home, Pip."'],
]
export const FIND_PAY = 6 // minutes of income
// Where the one in this stage lies (one hall of it only), or null.
export function findIn(course) {
  if (course.stage > LAST_STAGE || course.index !== (course.stage * 7) % course.of) return null
  const hidden = course.platforms.filter((p) => p.lane === 'hidden' && !p.move && !p.snap && !p.sink && !p.pipe)
  if (hidden.length) {
    const p = hidden[Math.floor(hidden.length / 2)]
    return { x: p.x, y: (p.y ?? 0.7) + 0.7, z: p.z }
  }
  // The early stages, and the maze: the far corner of a floor nobody has to visit.
  const p = course.platforms.filter((q) => !q.move && !q.snap && !q.sink && !q.thin && !q.step && !q.high && q.id !== 'shore' && q.id !== 'far').sort((a, b) => Math.abs(b.x) + b.w / 2 - Math.abs(a.x) - a.w / 2)[0]
  const s = Math.sign(p.x) || 1
  return { x: p.x + s * (p.w / 2 - 0.7), y: (p.y ?? 0.7) + 0.7, z: p.z - p.d / 2 + 0.8 }
}
export function find(p, stage, earn, eventMult = 1) {
  if (p.game.found.includes(stage) || stage < 1 || stage > LAST_STAGE) return { ok: false, error: 'owned' }
  p.game.found.push(stage)
  return { ok: true, stage, coins: earn(p, incomeAt(stage) * FIND_PAY, eventMult) }
}
