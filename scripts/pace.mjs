// How long the campaign lasts. Plays Stages 1 to 20 with the real rules and prices
// (src/shared/economy.js, game/campaign.js) for three kinds of player, and prints the time each stage
// takes until its successor opens.   node scripts/pace.mjs [--detail]
//
// Crossing times come from bots walking the real halls (test/GameStages.test.ts writes
// scripts/halls.json). How often the worm wins and how long the wheels take is set so that the first
// time through a stage takes as long as it does in scripts/hour.mjs, which plays the real game.
import { existsSync, readFileSync } from 'fs'
import { DOOR_PAY, GEAR, UNLOCKS, UPGRADES, UPGRADE_LEVELS } from '../src/shared/economy.js'
import * as c from '../src/shared/game/campaign.js'
import { earn, newProfile } from '../src/shared/rules.js'
import { STAGES, courseOf } from '../src/shared/game/stages/index.js'

const HALLS = STAGES.map((s) => s.halls.length)
const TARGET = [4, 8, 12, 18, 25, 32, 40, 48, 55, 62, 68, 74, 80, 86, 92, 98, 104, 110, 116, 120]
const LENGTH = {}
STAGES.forEach((s, i) => s.halls.forEach((_, h) => (LENGTH[`${i + 1}/${h}`] = courseOf(i + 1, h, 0).hall.length)))
const measured = existsSync(new URL('./halls.json', import.meta.url)) ? JSON.parse(readFileSync(new URL('./halls.json', import.meta.url), 'utf8')) : {}

// slow: how much longer than a bot that never stops, looks round or waits; learn: how quickly that
// goes away in a hall they know; fail: chance of being caught on the safe way through a hall of
// Stage 1; care: how much of their Coins goes into upgrades and gear while saving for a gate;
// chat: share of the time spent in menus, watching the worm, or with friends.
export const PLAYERS = {
  good: { slow: 1.45, learn: 0.6, fail: 0.02, care: 0.25, chat: 0.1, stars: 1, feats: 0.9 },
  average: { slow: 1.9, learn: 0.75, fail: 0.05, care: 0.35, chat: 0.15, stars: 0.8, feats: 0.55 },
  casual: { slow: 2.4, learn: 0.85, fail: 0.09, care: 0.45, chat: 0.2, stars: 0.5, feats: 0.25 },
}
const RISK = { safe: 1, normal: 1.15, risky: 1.35, hidden: 1.1 }
const TIME = { safe: 1.15, normal: 1, risky: 0.9, hidden: 1.1 }

