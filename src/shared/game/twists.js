// What a stage does to a plain hall (gen.js). Each takes the hall and changes platforms, water and
// the lanes' paths together, so a route that is written down is a route that can be walked.
// `h.side` is -1 in a mirrored hall: X() turns a place in the plain hall into one in this hall.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { lane } from './gen.js'
import { BOTTOM, DECK } from './tuning.js'

const X = (h, x) => x * h.side
const byId = (h, id) => h.platforms.find((p) => p.id === id)
const put = (h, id, l, x, z, w, d, more) => (h.platforms.push({ id, lane: l, x, z, w, d, ...more }), h.platforms[h.platforms.length - 1])
const route = (h, id) => h.routes.find((r) => r.id === id)
const small = (h, l) => lane(h, l).filter((p) => l !== 'safe' || p.id.endsWith('b'))
const top = (p) => p.y ?? DECK

// Wooden floors that slide from side to side.
export function drift(h, rand, { lanes = ['safe'], far = 4, period = 11, every = 1 } = {}) {
  for (const l of lanes) small(h, l).forEach((p, i) => {
    if (i % every || p.move || p.sink || p.snap || p.pipe) return
    Object.assign(p, { wood: true, w: Math.min(p.w, 7), d: Math.min(p.d, 7), move: { x: far, period: period + rand() * 4, phase: rand() } })
    if (l !== 'safe') for (const q of route(h, l).path) if (q[3] === p.id) q[1] = p.z + Math.sign(q[1] - p.z) * (p.d / 2 - 1.4)
  })
}
// Tiles that go down while somebody stands on them.
export function sink(h, rand, { lanes = ['safe', 'normal'], rate = 0.55, every = 1 } = {}) {
  for (const l of lanes) small(h, l).forEach((p, i) => {
    if (i % every || p.move || p.snap || p.pipe) return
    Object.assign(p, { sink: { rate }, tint: '#d8c39a' })
  })
}
// Bands of moving water. to: which way they push, in turns.
export function current(h, rand, { bands = 3, speed = 1.3, lanes = ['normal', 'risky'], period = 0 } = {}) {
  for (const l of lanes) {
    const list = lane(h, l).slice().sort((a, b) => b.z - a.z)
    const gaps = []
    for (let i = 1; i < list.length; i++) {
      const z1 = list[i - 1].z - list[i - 1].d / 2
      const z0 = list[i].z + list[i].d / 2
      if (z1 - z0 > 6) gaps.push([list[i - 1], list[i], z0, z1])
    }
    const step = Math.max(1, gaps.length / bands)
    for (let i = 0, k = 0; i < gaps.length && k < bands; i += step, k++) {
      const [a, b, z0, z1] = gaps[Math.floor(i)]
      const x = (a.x + b.x) / 2
      // Away from where the swimmer wants to go: that is the lesson.
      const v = speed * (b.x > a.x ? -1 : 1)
      h.columns = h.columns.filter((c) => Math.abs(c.x - x) > 13 + (c.square ?? c.r * 1.6) || c.z > z1 + 2 || c.z < z0 - 2)
      h.zones.push({ x0: x - 9, x1: x + 9, z0: z0 + 0.6, z1: z1 - 0.6, vx: v, vz: 0, ...(period ? { period: period + rand() * 3, phase: rand() } : {}) })
    }
  }
}
// Water that carries you forward, for those who dare.
export function ride(h, { speed = 1.6 } = {}) {
  const list = lane(h, 'risky').sort((a, b) => b.z - a.z)
  for (let i = 1; i < list.length; i += 2) h.zones.push({ x0: list[i].x - 5, x1: list[i].x + 5, z0: list[i].z + list[i].d / 2, z1: list[i - 1].z - list[i - 1].d / 2, vx: 0, vz: -speed })
}
// Whirlpools beside the way; rafts may circle them.
export function whirl(h, rand, { lanes = ['normal'], spin = 1.9, pull = 0.85, r = 6.4, rafts = 0, every = 2 } = {}) {
  let n = 0
  for (const l of lanes) {
    const list = lane(h, l).slice().sort((a, b) => b.z - a.z)
    for (let i = 1; i < list.length; i += every) {
      const a = list[i - 1]
      const b = list[i]
      const gap = a.z - a.d / 2 - b.z - b.d / 2
      if (gap < 6 || h.zones.some((o) => !o.r && o.z0 < a.z && o.z1 > b.z && o.x0 < b.x + 5 && o.x1 > b.x - 5)) continue // a current is enough
      const x = (a.x + b.x) / 2 + (rand() < 0.5 ? -1 : 1) * 2.4
      const z = (a.z - a.d / 2 + b.z + b.d / 2) / 2
      h.columns = h.columns.filter((c) => Math.hypot(c.x - x, c.z - z) > r + 3 + (c.square ?? c.r * 1.6))
      h.zones.push({ x, z, r: Math.min(r, gap / 2 + 1.5), spin: spin * (rand() < 0.5 ? -1 : 1), pull })
      if (n++ < rafts) put(h, `whirl${n}`, '', x, z, 2.6, 2.6, { wood: true, move: { r: 2.5, period: 9 + rand() * 3, phase: rand() } })
    }
  }
}

