// Builds halls: three lanes that always work without gear, then whatever the stage does to them.
//   safe    long rows joined at alternate ends, all hops
//   normal  a zigzag up the middle, short swims
//   risky   big islands far apart along the other wall
//   hidden  (from Stage 5) small ledges behind the columns
// The same recipe and seed always give the same hall, so server, browsers and tests agree.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { DECK } from './tuning.js'

export const EXIT = { half: 4.6, height: 7.4, wall: 3.2 }
const HOP = 'jump'

export function random(seed) {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Lengths that divide into rows with hops of 2.4 to 3.8 m.
export function fitLength(want) {
  let best = 120
  for (let n = 6; n <= 14; n += 2) for (let p = 14.9; p <= 17.5; p += 0.2) {
    const l = 40 + (n - 1) * p
    if (Math.abs(l - want) < Math.abs(best - want)) best = l
  }
  return Math.round(best * 10) / 10
}

// o: { seed, length, mirror, height, hidden, grid }
// grid: the normal and risky islands stand level with the safe rows, so that walls can cross the hall
// half way between two rows (h.rows: where the rows are; h.pitch: how far apart).
export function makeHall(o) {
  const rand = random(o.seed)
  const L = fitLength(o.length)
  const half = 38
  const height = o.height ?? 24
  const platforms = []
  const add = (id, lane, x, z, w, d, more) => (platforms.push({ id, lane, x, z, w, d, ...more }), platforms[platforms.length - 1])
  add('shore', '', 0, -4.5, half * 2, 9)
  add('far', '', 0, -L + 4.5, half * 2, 9)
  const jz = -(L - 26)
  add('join1', '', -4, jz, 14, 13)
  add('join2', '', 9, -(L - 15.5), 10, 7)
  const exitX = 18

  // Safe
  let n = 2
  while ((L - 40) / (n - 1) > 17.6) n += 2
  const p = (L - 40) / (n - 1)
  const safe = [[-14, -8]]
  for (let i = 0; i < n; i++) {
    const z = -16 - p * i
    const last = i === n - 1
    add(`s${i}`, 'safe', last ? -24 : -23, z, last ? 20 : 22, 6)
    const out = i % 2 === 0
    const a = out ? -15.5 : -30
    const b = out ? -30 : last ? -16 : -15.5
    safe.push([a, z + 1, HOP], [b, z - 1])
    if (last) break
    const c = out ? -31 : -14.5
    add(`s${i}b`, 'safe', c, z - p / 2, 7, 4)
    safe.push([c, z - p / 2, HOP, `s${i}b`])
  }
  const end = [[1, jz - 5], [6, -(L - 17), HOP], [12, -(L - 13)], [13, -(L - 8), HOP], [exitX, -(L - 5)], [exitX, -(L + 2)]]
  safe.push([-8, jz - 2, HOP], ...end)

  // Normal
  const from = o.grid ? -16 : -18
  const to = o.grid ? -16 - p * (n - 2) : -(L - 46)
  const m = o.grid ? n - 1 : Math.max(2, Math.round((from - to) / 18.7) + 1)
  const q = (from - to) / (m - 1)
  const normal = [[-3, -8]]
  for (let i = 0; i < m; i++) {
    const s = i % 2 ? 1 : -1
    const x = s > 0 ? 8 : -5
    const z = from - q * i
    const d = o.grid ? 7 : i < 2 ? 9 : 10
    add(`n${i}`, 'normal', x, z, 8, d)
    normal.push([x - s * (i ? 3 : -1), z + d / 2 - 1.5, '', `n${i}`], [x - s * 2, z - d / 2 + 1.5, '', `n${i}`])
  }
  normal.push([0, jz + 5], ...end)

  // Risky
  const r0 = o.grid ? -16 - p : -27
  const r1 = o.grid ? r0 - p * 2 * Math.floor((n - 3) / 2) : -(L - 43)
  const k = o.grid ? Math.floor((n - 3) / 2) + 1 : Math.max(2, Math.round((r0 - r1) / 25) + 1)
  const g = (r0 - r1) / (k - 1)
  const risky = [[21, -8]]
  for (let i = 0; i < k; i++) {
    const x = 20 + (i % 2) * 4 + (rand() - 0.5) * 2
    const z = r0 - g * i
    const d = o.grid ? 9 : i ? 13 : 15
    add(`r${i}`, 'risky', x, z, 10, d)
    risky.push([x, z + d / 2 - 1.5, '', `r${i}`], [x, z - d / 2 + 1.5, '', `r${i}`])
  }
  add(`r${k}`, 'risky', 21, -(L - 15.5), 10, 5)
  risky.push([20, -(L - 17), '', `r${k}`], [19, -(L - 14), '', `r${k}`], [exitX, -(L - 7)], [exitX, -(L + 2)])

  // Hidden: along the far wall
  const hidden = [[32, -8]]
  if (o.hidden) {
    const c = Math.max(4, Math.round((L - 34) / 13))
    const h = (L - 34) / (c - 1)
    for (let i = 0; i < c; i++) {
      const z = -17 - h * i
      add(`h${i}`, 'hidden', 34.6, z, 4.6, 4.5)
      hidden.push([34.6, z + 1, '', `h${i}`], [34.6, z - 1, '', `h${i}`])
    }
    hidden.push([31, -(L - 6)], [exitX, -(L - 5)], [exitX, -(L + 2)])
  }

  const own = (path) => path.map((q) => [...q]) // the lanes share their last points
  const lanes = [{ id: 'safe', path: own(safe) }, { id: 'normal', path: own(normal) }, { id: 'risky', path: own(risky) }]
  if (o.hidden) lanes.push({ id: 'hidden', path: own(hidden) })

  // Columns wherever there is room to swim past them
  const columns = []
  const room = (x, z, r) => platforms.every((f) => Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2)) > r + 1.5) && columns.every((c) => Math.hypot(c.x - x, c.z - z) > 17) && lanes.every((l) => l.path.every((q, i) => !i || toLine(x, z, l.path[i - 1], q) > r + 1.1)) && Math.abs(x) + r < half - 0.5
  for (let i = 0; i < 260 && columns.length < Math.round(L / 23); i++) {
    const square = rand() < 0.22
    const r = square ? 5 + rand() * 1.4 : 1.8 + rand() * 0.8
    const x = (rand() * 2 - 1) * 35
    const z = -14 - rand() * (L - 32)
    if (room(x, z, square ? r * 0.72 : r * 1.6)) columns.push(square ? { x, z, square: r } : { x, z, r })
  }
  const lamps = []
  for (let z = -24; z > -L + 12; z -= 36 + rand() * 6) lamps.push({ x: (lamps.length % 2 ? 1 : -1) * (6 + rand() * 11), z, r: 8 + rand() * 1.6 })

  const routes = lanes
  const hall = { hall: { half, length: L, height, exit: { x: exitX, ...EXIT } }, platforms, columns, lamps, arrows: [], routes, walls: [], zones: [], seed: o.seed, side: o.mirror ? -1 : 1, rows: Array.from({ length: n }, (_, i) => -16 - p * i), pitch: p }
  if (o.mirror) mirror(hall)
  return hall
}

