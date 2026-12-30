// The campaign. A stage is a name, one new idea, and one or more halls built from recipes. Every hall
// of every variant is walked by a bot on every route in test/GameStages.test.ts: "tested layouts".
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { makeHall, paintArrows, random } from '../gen.js'
import * as T from '../twists.js'
import { LOCKS, lockPlaces } from '../locks.js'
import { maze } from './maze.js'
import { basin } from './stage1.js'
import { movingFloors } from './stage2.js'

export const VARIANTS = 3 // layouts per hall; the server picks one for each run

// A hall: its length, how much is painted on its floors, and what happens to it.
// From Stage 4 on they grow, up to 260 m.
const grown = (length) => Math.min(260, 128 + (length - 128) * 2)
const hall = (stage, index, length, arrows, twist, o = {}) => (v) => {
  const seed = stage * 1000 + index * 100 + v
  const h = makeHall({ seed, length: stage > 3 ? grown(length) : length, mirror: (v + index) % 2 === 1, hidden: stage >= 5, ...o })
  const rand = random(seed + 7)
  twist?.(h, rand, v)
  Object.assign(h, o.course)
  return paintArrows(h, arrows, random(seed + 33))
}

// Each: { id, name, dark, halls: [(variant) => course] }
export const STAGES = [
  { name: 'The Old Basin', halls: [() => basin] },
  { name: 'Moving Floors', halls: [movingFloors, hall(2, 1, 160, 0.9, (h, r) => T.drift(h, r, { lanes: ['safe', 'normal'], far: 3.6, every: 1 }))] },
  { name: 'Lights Out', dark: true, halls: [hall(3, 0, 138, 1, null), hall(3, 1, 160, 0.8, (h, r) => T.drift(h, r, { every: 2, far: 3 }))] },
  {
    name: 'Sinking Tiles',
    halls: [
      hall(4, 0, 138, 0.8, (h, r) => T.sink(h, r, { rate: 0.45 })),
      hall(4, 1, 148, 0.7, (h, r) => (T.sink(h, r, { lanes: ['normal', 'risky'], rate: 0.75 }), T.drift(h, r))),
      hall(4, 2, 158, 0.6, (h, r) => (T.drift(h, r, { lanes: ['normal'], every: 2 }), T.sink(h, r, { lanes: ['safe', 'normal'], rate: 0.8 }))),
    ],
  },
  {
    name: 'The Current',
    halls: [
      hall(5, 0, 142, 0.7, (h, r) => T.current(h, r, { bands: 4, speed: 1 })),
      hall(5, 1, 152, 0.6, (h, r) => (T.current(h, r, { bands: 6, speed: 1.55, lanes: ['normal'] }), T.ride(h), T.sink(h, r, { lanes: ['safe'], rate: 0.5 }))),
      hall(5, 2, 162, 0.5, (h, r) => (T.current(h, r, { bands: 6, speed: 1.6, period: 9 }), T.drift(h, r))),
    ],
  },
  {
    name: 'Rusted Pipes',
    halls: [
      hall(6, 0, 134, 0.6, (h, r) => T.pipes(h, r, { normal: true }), { grid: true }),
      hall(6, 1, 148, 0.5, (h, r) => (T.pipes(h, r, { broken: true }), T.current(h, r, { bands: 3, speed: 1.5, lanes: ['risky'] })), { grid: true }),
    ],
  },
  {
    name: 'The Whirlpool',
    halls: [
      hall(7, 0, 140, 0.6, (h, r) => T.whirl(h, r, { lanes: ['normal', 'risky'] })),
      hall(7, 1, 154, 0.5, (h, r) => (T.whirl(h, r, { lanes: ['normal', 'risky'], spin: 2.2, pull: 1, rafts: 3, every: 1 }), T.drift(h, r, { every: 2 }))),
    ],
  },
  {
    name: 'Fog Bank',
    halls: [
      hall(8, 0, 134, 0.5, (h, r) => (T.bells(h), T.decoys(h, r, 5)), { course: { bank: true } }),
      hall(8, 1, 150, 0.35, (h, r) => (T.sink(h, r, { rate: 0.5, every: 2 }), T.bells(h), T.decoys(h, r, 8)), { course: { bank: true } }),
    ],
  },
  {
    name: 'Valve Works',
    halls: [
      hall(9, 0, 134, 0.3, (h) => T.windows(h, { walls: 1 }), { grid: true }),
      hall(9, 1, 140, 0.3, (h) => T.causeway(h), { grid: true }),
      hall(9, 2, 150, 0.3, (h, r) => (T.windows(h, { walls: 2 }), T.sink(h, r, { lanes: ['risky'], rate: 0.3 })), { grid: true }),
    ],
  },
  {
    name: 'Two of Them',
    halls: [
      hall(10, 0, 140, 0.3, (h, r) => T.drift(h, r, { lanes: ['safe', 'normal'], every: 2 }), { course: { worms: 2 } }),
      hall(10, 1, 150, 0.3, (h, r) => (T.whirl(h, r, { lanes: ['risky'] }), T.sink(h, r, { every: 2 })), { course: { worms: 2 } }),
      hall(10, 2, 160, 0.25, (h, r) => (T.pipes(h, r, { safe: false, broken: true }), T.current(h, r, { bands: 3, lanes: ['risky'], speed: 1.6 })), { grid: true, course: { worms: 2 } }),
    ],
  },
  {
    name: 'Steam Vents',
    halls: [
      hall(11, 0, 140, 0.25, (h, r) => T.vents(h, r)),
      hall(11, 1, 152, 0.2, (h, r) => (T.vents(h, r, { period: 3.8 }), T.drift(h, r, { every: 2 }), T.current(h, r, { bands: 2, lanes: ['risky'], speed: 1.6 }))),
      hall(11, 2, 162, 0.2, (h, r) => (T.vents(h, r, { period: 3.5 }), T.sink(h, r, { lanes: ['safe', 'risky'], rate: 0.45 }))),
    ],
  },
  {
    name: 'The Long Dive',
    halls: [
      hall(12, 0, 140, 0.25, (h, r) => T.dives(h, r, { walls: 2 }), { grid: true }),
      hall(12, 1, 154, 0.2, (h, r) => (T.dives(h, r, { walls: 3, normal: 7 }), T.drift(h, r, { lanes: ['safe'], far: 1.6, every: 2 })), { grid: true }),
      hall(12, 2, 166, 0.15, (h, r) => (T.dives(h, r, { walls: 4, normal: 8 }), T.sink(h, r, { lanes: ['normal'], rate: 0.5 })), { grid: true, course: { worms: 2 } }),
    ],
  },
  {
    name: 'Broken Bridges',
    halls: [
      hall(13, 0, 144, 0.2, (h, r) => T.planks(h, r, { links: true })),
      hall(13, 1, 156, 0.2, (h, r) => (T.planks(h, r, { lanes: ['normal', 'risky'], links: true }), T.whirl(h, r, { lanes: ['risky'], every: 3 }))),
      hall(13, 2, 168, 0.15, (h, r) => (T.planks(h, r, { lanes: ['normal', 'risky'], links: true, gap: 1.6 }), T.vents(h, r, { normal: false }))),
    ],
  },
  {
    name: 'Blackout Tide',
    halls: [
      hall(14, 0, 142, 0.2, (h, r) => T.drift(h, r, { every: 2 }), { course: { blackout: { period: 17, dark: 6 }, water: { start: -0.3, tide: { to: 0.35, period: 24 } } } }),
      hall(14, 1, 152, 0.2, (h, r) => T.sink(h, r, { rate: 0.55 }), { course: { blackout: { period: 15, dark: 7 }, water: { start: -0.3, tide: { to: 0.35, period: 22 } } } }),
      hall(14, 2, 162, 0.15, (h, r) => (T.planks(h, r, { links: false }), T.current(h, r, { bands: 3, lanes: ['risky'], speed: 1.6 })), { course: { blackout: { period: 14, dark: 7 } } }),
      hall(14, 3, 172, 0.15, (h, r) => (T.pipes(h, r, { safe: true, normal: true }), T.drift(h, r, { lanes: ['risky'], far: 2.5 })), { grid: true, course: { blackout: { period: 13, dark: 7 }, worms: 2 } }),
    ],
  },
  { name: 'The Maze', halls: [0, 1, 2, 3].map((i) => maze(15, i, 168 + i * 16)) },
  {
    name: 'Rising Water',
    halls: [
      hall(16, 0, 144, 0.1, (h, r) => T.tide(h, r, { period: 48 })),
      hall(16, 1, 156, 0.1, (h, r) => (T.tide(h, r, { period: 42 }), T.drift(h, r, { lanes: ['safe'], every: 2 }))),
      hall(16, 2, 168, 0.1, (h, r) => (T.tide(h, r, { period: 38 }), T.whirl(h, r, { lanes: ['normal'], every: 3 }))),
      hall(16, 3, 180, 0.1, (h, r) => (T.tide(h, r, { period: 34 }), T.vents(h, r, { normal: false })), { course: { worms: 2 } }),
    ],
  },
  {
    name: 'The Nest',
    halls: [
      hall(17, 0, 146, 0.1, (h, r) => T.eggs(h, r, { much: 0.8 })),
      hall(17, 1, 158, 0.1, (h, r) => (T.drift(h, r, { every: 2 }), T.eggs(h, r, { much: 1.1 }))),
      hall(17, 2, 170, 0.1, (h, r) => (T.sink(h, r, { every: 2 }), T.eggs(h, r, { much: 1.3 })), { course: { worms: 2 } }),
      hall(17, 3, 180, 0.08, (h, r) => (T.whirl(h, r, { lanes: ['normal'], every: 2 }), T.eggs(h, r, { much: 1.5 })), { course: { worms: 2, dark: true } }),
    ],
  },
  {
    name: 'Red Silence',
    halls: [
      hall(18, 0, 148, 0.08, null, { course: { hush: true, red: true } }),
      hall(18, 1, 160, 0.08, (h, r) => T.drift(h, r, { lanes: ['safe', 'normal'], every: 2 }), { course: { hush: true, red: true } }),
      hall(18, 2, 172, 0.06, (h, r) => (T.vents(h, r, { normal: false }), T.sink(h, r, { every: 2 })), { course: { hush: true, red: true } }),
      hall(18, 3, 184, 0.06, (h, r) => T.pipes(h, r, { broken: true }), { grid: true, course: { hush: true, red: true, worms: 2 } }),
    ],
  },
  {
    name: 'The Undertow',
    dark: true,
    halls: [
      hall(19, 0, 150, 0.06, (h, r) => (T.current(h, r, { bands: 6, speed: 1.6 }), T.drift(h, r))),
      hall(19, 1, 162, 0.06, (h, r) => (T.current(h, r, { bands: 6, speed: 1.7 }), T.drift(h, r, { lanes: ['safe', 'normal'], every: 2 }), T.whirl(h, r, { lanes: ['risky'], every: 2 }))),
      hall(19, 2, 174, 0.05, (h, r) => (T.current(h, r, { bands: 7, speed: 1.7, period: 8 }), T.sink(h, r, { lanes: ['safe', 'normal'], rate: 0.6 })), { course: { worms: 2 } }),
      hall(19, 3, 186, 0.05, (h, r) => (T.ride(h, { speed: 2 }), T.current(h, r, { bands: 4, speed: 1.8, lanes: ['normal'] }), T.drift(h, r, { far: 4.4, period: 9 })), { course: { worms: 2 } }),
    ],
  },
  {
    name: 'The Heart of the Drain',
    halls: [
      hall(20, 0, 156, 0.05, (h, r) => (T.planks(h, r, { lanes: ['normal'], links: true }), T.current(h, r, { bands: 4, lanes: ['risky'], speed: 1.7 })), { course: { worms: 2 } }),
      hall(20, 1, 164, 0.05, (h, r) => (T.dives(h, r, { walls: 3, normal: 7 }), T.sink(h, r, { lanes: ['safe'], rate: 0.5 })), { grid: true, course: { worms: 2 } }),
      hall(20, 2, 172, 0.05, (h, r) => (T.vents(h, r, { period: 3.6 }), T.eggs(h, r, { much: 0.6 })), { course: { worms: 2, dark: true } }),
      maze(20, 3, 206, { course: { worms: 2, blackout: { period: 15, dark: 6 } } }),
      hall(20, 4, 184, 0.05, (h, r) => (T.tide(h, r, { period: 34 }), T.whirl(h, r, { lanes: ['normal'], every: 3 })), { course: { worms: 2 } }),
      // The last hall: it never stops looking for you.
      hall(20, 5, 196, 0.4, (h, r) => (T.drift(h, r, { every: 2 }), T.planks(h, r, { lanes: ['normal'] })), { course: { chase: true, red: true, last: true } }),
    ],
  },
].map((s, i) => ({ id: i + 1, ...s }))