// Old pipes instead of floors: narrow, high and dry. They run along the hall from one floor to the next.
const PIPE_Y = 1.9
export function pipes(h, rand, { safe = true, normal = true, broken = false } = {}) {
  if (safe) {
    for (const p of small(h, 'safe')) {
      if (p.move || p.sink) continue
      const r = route(h, 'safe')
      const i = r.path.findIndex((q) => q[3] === p.id)
      const d = h.pitch - 3.4
      Object.assign(p, { pipe: true, thin: true, thick: 0.9, w: 1, d, y: PIPE_Y, high: true })
      // Up at one end, along it, and off at the other.
      r.path.splice(i, 1, [p.x, p.z + d / 2 + 1.6, ''], [p.x, p.z + d / 2 - 1, 'up'], [p.x, p.z, 'thin'], [p.x, p.z - d / 2 + 0.5, 'thin'], [p.x, p.z - d / 2 - 1])
    }
  }
  if (normal) {
    const list = lane(h, 'normal').sort((a, b) => b.z - a.z)
    const r = route(h, 'normal')
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]
      const b = list[i]
      if (a.move || b.move) continue
      // Straightened, so that one pipe reaches from floor to floor.
      if (i === 1) for (const p of list) p.x = X(h, 1.5) + (p.x - X(h, 1.5)) * 0.25
      const x = (Math.max(a.x - a.w / 2, b.x - b.w / 2) + Math.min(a.x + a.w / 2, b.x + b.w / 2)) / 2
      const z1 = a.z - a.d / 2 + 2.6
      const z0 = b.z + b.d / 2 - 2.6
      const mid = (z0 + z1) / 2
      if (!broken) put(h, `p${i}`, 'normal', x, mid, 0.95, z1 - z0, { pipe: true, thin: true, thick: 0.9, y: PIPE_Y, high: true })
      else {
        const half = (z1 - z0 - 2.4) / 2
        put(h, `p${i}`, 'normal', x, z1 - half / 2, 0.95, half, { pipe: true, thin: true, thick: 0.9, y: PIPE_Y, high: true })
        put(h, `p${i}x`, 'normal', x, z0 + half / 2, 0.95, half, { pipe: true, thin: true, thick: 0.9, y: PIPE_Y, high: true })
      }
    }
    const path = [[list[0].x, -8]]
    for (let i = 0; i < list.length; i++) {
      const p = byId(h, `p${i + 1}`)
      const q = byId(h, `p${i + 1}x`)
      const b = list[i]
      path.push([b.x, b.z + b.d / 2 - 1.5])
      if (!p) continue
      const end = (q ?? p).z - (q ?? p).d / 2
      const start = p.z + p.d / 2
      path.push([p.x, Math.min(b.z + b.d / 2 - 1, start + 1.7)], [p.x, start - 1, 'up'], [p.x, (start + p.z - p.d / 2) / 2, 'thin'])
      if (q) path.push([p.x, p.z - p.d / 2 + 0.7, 'thin'], [q.x, q.z + q.d / 2 - 0.9, 'jump'])
      path.push([p.x, end + 0.5, 'thin'], [p.x, end - 1.1])
    }
    const last = list[list.length - 1]
    path.push([last.x, last.z - last.d / 2 + 1.5], ...r.path.slice(-7))
    r.path = path
  }
}
// Planks that hold for a moment, in a row across the open water.
export function planks(h, rand, { lanes = ['normal'], links = false, gap = 1.1 } = {}) {
  if (links) for (const p of small(h, 'safe')) if (!p.move && !p.sink) Object.assign(p, { snap: true, thin: true, thick: 0.35, wood: true })
  for (const l of lanes) {
    const list = lane(h, l).filter((p) => !p.move).sort((a, b) => b.z - a.z)
    const r = route(h, l)
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]
      const b = list[i]
      const z1 = a.z - a.d / 2
      const z0 = b.z + b.d / 2
      const n = Math.max(1, Math.round((z1 - z0 - gap) / (2.6 + gap)))
      const d = (z1 - z0 - gap * (n + 1)) / n
      if (z1 - z0 < 5) continue
      const steps = []
      const xa = a.x + Math.sign(b.x - a.x) * Math.min(a.w / 2 - 1.4, Math.abs(b.x - a.x) / 2)
      const xb = b.x - Math.sign(b.x - a.x) * Math.min(b.w / 2 - 1.4, Math.abs(b.x - a.x) / 2)
      for (let k = 0; k < n; k++) {
        const t = (k + 1) / (n + 1)
        const z = z1 - gap - d / 2 - k * (d + gap)
        const x = xa + (xb - xa) * t
        put(h, `k${l[0]}${i}_${k}`, l, x, z, 2.6, d, { snap: true, thin: true, thick: 0.35, wood: true })
        steps.push([x, z, 'jump'])
      }
      const at = r.path.findIndex((q) => q[3] === b.id)
      r.path.splice(at, 0, [xa, z1 + 0.9, '', a.id], ...steps, [xb, z0 - 0.9, 'jump', b.id])
    }
  }
}
// Steam. Grates that throw you up to a ledge, and jets that bar the safe rows now and then.
export function vents(h, rand, { normal = true, jets = true, period = 4.2 } = {}) {
  if (normal) {
    const list = lane(h, 'normal').sort((a, b) => b.z - a.z)
    const r = route(h, 'normal')
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]
      const b = list[i]
      const s = Math.sign(b.x - a.x) || 1
      const vx = a.x + s * (a.w / 2 - 1.5)
      const vz = a.z - a.d / 2 + 1.5
      put(h, `v${i}`, '', vx, vz, 2.4, 2.4, { y: DECK + 0.12, thin: true, thick: 0.3, vent: { period: period + rand(), on: 0.7, phase: rand(), power: 14.5 }, tint: '#6d7478' })
      const z1 = a.z - a.d / 2
      const z0 = b.z + b.d / 2
      const mx = (vx + b.x) / 2
      const mz = (z1 + z0) / 2 + 0.4
      put(h, `l${i}`, 'normal', mx, mz, 5.4, Math.max(3.4, z1 - z0 - 5), { y: 3.5, thin: true, thick: 0.5, high: true })
      const at = r.path.findIndex((q) => q[3] === b.id)
      r.path.splice(at, 0, [vx, vz + 2.6, '', a.id], [vx, vz, 'vent'], [mx, mz + 0.6], [mx + (b.x - mx) * 0.3, mz - Math.max(1.7, (z1 - z0 - 5) / 2) + 0.4], [b.x, z0 - 1.6, 'jump', b.id])
    }
  }
  if (jets) {
    const r = route(h, 'safe')
    lane(h, 'safe').filter((p) => !p.id.endsWith('b')).forEach((p, i) => {
      const id = `jet${i}`
      const x = X(h, -23) + X(h, (rand() - 0.5) * 3)
      h.walls.push({ id, x, z: p.z, w: 0.9, d: p.d + 0.4, y0: DECK, y1: DECK + 4.4, blink: { period: period + 1 + rand(), on: 2, phase: rand() } })
      const at = r.path.findIndex((q, k) => k && Math.abs(q[1] - p.z) < 3 && Math.abs(r.path[k - 1][1] - p.z) < 3 && (q[0] - x) * (r.path[k - 1][0] - x) < 0)
      if (at < 0) return
      const s = Math.sign(r.path[at - 1][0] - x)
      r.path.splice(at, 0, [x + s * 2.1, p.z, 'steam', id], [x - s * 2.1, p.z])
    })
  }
}

