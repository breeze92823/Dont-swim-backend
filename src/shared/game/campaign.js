// The campaign's rules over a player's saved profile: what a stage pays, gates, stars, upgrades and
// gear. Pure functions; the server runs them for real.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { sanitizeDaily } from './daily.js'
import { CHEST_LOOT, DOOR_PAY, DOUBLE_COINS, GATES, GEAR, INCOME, MEDIC, MEDIC_MAX, STAGE_PAY, UPGRADES, UPGRADE_GROWTH, UPGRADE_LEVELS } from '../economy.js'

export const LAST_STAGE = 20
export const UPGRADES_PER = Object.fromEntries(Object.entries(UPGRADES).map(([id, u]) => [id, u.per]))
export const ROUTES = ['safe', 'normal', 'risky', 'hidden']
// Three more stars for every stage, for how it was done and not where: never caught on the way
// through, faster than par, and in the dark (from a Lights Out door).
export const FEATS = ['clean', 'swift', 'dark']
export const STARS = [...ROUTES, ...FEATS]
export const PAR_SPEED = 2.45 // m of hall a second, from the first shore to the exit
// s for the fast star: the way itself, and a while for every lock.
export const parOf = (course) => course.hall.length / PAR_SPEED + (course.locks?.slots.length ?? 0) * 18
export const starsOf = (stage) => STARS.filter((s) => s !== 'hidden' || stage >= 5)
const MAX = 1e9
const int = (v, max = MAX) => (Number.isFinite(v) ? Math.min(max, Math.max(0, Math.floor(v))) : 0)

// Saved as profile.game
export const newGame = () => ({
  highest: 1, // the furthest stage whose door is open
  cleared: 0, // the furthest stage finished
  stars: {}, // stage -> routes finished
  best: {}, // stage -> ms
  gates: {}, // stage -> Coins paid toward its door
  up: {}, // upgrade -> level
  gear: {}, // id -> count, or 1 for things that are owned
  double: 0, // s of play left with 2x Coins
  chests: [], // stages whose chest has been opened since they were last finished
  endless: { week: 0, best: 0, ever: 0 }, // halls in a row, this week and ever
  found: [], // stages whose hidden thing has been found
  daily: { day: 0, list: [], grand: false }, // see daily.js
  days: { day: 0, count: 0 }, // the daily streak
  seen: 0, // ms, the last time they were in a game: the pump works from there
})
export function sanitizeGame(raw) {
  const g = newGame()
  if (!raw || typeof raw !== 'object') return g
  g.highest = Math.max(1, int(raw.highest, LAST_STAGE))
  g.cleared = int(raw.cleared, LAST_STAGE)
  for (let s = 1; s <= LAST_STAGE; s++) {
    const r = Array.isArray(raw.stars?.[s]) ? STARS.filter((x) => raw.stars[s].includes(x)) : []
    if (r.length) g.stars[s] = r
    if (int(raw.best?.[s])) g.best[s] = int(raw.best[s])
    if (GATES[s] && int(raw.gates?.[s])) g.gates[s] = int(raw.gates[s], GATES[s])
  }
  for (const id in UPGRADES) if (int(raw.up?.[id])) g.up[id] = int(raw.up[id], UPGRADE_LEVELS)
  for (const id in GEAR) if (int(raw.gear?.[id])) g.gear[id] = int(raw.gear[id], GEAR[id].most ?? 1)
  // A gate that costs nothing any more opens for whoever stood before it.
  while (g.highest < LAST_STAGE && g.cleared >= g.highest && !gateLeft(g, g.highest)) g.highest++
  g.double = int(raw.double, 24 * 3600)
  g.chests = [...new Set(Array.isArray(raw.chests) ? raw.chests : [])].filter((s) => Number.isInteger(s) && s > 0 && s <= LAST_STAGE)
  g.endless = { week: int(raw.endless?.week), best: int(raw.endless?.best, 9999), ever: int(raw.endless?.ever, 9999) }
  g.found = [...new Set(Array.isArray(raw.found) ? raw.found : [])].filter((s) => Number.isInteger(s) && s > 0 && s <= LAST_STAGE)
  g.daily = sanitizeDaily(raw.daily)
  g.days = { day: int(raw.days?.day), count: int(raw.days?.count, 9999) }
  g.seen = int(raw.seen, 1e15)
  return g
}

