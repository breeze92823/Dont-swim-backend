// The way out of every hall is barred until its red wheels have been turned. Where they are is
// drawn anew for every run, out of places that can always be reached:
//   open halls       one wheel for each lock, on any floor of any way across: you have to look for it
//   walls or tides   one on every way across for each lock, turned together, because walls or low
//                    water may keep somebody from ever getting to another way
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { DECK } from './tuning.js'

export const WHEEL = { time: 3, reach: 2.3, stray: 1.3 } // s it takes to turn one, m from it, m you may move meanwhile
export const LOCKS = 3 // in every hall

// -> { together, slots: [[{ x, z, y, r }] or, together, [[{ x, z, y, r }] for every way]] }
export function lockPlaces(course, n) {
  const L = course.hall.length
  const together = (course.walls ?? []).some((w) => !w.blink) || (course.valves ?? []).length > 0 || (course.water?.start ?? 0) < -0.5
  const from = -10
  const to = -(L - 11)
  const slot = (z) => Math.max(0, Math.min(n - 1, Math.floor(((z - from) / (to - from)) * n)))
  const solid = (p) => !p.move && !p.sink && !p.snap && !p.vent && !p.step && p.w >= 3
  const y = (p) => p.y ?? DECK
  // Away from the old valves, and not under a pipe
  const free = (x, z, dry) => (!dry || !course.platforms.some((q) => q.pipe && Math.abs(q.x - x) < q.w / 2 + 1 && Math.abs(q.z - z) < q.d / 2 + 1)) && (course.valves ?? []).every((v) => Math.hypot(v.x - x, v.z - z) > 5)
  if (!together) {
    const slots = Array.from({ length: n }, () => [])
    for (const p of course.platforms) {
      if (!p.lane || p.pipe || p.high || p.thin || !solid(p)) continue
      // Not in the middle: an arm's length from an edge, where nobody likes to stand.
      const side = course.routes.findIndex((r) => r.id === p.lane) % 2 ? 1 : -1
      const at = { x: p.x + side * Math.max(0, p.w / 2 - 1.7) * (p.w > 14 ? 0.55 : 1), z: p.z, y: y(p), r: p.lane }
      if (free(at.x, at.z, true)) slots[slot(p.z)].push(at)
    }
    if (slots.every((s) => s.length)) return { together, slots }
  }
  // On the written paths, so that each way across passes one for every lock.
  const slots = Array.from({ length: n }, () => [])
  for (const r of course.routes) {
    const all = []
    for (let i = 0; i < r.path.length; i++) {
      const [x, z] = r.path[i]
      if (z > -5 || z < -L + 2) continue
      const p = course.platforms.find((q) => Math.abs(x - q.x) <= q.w / 2 && Math.abs(z - q.z) <= q.d / 2)
      if (!p || !(p.pipe ? !p.move : solid(p)) || !free(x, z)) continue
      const near = all.some((a) => Math.hypot(a.x - x, a.z - z) < 4)
      if (!near) all.push({ x, z, y: y(p), r: r.id })
    }
    // In order along the way, shared out among the locks; a way with too few has them close together.
    for (let k = 0; k < n; k++) {
      const a = Math.floor((k * all.length) / n)
      const b = Math.max(a + 1, Math.floor(((k + 1) * all.length) / n))
      slots[k].push(all.slice(a, b))
    }
  }
  return { together: true, slots }
}

// One draw: -> for every lock its number, 0..999
export const drawLocks = (course, rand) => course.locks.slots.map(() => Math.floor(rand() * 1000))
// The wheels that belong to it: [{ x, z, y, k (which lock) }]
export function wheelsOf(course, draw) {
  const { together, slots } = course.locks
  const out = []
  let last = ''
  slots.forEach((s, k) => {
    if (together) for (const way of s) way.length && out.push({ ...way[draw[k] % way.length], k })
    else {
      // Not twice on the same way across, when there is another.
      const others = s.filter((a) => a.r !== last)
      const list = others.length ? others : s
      const a = list[draw[k] % list.length]
      last = a.r
      out.push({ ...a, k })
    }
  })
  return out
}