// After the campaign: halls without end, the same for everybody for a week.
export const ENDLESS = 21
const TWISTS = [
  ['', (h, r, k) => T.drift(h, r, { lanes: ['safe', 'normal'], every: k > 0.6 ? 1 : 2, far: 3 + k * 1.5 })],
  ['', (h, r, k) => T.sink(h, r, { rate: 0.4 + k * 0.35 })],
  ['', (h, r, k) => T.current(h, r, { bands: 3 + Math.round(k * 4), speed: 1.2 + k * 0.6 })],
  ['grid', (h, r, k) => T.pipes(h, r, { broken: k > 0.5 })],
  ['', (h, r, k) => T.whirl(h, r, { lanes: ['normal', 'risky'], spin: 1.7 + k * 0.6 })],
  ['', (h, r, k) => T.planks(h, r, { links: true, gap: 1.1 + k * 0.5 })],
  ['', (h, r, k) => T.vents(h, r, { period: 4.4 - k })],
  ['grid', (h, r, k) => T.dives(h, r, { walls: 2 + Math.round(k * 2), normal: 5 + k * 3 })],
  ['', (h, r, k) => T.tide(h, r, { period: 50 - k * 16 })],
  ['', (h, r, k) => T.eggs(h, r, { much: 0.8 + k })],
]
function endless(week, n) {
  const seed = 500000 + week * 1000 + n
  const r = random(seed)
  const k = Math.min(1, n / 14)
  if (n % 6 === 5) return maze(ENDLESS, n, 130 + Math.min(50, n * 3), { seed, course: { worms: n > 8 ? 2 : 1 } })(week % 2)
  // No twist twice in a row
  const pick = Math.floor(random(700 + week)() * TWISTS.length + n * 3 + (n >> 3)) % TWISTS.length
  const [grid, twist] = TWISTS[pick]
  const h = makeHall({ seed, length: 116 + Math.min(64, n * 4) + r() * 10, mirror: r() < 0.5, grid: !!grid })
  twist(h, r, k)
  if (n > 5) h.worms = 2
  const mood = r()
  if (mood < 0.18) h.dark = true
  else if (mood < 0.3 && n > 3) h.blackout = { period: 15, dark: 5 }
  else if (mood < 0.4) h.bank = true
  return paintArrows(h, 0.12, r)
}