export const incomeAt = (stage) => INCOME.start * INCOME.growth ** (stage - 1)
export const starCount = (g) => Object.values(g.stars).reduce((n, r) => n + r.length, 0)
export const upgradePrice = (id, level) => Math.round((UPGRADES[id].price * UPGRADE_GROWTH ** level) / 5) * 5
export const doublePrice = (g) => Math.max(DOUBLE_COINS.least, Math.round((DOUBLE_COINS.income * incomeAt(g.highest)) / 10) * 10)
export const gateLeft = (g, stage) => Math.max(0, (GATES[stage] ?? 0) - (g.gates[stage] ?? 0))
export const doorPay = (level, lightsOut) => DOOR_PAY[lightsOut ? 'lightsOut' : 'normal'][level] ?? 1

// What the player's own things do to them in a run.
export function perks(p) {
  const g = p.game
  const up = (id) => (g.up[id] ?? 0) * UPGRADES[id].per
  const wear = p.wear
  return {
    swim: 1 + up('swim'),
    stamina: (1 + up('stamina')) * (wear === 'floatie' ? 1.8 : 1),
    air: (1 + up('air')) * (wear === 'snorkel' ? 1.6 : 1),
    quiet: 1 - up('quiet'),
    doubleJump: !!g.gear.doubleJump,
    hook: !!g.gear.hook,
    jetpack: !!g.gear.jetpack,
    goggles: wear === 'goggles',
    light: p.hand === 'flashlight',
    flare: p.hand === 'flare', // starts every life with one, dark or not
    snorkel: wear === 'snorkel',
    noodle: p.hand === 'noodle',
    launcher: p.hand === 'launcher',
  }
}

// report: { stage, halls, routes, clean, par (s), time (s), real, streak, level, lightsOut }. earn: rules.earn.
export function finishStage(p, r, earn, eventMult = 1) {
  const g = p.game
  if (!r.real || r.stage > g.highest || r.stage < 1 || r.stage > LAST_STAGE) return { ok: false, error: 'time' }
  const had = g.stars[r.stage] ?? []
  const feats = [r.clean && 'clean', r.par && r.time <= r.par && 'swift', r.lightsOut && 'dark'].filter(Boolean)
  const freshRoutes = r.routes.filter((x) => ROUTES.includes(x) && !had.includes(x))
  const freshFeats = feats.filter((x) => !had.includes(x))
  const fresh = [...freshRoutes, ...freshFeats]
  const base = incomeAt(r.stage) * STAGE_PAY.minutes * r.halls * doorPay(r.level, r.lightsOut)
  const brave = r.routes.includes('risky') || r.routes.includes('hidden') ? STAGE_PAY.risky : 1
  const streak = 1 + Math.min(STAGE_PAY.streakMost, Math.max(0, r.streak - 1) * STAGE_PAY.streak)
  const mine = (1 + (g.up.coins ?? 0) * UPGRADES.coins.per) * (g.double > 0 ? 2 : 1)
  const coins = earn(p, (base * (brave * streak + freshRoutes.length * STAGE_PAY.star + freshFeats.length * STAGE_PAY.feat) + incomeAt(r.stage) * STAGE_PAY.coin * (r.found ?? 0) * doorPay(r.level, r.lightsOut)) * mine, eventMult)
  g.stars[r.stage] = [...had, ...fresh]
  g.chests = g.chests.filter((s) => s !== r.stage)
  const ms = Math.round(r.time * 1000)
  const record = !g.best[r.stage] || ms < g.best[r.stage]
  if (record) g.best[r.stage] = ms
  g.cleared = Math.max(g.cleared, r.stage)
  // The "fastest" boards: Stage 1, by the door it was entered through.
  if (r.stage === 1) {
    const key = `${r.lightsOut ? 'lightsOut' : 'normal'}-${r.level}`
    if (!p.best[key] || ms < p.best[key]) p.best[key] = ms
  }
  if (!gateLeft(g, r.stage) && r.stage < LAST_STAGE) g.highest = Math.max(g.highest, r.stage + 1)
  p.wins = Math.min(MAX, p.wins + 1)
  return { ok: true, coins, fresh, record, stars: g.stars[r.stage] }
}