// --- Walls across the hall (needs a `grid` hall) ----------------------------------------------------
// Openings: { x, w, y0, y1 }. Between them the wall is whole.
function dam(h, z, deep, openings) {
  const { half, height } = h.hall
  const list = openings.map((o) => ({ ...o, a: o.x - o.w / 2, b: o.x + o.w / 2 })).sort((p, q) => p.a - q.a)
  let at = -half
  const wall = (x0, x1, y0, y1) => x1 - x0 > 0.05 && y1 - y0 > 0.05 && h.walls.push({ x: (x0 + x1) / 2, z, w: x1 - x0, d: deep, ...(y0 > BOTTOM ? { y0 } : {}), ...(y1 < height ? { y1 } : {}) })
  for (const o of list) {
    wall(at, o.a, BOTTOM, height)
    wall(o.a, o.b, BOTTOM, o.y0)
    wall(o.a, o.b, o.y1, height)
    at = o.b
  }
  wall(at, half, BOTTOM, height)
}
const clearColumns = (h, z, r) => {
  h.columns = h.columns.filter((c) => Math.abs(c.z - z) > r + (c.square ? c.square : c.r * 2))
}
// Where the lanes meet a wall between row i and row i + 1.
function crossing(h, i) {
  const z = h.rows[i] - h.pitch / 2
  const link = byId(h, `s${i}b`)
  const mid = (l) => {
    const list = lane(h, l).filter((p) => !p.thin).sort((a, b) => b.z - a.z)
    const after = list.find((p) => p.z < z)
    if (!after) return null
    const before = list.filter((p) => p.z > z).pop() ?? { x: route(h, l).path[0][0], z: -4.5, d: 9 }
    return { x: (before.x + after.x) / 2, before, after }
  }
  return { z, link, normal: mid('normal'), risky: mid('risky') }
}
// Puts points between two of a lane's floors.
function through(h, l, after, points) {
  const r = route(h, l)
  const at = r.path.findIndex((q) => q[3] === after.id)
  r.path.splice(at, 0, ...points)
}