// The colour of the light in every stage (red, green, blue; 1 = plain).
const TONES = { 4: [1.08, 1, 0.84], 5: [0.84, 1.03, 1.06], 6: [1.12, 0.95, 0.8], 7: [0.8, 0.94, 1.14], 9: [0.86, 1.08, 0.9], 10: [0.94, 0.9, 1.06], 11: [1.06, 1.04, 0.98], 12: [0.7, 0.9, 1.1], 13: [1.1, 0.96, 0.82], 14: [0.88, 0.96, 1.1], 15: [0.9, 1.04, 0.86], 16: [0.84, 1, 1.08], 17: [1.1, 0.88, 0.98], 20: [1, 0.86, 0.94] }
const WILD = Object.values(TONES)
const cache = new Map()
// week: which Endless it is (weekOf); it matters for nothing else.
export const weekOf = (seconds) => Math.floor((seconds - 1735516800) / 604800) // changes on Mondays, 00:00 UTC
export function courseOf(stageId, hallIndex = 0, variant = 0, week = 0) {
  const key = `${stageId}/${hallIndex}/${stageId === ENDLESS ? `w${week}` : variant}`
  if (!cache.has(key)) {
    if (cache.size > 40) cache.delete(cache.keys().next().value)
    if (stageId === ENDLESS) {
      const c = endless(week, hallIndex)
      cache.set(key, { ...c, key, stage: ENDLESS, index: hallIndex, of: Infinity, name: 'Endless', dark: !!c.dark, tone: WILD[(hallIndex * 5 + week) % WILD.length] })
      return cache.get(key)
    }
    const stage = STAGES[stageId - 1]
    const c = stage.halls[hallIndex](variant)
    cache.set(key, { ...c, key, stage: stageId, index: hallIndex, of: stage.halls.length, name: stage.name, dark: c.dark ?? !!stage.dark, tone: TONES[stageId] })
    const made = cache.get(key)
    made.locks = lockPlaces(made, LOCKS)
  }
  return cache.get(key)
}
// What comes after a hall. The way out of the last one leads into Endless.
export function after(stageId, hallIndex) {
  if (stageId === ENDLESS) return { stage: ENDLESS, hall: hallIndex + 1 }
  if (hallIndex + 1 < STAGES[stageId - 1].halls.length) return { stage: stageId, hall: hallIndex + 1 }
  return { stage: stageId + 1, hall: 0 }
}