// One more hall of the endless ones. r: { week, halls: how many in a row now, real, level, lightsOut }
export function finishEndless(p, r, earn, eventMult = 1) {
  const e = p.game.endless
  if (!r.real) return { ok: false, error: 'time' }
  if (e.week !== r.week) Object.assign(e, { week: r.week, best: 0 })
  const record = r.halls > e.best
  e.best = Math.max(e.best, r.halls)
  e.ever = Math.max(e.ever, r.halls)
  const coins = earn(p, incomeAt(LAST_STAGE) * 0.45 * doorPay(r.level, r.lightsOut) * (1 + Math.min(0.5, r.halls * 0.03)) * (p.game.double > 0 ? 2 : 1), eventMult)
  return { ok: true, coins, halls: r.halls, best: e.best, record }
}

const fail = (error) => ({ ok: false, error })
// Pays what the player can toward the door behind a stage.
export function payGate(p, stage) {
  const g = p.game
  if (g.cleared < stage) return fail('locked')
  const left = gateLeft(g, stage)
  const pay = Math.min(left, p.coins)
  if (left && !pay) return fail('coins')
  p.coins -= pay
  if (pay) g.gates[stage] = (g.gates[stage] ?? 0) + pay
  const open = !gateLeft(g, stage)
  if (open) g.highest = Math.max(g.highest, Math.min(LAST_STAGE, stage + 1))
  return { ok: true, paid: pay, left: left - pay, open }
}
export function upgrade(p, id) {
  if (!Object.prototype.hasOwnProperty.call(UPGRADES, id)) return fail('unknown')
  const level = p.game.up[id] ?? 0
  if (level >= UPGRADE_LEVELS) return fail('owned')
  const price = upgradePrice(id, level)
  if (p.coins < price) return fail('coins')
  p.coins -= price
  p.game.up[id] = level + 1
  return { ok: true, id, level: level + 1 }
}
export function buyGear(p, id) {
  const g = p.game
  if (id === 'double') {
    const price = doublePrice(g)
    if (p.coins < price) return fail('coins')
    if (g.double > 6 * 3600) return fail('full')
    p.coins -= price
    g.double += DOUBLE_COINS.minutes * 60
    return { ok: true, id }
  }
  if (!Object.prototype.hasOwnProperty.call(GEAR, id)) return fail('unknown')
  const it = GEAR[id]
  const have = g.gear[id] ?? 0
  if (it.use === 'own' && have) return fail('owned')
  if (it.use === 'stack' && have + it.give > it.most) return fail('full')
  if (p.coins < it.price) return fail('coins')
  p.coins -= it.price
  g.gear[id] = it.use === 'own' ? 1 : have + it.give
  return { ok: true, id }
}
// Uses up something that is counted: a gear id or a medic id.
export function spend(p, id, qty = 1) {
  const from = MEDIC[id] ? p.medic : GEAR[id]?.use === 'stack' ? p.game.gear : null
  if (!from || (from[id] ?? 0) < qty) return fail('none')
  from[id] -= qty
  if (!from[id]) delete from[id]
  return { ok: true, id }
}
export function openChest(p, stage, earn, rand = Math.random, eventMult = 1, again = false) {
  if (p.game.chests.includes(stage) !== again) return { ok: false, error: again ? 'locked' : 'owned' }
  if (!again) p.game.chests.push(stage)
  let r = rand() * 100
  const it = CHEST_LOOT.find((d) => (r -= d.chance) < 0) ?? CHEST_LOOT[0]
  if (it.id === 'coins') return { ok: true, got: { id: 'coins', qty: earn(p, incomeAt(stage) * (0.8 + rand() * 1.4), eventMult), chance: it.chance, name: it.name } }
  if (MEDIC[it.id]) p.medic[it.id] = Math.min(MEDIC_MAX, (p.medic[it.id] ?? 0) + it.qty)
  else if (GEAR[it.id]) p.game.gear[it.id] = Math.min(GEAR[it.id].most, (p.game.gear[it.id] ?? 0) + it.qty)
  return { ok: true, got: { id: it.id, qty: it.qty ?? 1, chance: it.chance, name: it.name } }
}
// Seconds of play use up 2x Coins.
export function playFor(p, seconds) {
  if (p.game.double) p.game.double = Math.max(0, p.game.double - int(seconds))
  return { ok: true }
}