// Under the wall: the normal and risky ways have to dive. pocket: a hole in the roof to breathe.
export function dives(h, rand, { walls = 2, normal = 5, risky = 14 } = {}) {
  const n = h.rows.length - 2
  const step = n / walls
  for (let k = 0; k < walls; k++) {
    const i = Math.min(n - 1, Math.floor(k * step + step / 2))
    const c = crossing(h, i)
    clearColumns(h, c.z, 9)
    const holes = [{ x: c.link.x, w: 6, y0: BOTTOM, y1: 5 }, { x: c.normal.x, w: 7, y0: BOTTOM, y1: -1.5 }]
    if (c.risky) holes.push({ x: c.risky.x, w: 7, y0: BOTTOM, y1: -1.5 })
    const hid = h.routes.some((r) => r.id === 'hidden')
    if (hid) holes.push({ x: X(h, 34.6), w: 6.8, y0: BOTTOM, y1: -1.5 })
    dam(h, c.z, 1.4, holes)
    const roof = (x, long) => h.walls.push({ x, z: c.z, w: 9, d: long, y0: -1.5 }, { x: x - 4, z: c.z, w: 1, d: long, y1: -1.5 }, { x: x + 4, z: c.z, w: 1, d: long, y1: -1.5 })
    const long = Math.min(normal, h.pitch - 9)
    roof(c.normal.x, long)
    through(h, 'normal', c.normal.after, [[c.normal.x, c.z + long / 2 + 1.6, 'dive'], [c.normal.x, c.z + long / 2 - 0.6, 'dive'], [c.normal.x, c.z - long / 2 - 0.9, 'dive']])
    if (c.risky) {
      const far = Math.min(risky, c.risky.before.z - c.risky.before.d / 2 - (c.risky.after.z + c.risky.after.d / 2) - 5)
      const cz = c.z
      roof(c.risky.x, Math.max(4, Math.min(far, 2 * (c.risky.before.z - c.risky.before.d / 2 - cz - 2.4), 2 * (cz - c.risky.after.z - c.risky.after.d / 2 - 2.4))))
      through(h, 'risky', c.risky.after, [[c.risky.x, c.risky.before.z - c.risky.before.d / 2 - 1.1, 'dive'], [c.risky.x, c.z, 'dive'], [c.risky.x, c.risky.after.z + c.risky.after.d / 2 + 1.1, 'dive']])
    }
    if (hid) {
      const r = route(h, 'hidden')
      const at = r.path.findIndex((q) => q[1] < c.z)
      h.platforms = h.platforms.filter((p) => p.lane !== 'hidden' || Math.abs(p.z - c.z) > p.d / 2 + 2.2 || void drop(r, p.id))
      const k2 = r.path.findIndex((q) => q[1] < c.z)
      r.path.splice(k2 < 0 ? at : k2, 0, [X(h, 34.6), c.z + 2.6, 'dive'], [X(h, 34.6), c.z - 2.6, 'dive'])
    }
  }
}
const drop = (r, id) => (r.path = r.path.filter((q) => q[3] !== id))