function toLine(x, z, a, b) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z)
}

function mirror(h) {
  h.hall.exit.x *= -1
  for (const list of [h.platforms, h.columns, h.lamps]) for (const o of list) o.x *= -1
  for (const r of h.routes) for (const p of r.path) p[0] *= -1
  for (const w of h.walls) w.x *= -1
}

// Paint on the floor along the routes. much: 1 everywhere .. 0 none.
export function paintArrows(h, much, rand) {
  const { exit, length } = h.hall
  h.arrows.push({ x: exit.x, z: -length + 5, yaw: 0 })
  for (const r of h.routes) {
    if (r.id === 'hidden') continue
    const seen = new Set()
    for (let i = 1; i < r.path.length - 1; i++) {
      const [x, z] = r.path[i]
      const [nx, nz] = r.path[i + 1]
      const f = h.platforms.find((q) => Math.abs(x - q.x) <= q.w / 2 && Math.abs(z - q.z) <= q.d / 2)
      if (!f || f.move || seen.has(f.id) || !f.lane || f.d < 5 || rand() > much) continue
      seen.add(f.id)
      h.arrows.push({ x: f.w > 14 ? f.x : x * 0.4 + f.x * 0.6, z: f.z, yaw: Math.atan2(-(nx - x), -(nz - z)), dashed: rand() < 0.35 && f.d >= 8 })
    }
  }
  return h
}

export const lane = (h, name) => h.platforms.filter((p) => p.lane === name)
export { DECK }