function rng(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
// Seconds a bot needs for one hall by one route.
const botTime = (stage, hall, route) => measured[`${stage}/${hall}`]?.[route] ?? ((112 + stage * 7) / 3.7) * TIME[route] + 6
const routesOf = (stage) => (stage >= 5 ? c.ROUTES : c.ROUTES.slice(0, 3))

export function play(kind, seed, { boosts = false } = {}) {
  const who = PLAYERS[kind]
  const rand = rng(seed)
  const p = newProfile()
  const g = p.game
  const visits = new Map()
  let t = 0
  let streak = 0
  const rows = []
  const doorNow = () => {
    let best = ['easy', false, 0]
    for (const [mode, by] of Object.entries(DOOR_PAY)) for (const [level, pay] of Object.entries(by)) if (p.wins >= UNLOCKS[mode][level] && pay > best[2]) best = [level, mode === 'lightsOut', pay]
    // The hard doors pay more because more goes wrong; casual players stay away from the worst.
    return kind === 'casual' && best[0] === 'hard' ? ['medium', best[1], DOOR_PAY[best[1] ? 'lightsOut' : 'normal'].medium] : best
  }
  // One whole stage by one route, with everything that goes wrong. -> seconds
  function walk(stage, route, dark = false) {
    let [level, lightsOut] = doorNow()
    if (dark && p.wins >= UNLOCKS.lightsOut.easy) [level, lightsOut] = [level === 'hard' && p.wins < UNLOCKS.lightsOut.hard ? 'medium' : level, true]
    if (lightsOut && p.wins < UNLOCKS.lightsOut[level]) level = 'easy'
    let clean = true
    let clean2 = 0
    let par = 0
    const harder = { easy: 1, medium: 1.25, hard: 1.5 }[level] * (lightsOut ? 1.3 : 1)
    let s = 0
    if (!g.chests.includes(stage)) c.openChest(p, stage, earn, rand)
    for (let hall = 0; hall < HALLS[stage - 1]; hall++) {
      const key = `${stage}/${hall}/${route}`
      const n = visits.get(key) ?? 0
      visits.set(key, n + 1)
      const known = 1 + (who.slow - 1) * who.learn ** n
      const swim = 1 - (g.up.swim ?? 0) * 0.012
      // Looking for the wheels is most of it, until one knows where they can be.
      const one = (botTime(stage, hall, route) * (1.2 + 0.4 * 0.8 ** n) + 14) * known * swim * (lightsOut ? 1.08 : 1)
      // Later halls punish mistakes more often; practice and quieter strokes help.
      let fail = Math.min(0.71, who.fail * 4.6 * (1 + Math.min(stage, 9) * 0.3) * RISK[route] * harder * 0.86 ** Math.min(n, 6) * (1 - (g.up.quiet ?? 0) * 0.02))
      par += LENGTH[`${stage}/${hall}`] / c.PAR_SPEED + 54
      while (rand() < fail) {
        clean = false
        s += one * (0.25 + rand() * 0.6) + 16 // up to where it happened, the death screen, the tunnel again
        streak = rand() < 0.34 ? 0 : streak
        fail *= 0.9
      }
      s += one + 7 // and the tunnel
      clean2 += one
    }
    t += s / (1 - who.chat)
    if (g.double) c.playFor(p, s)
    const coins = Math.round(c.ROUTES.indexOf(route) >= 2 ? 11 * HALLS[stage - 1] : 0)
    c.finishStage(p, { stage, halls: HALLS[stage - 1], routes: [route], time: s, real: true, streak: ++streak, level, lightsOut, found: coins, clean, par: clean && clean2 <= par ? s + 1 : 0 }, earn)
    return s
  }
  function spend(share) {
    // What helps most for the money first; never everything while a gate is waiting.
    let budget = p.coins * share
    for (;;) {
      const offers = Object.keys(UPGRADES).filter((id) => (g.up[id] ?? 0) < UPGRADE_LEVELS).map((id) => [c.upgradePrice(id, g.up[id] ?? 0) * (id === 'coins' ? 0.7 : 1), () => c.upgrade(p, id), c.upgradePrice(id, g.up[id] ?? 0)])
      for (const id of ['hook', 'doubleJump', 'jetpack']) if (!g.gear[id]) offers.push([GEAR[id].price * 1.3, () => c.buyGear(p, id), GEAR[id].price])
      offers.sort((a, b) => a[0] - b[0])
      const pick = offers.find((o) => o[2] <= budget)
      if (!pick || !pick[1]().ok) return
      budget -= pick[2]
    }
  }
  for (let stage = 1; stage <= c.LAST_STAGE; stage++) {
    const from = t
    const routes = routesOf(stage)
    let walks = 0
    const again = (r, dark) => (walks++, walk(stage, r, dark))
    again(rand() < 0.5 ? 'safe' : 'normal') // whatever way they find first
    // New stars pay best, and most players want to see the other ways across.
    while (true) {
      const open = !c.gateLeft(g, stage)
      const have = g.stars[stage] ?? []
      const missing = routes.filter((r) => !have.includes(r))
      const feats = c.FEATS.filter((f) => !have.includes(f) && (f !== 'dark' || p.wins >= UNLOCKS.lightsOut.easy))
      if (!open) c.payGate(p, stage)
      if (!c.gateLeft(g, stage)) {
        const more = missing.length ? rand() < who.stars * (missing[0] === 'hidden' ? 0.6 : 1) : feats.length && walks < 12 && rand() < who.feats
        if (!more) break
        again(missing[0] ?? (rand() < 0.6 ? 'normal' : 'safe'), feats.includes('dark') && !missing.length)
        spend(0.6)
        continue
      }
      // Still short of Coins: what pays best is what they have not done yet.
      if (missing.length) again(missing[0])
      else if (feats.length && walks < 14 && rand() < 0.5 + who.feats * 0.5) again(rand() < 0.6 ? 'normal' : 'safe', feats.includes('dark'))
      else again(rand() < (kind === 'good' ? 0.6 : 0.35) ? 'risky' : 'normal')
      spend(who.care * 0.4)
      if (boosts && !g.double && p.coins > c.doublePrice(g) * 2) c.buyGear(p, 'double')
      if (walks > 200) throw new Error(`stuck at the gate of stage ${stage}`)
    }
    rows.push({ stage, minutes: (t - from) / 60, walks })
    if (stage < 20) g.highest = Math.max(g.highest, stage + 1)
  }
  return { rows, hours: t / 3600, profile: p }
}

const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length
export function report(runs = 60) {
  const out = {}
  for (const kind in PLAYERS) {
    const all = Array.from({ length: runs }, (_, i) => play(kind, i * 7919 + 13))
    out[kind] = { hours: mean(all.map((r) => r.hours)), stages: TARGET.map((_, i) => ({ minutes: mean(all.map((r) => r.rows[i].minutes)), walks: mean(all.map((r) => r.rows[i].walks)) })), income: mean(all.map((r) => r.profile.coinsEarned / (r.hours * 60))) }
  }
  out.boosted = mean(Array.from({ length: runs }, (_, i) => play('average', i * 7919 + 13, { boosts: true }).hours))
  return out
}
if (process.argv[1]?.endsWith('pace.mjs')) {
  const r = report()
  console.log('Stage | goal | ' + Object.keys(PLAYERS).map((k) => `${k.padEnd(16)}`).join('| ') + '  (minutes, times walked)')
  TARGET.forEach((goal, i) => console.log(`${String(i + 1).padStart(5)} | ${String(goal).padStart(4)} | ` + Object.keys(PLAYERS).map((k) => `${r[k].stages[i].minutes.toFixed(0).padStart(5)}  x${r[k].stages[i].walks.toFixed(1).padEnd(8)}`).join('| ')))
  console.log('Coins a minute, all told: ' + Object.keys(PLAYERS).map((k) => `${k} ${r[k].income.toFixed(0)}`).join('   '))
  console.log(`Hours: ` + Object.keys(PLAYERS).map((k) => `${k} ${r[k].hours.toFixed(1)}`).join('   ') + `   average with 2x Coins ${r.boosted.toFixed(1)}`)
}