// Water below the floors: steps in it, or nobody who falls could get out again.
export function steps(h, y) {
  for (const p of [...h.platforms]) {
    if (p.move || p.thin || p.step || top(p) - y < 0.5) continue
    const wide = p.w > 30
    for (const s of p.id === 'shore' ? [-1] : p.id === 'far' ? [1] : [-1, 1]) {
      const at = wide ? [-24, -6, 8, 18.4, 32].map((x) => X(h, x)) : p.w > 14 ? [p.x - p.w * 0.28, p.x + p.w * 0.28] : [p.x]
      at.forEach((x, i) => put(h, `${p.id}~${s}${i}`, '', x, p.z + s * (p.d / 2 + 0.9), wide || p.w > 14 ? 5 : p.w - 0.6, 1.8, { y, step: true }))
    }
  }
}
// Valves. up: how far a turn moves the water.
export function valve(h, x, z, water, once = false) {
  h.valves = h.valves ?? []
  h.valves.push({ x: X(h, x), z, water, once })
  return h.valves.length - 1
}
// The normal way leads through a window that only full water reaches.
export function windows(h, { walls = 1, low = -1.6 } = {}) {
  h.water = { start: low, rate: 0.7 }
  steps(h, low + 1)
  const v = valve(h, 3, -4.5, -low)
  route(h, 'normal').path.splice(1, 0, [X(h, 3), -5.6, 'turn', v], [X(h, 3), -5.6, 'water', 0])
  const n = h.rows.length - 2
  for (let k = 0; k < walls; k++) {
    const c = crossing(h, Math.min(n - 1, Math.floor((k + 0.5) * (n / walls))))
    clearColumns(h, c.z, 4)
    const holes = [{ x: c.link.x, w: 6, y0: BOTTOM, y1: 5 }, { x: c.normal.x, w: 7, y0: low + 0.1, y1: 3.4 }]
    if (c.risky) holes.push({ x: c.risky.x, w: 6, y0: BOTTOM, y1: low - 0.8 })
    if (h.routes.some((r) => r.id === 'hidden')) holes.push({ x: X(h, 34.6), w: 6.8, y0: BOTTOM, y1: 5 })
    dam(h, c.z, 1.4, holes)
    through(h, 'normal', c.normal.after, [[c.normal.x, c.z + 2.2], [c.normal.x, c.z - 2.2]])
    // Room to dive: no step right in front of the wall.
    h.platforms = h.platforms.filter((p) => !p.step || !c.risky || p.z < c.z || p.z - c.z > 3.4 || Math.abs(p.x - c.risky.x) > 6)
    if (c.risky) through(h, 'risky', c.risky.after, [[c.risky.x, c.z + 3, 'dive'], [c.risky.x, c.z + 0.4, 'dive'], [c.risky.x, c.z - 0.6, 'dive']])
  }
}
// A causeway on the bottom that only low water uncovers.
export function causeway(h, { low = -2, once = false } = {}) {
  h.water = { start: 0, rate: 0.7 }
  const y = low + 0.75
  const x = X(h, 2)
  const r = route(h, 'normal')
  h.platforms = h.platforms.filter((p) => p.lane !== 'normal')
  const v = valve(h, 5, -4.5, low, once)
  const z1 = -9
  const z0 = -(h.hall.length - 26) + 6.5
  const n = Math.round((z1 - z0) / 12)
  const d = (z1 - z0) / n
  const path = [[X(h, 5), -5.6, 'turn', v], [X(h, 5), -5.6, 'water', low], [x, -8]]
  for (let i = 0; i < n; i++) {
    const z = z1 - d * (i + 0.5)
    put(h, `c${i}`, 'normal', x + X(h, i % 2 ? 1.4 : 0), z, 4, d + 0.4, { y, tint: '#9fbdb4' })
    path.push([x + X(h, i % 2 ? 1.4 : 0), z])
  }
  // Up again on the other side
  put(h, 'cstep', 'normal', X(h, 0), z0 + 1, 3.4, 2, { y: (y + DECK) / 2 - 0.1 })
  path.push([X(h, 0), z0 + 2.9], [X(h, 0), z0 + 1, 'up'], [X(h, -1), z0 - 2, 'up'])
  r.path = [...path, ...r.path.slice(-6)]
  h.columns = h.columns.filter((c) => Math.abs(c.x - x) > 5 + (c.square ?? c.r * 2))
  steps(h, low + 1.2)
}
// Eggs beside the way. Nobody has to touch one; everybody nearly does.
export function eggs(h, rand, { much = 1 } = {}) {
  h.eggs = h.eggs ?? []
  const paths = h.routes.map((r) => r.path)
  const clear = (x, z) => paths.every((path) => path.every((q, i) => !i || line(x, z, path[i - 1], q) > 2)) && h.eggs.every((e) => Math.hypot(e.x - x, e.z - z) > 1.6)
  for (const p of h.platforms) {
    if (p.move || p.sink || p.snap || p.thin || p.step || p.id === 'shore' || p.id === 'far' || p.w < 4) continue
    const n = Math.round(((p.w * p.d) / 26) * much)
    for (let i = 0, tries = 0; i < n && tries < 40; tries++) {
      const x = p.x + (rand() - 0.5) * (p.w - 1.4)
      const z = p.z + (rand() - 0.5) * (p.d - 1.4)
      if (!clear(x, z)) continue
      h.eggs.push({ x, z, y: top(p) })
      i++
    }
  }
}
function line(x, z, a, b) {
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z)
}
// Bells on posts along the safe and normal ways, for finding them by ear.
export function bells(h) {
  h.bells = []
  for (const l of ['safe', 'normal']) for (const p of lane(h, l)) if (!p.id.endsWith('b') && !p.thin) h.bells.push({ x: p.x + (p.w / 2 - 0.7) * (l === 'safe' ? h.side : 1), z: p.z - p.d / 2 + 0.7, y: top(p) })
}
// Floors that lead nowhere.
export function decoys(h, rand, n) {
  for (let i = 0, tries = 0; i < n && tries < 300; tries++) {
    const x = (rand() * 2 - 1) * 33
    const z = -20 - rand() * (h.hall.length - 60)
    const w = 5 + rand() * 4
    const d = 4 + rand() * 4
    if (h.platforms.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 2.2 && Math.abs(p.z - z) < (p.d + d) / 2 + 2.2)) continue
    if (h.columns.some((c) => Math.abs(c.x - x) < w / 2 + (c.square ?? c.r * 3.2) + 1.5 && Math.abs(c.z - z) < d / 2 + (c.square ?? c.r * 3.2) + 1.5)) continue
    if (h.routes.some((r) => r.path.some((q, k) => k && line(x, z, r.path[k - 1], q) < Math.max(w, d) / 2 + 1.4))) continue
    put(h, `x${i++}`, '', x, z, w, d)
  }
}
// The water goes up and down by itself; stones lie at every height.
export function tide(h, rand, { low = -2.4, high = 0.3, period = 46 } = {}) {
  h.water = { start: low, tide: { to: high, period } }
  steps(h, -0.55)
  // Low stones between the risky islands: a dry short cut, for a while.
  const list = lane(h, 'risky').sort((a, b) => b.z - a.z)
  const r = route(h, 'risky')
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1]
    const b = list[i]
    const z1 = a.z - a.d / 2 - 1.8
    const z0 = b.z + b.d / 2 + 1.8
    const n = Math.max(1, Math.floor((z1 - z0) / 5))
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n
      put(h, `t${i}_${k}`, 'risky', a.x + (b.x - a.x) * t, z1 + (z0 - z1) * t, 3.2, 2.6, { y: -1.5 + (k % 2) * 0.3, tint: '#9fbdb4' })
    }
  }
  void r
  void rand
}
export { X, byId, put, route }
