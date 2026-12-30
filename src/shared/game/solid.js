// What a stage is made of, for bodies: upright boxes and cylinders, boxes that move, and water.
// Same idea as the hub's collide.js, but every stage has its own set, and there is no floor unless
// one is added.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { offsetAt } from './motion.js'

const off = { x: 0, y: 0, z: 0 }

// v: { period, on (s), phase 0..1 }: steam that comes and goes
export const blows = (v, time) => (((time / v.period + (v.phase ?? 0)) % 1) + 1) % 1 < v.on / v.period

export class Solids {
  constructor() {
    this.boxes = []
    this.poles = []
    this.water = null // { y, x0, x1, z0, z1 }
    this.zones = [] // water that moves whoever swims in it: see push()
    this.moving = []
    this.blinking = [] // walls of steam: { blink: { period, on, phase } }, there while it blows
    this.byId = {} // platform id -> box
    this.time = 0
  }

  // o: { ledge: swimmers can climb onto it, move: see motion.js, noCamera }
  box(x, z, w, d, y0, y1, o = {}) {
    const b = { x0: x - w / 2, x1: x + w / 2, y0, y1, z0: z - d / 2, z1: z + d / 2, off: false, drop: 0, ledge: false, noCamera: false, move: null, ...o }
    b.home = { x, z, w, d, y0, y1 }
    b.index = this.boxes.push(b) - 1
    if (b.move || b.sinks) this.moving.push(b)
    if (b.blink) this.blinking.push(b)
    return b
  }
  pole(x, z, r, y0, y1) {
    this.poles.push({ x, z, r, y0, y1 })
  }

  // Puts every moving box where it is at server time t (seconds).
  setTime(t) {
    this.time = t
    for (const b of this.blinking) b.off = !blows(b.blink, t)
    for (let i = 0; i < this.moving.length; i++) {
      const b = this.moving[i]
      const h = b.home
      if (b.move) offsetAt(b.move, t, off)
      else off.x = off.y = off.z = 0
      off.y -= b.drop
      b.x0 = h.x + off.x - h.w / 2
      b.x1 = h.x + off.x + h.w / 2
      b.z0 = h.z + off.z - h.d / 2
      b.z1 = h.z + off.z + h.d / 2
      b.y0 = h.y0 + off.y
      b.y1 = h.y1 + off.y
    }
  }

  inWater(x, z) {
    const w = this.water
    return !!w && x > w.x0 && x < w.x1 && z > w.z0 && z < w.z1
  }

  // Speed the water itself has at a point (m/s), added into out.
  flow(x, z, out) {
    out.x = out.z = 0
    for (const o of this.zones) {
      if (o.r) {
        // A whirlpool: round and inward
        const dx = x - o.x
        const dz = z - o.z
        const d = Math.hypot(dx, dz)
        if (d > o.r || d < 0.3) continue
        const k = Math.min(1, (o.r - d) / (o.r * 0.35)) * Math.min(1, d / 2)
        out.x += ((-dz / d) * o.spin - (dx / d) * o.pull) * k
        out.z += ((dx / d) * o.spin - (dz / d) * o.pull) * k
      } else if (x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) {
        const wave = o.period ? Math.max(0, Math.sin(((this.time / o.period + (o.phase ?? 0)) * Math.PI * 2))) : 1
        out.x += o.vx * wave
        out.z += o.vz * wave
      }
    }
    return out
  }

  // Pushes the circle (p.x, p.z) out of everything between the feet and the head. `step` = ledges
  // this high do not count. Returns true when something was touched.
  resolve(p, r, height, step) {
    let touched = false
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.boxes.length; i++) {
        const b = this.boxes[i]
        if (b.off || p.y + step >= b.y1 || p.y + height <= b.y0) continue
        const cx = p.x < b.x0 ? b.x0 : p.x > b.x1 ? b.x1 : p.x
        const cz = p.z < b.z0 ? b.z0 : p.z > b.z1 ? b.z1 : p.z
        const dx = p.x - cx
        const dz = p.z - cz
        const d2 = dx * dx + dz * dz
        if (d2 >= r * r) continue
        touched = true
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2)
          p.x = cx + (dx / d) * r
          p.z = cz + (dz / d) * r
        } else {
          const l = p.x - b.x0
          const rr = b.x1 - p.x
          const n = p.z - b.z0
          const s = b.z1 - p.z
          const m = Math.min(l, rr, n, s)
          if (m === l) p.x = b.x0 - r
          else if (m === rr) p.x = b.x1 + r
          else if (m === n) p.z = b.z0 - r
          else p.z = b.z1 + r
        }
      }
      for (let i = 0; i < this.poles.length; i++) {
        const c = this.poles[i]
        if (p.y + step >= c.y1 || p.y + height <= c.y0) continue
        const dx = p.x - c.x
        const dz = p.z - c.z
        const min = r + c.r
        const d2 = dx * dx + dz * dz
        if (d2 >= min * min) continue
        touched = true
        const d = Math.sqrt(d2) || 1e-4
        p.x = c.x + (dx / d) * min
        p.z = c.z + (dz / d) * min
      }
    }
    return touched
  }

  // The box under the feet (its top is the ground), or null over nothing.
  boxUnder(x, y, z, r, step) {
    let best = null
    const k = r * 0.7
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i]
      if (b.off || b.y1 > y + step || (best && b.y1 <= best.y1)) continue
      if (x > b.x0 - k && x < b.x1 + k && z > b.z0 - k && z < b.z1 + k) best = b
    }
    return best
  }

  // Lowest ceiling above the head, or Infinity.
  ceiling(x, y, z, r) {
    let c = Infinity
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i]
      if (b.off || b.y0 < y || b.y0 >= c) continue
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) c = b.y0
    }
    return c
  }

  // The nearest edge a swimmer at (x, z) could climb: fills out { box, nx, nz, d } (n points at the box).
  ledgeNear(x, z, reach, maxTop, out) {
    out.box = null
    let best = reach
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i]
      if (!b.ledge || b.off || b.y1 > maxTop || b.y1 < maxTop - 2.2) continue
      const cx = x < b.x0 ? b.x0 : x > b.x1 ? b.x1 : x
      const cz = z < b.z0 ? b.z0 : z > b.z1 ? b.z1 : z
      const dx = cx - x
      const dz = cz - z
      const d = Math.hypot(dx, dz)
      if (d >= best || d < 1e-6) continue
      best = d
      out.box = b
      out.d = d
      out.nx = dx / d
      out.nz = dz / d
    }
    return out.box !== null
  }

  // First box between two points as a 0..1 fraction (1 = clear). For the camera.
  segment(ax, ay, az, bx, by, bz) {
    const d = [bx - ax, by - ay, bz - az]
    let best = 1
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i]
      if (b.noCamera || b.off) continue
      let t0 = 0
      let t1 = best
      let miss = false
      for (let k = 0; k < 3 && !miss; k++) {
        const a = k === 0 ? ax : k === 1 ? ay : az
        const lo = k === 0 ? b.x0 : k === 1 ? b.y0 : b.z0
        const hi = k === 0 ? b.x1 : k === 1 ? b.y1 : b.z1
        if (Math.abs(d[k]) < 1e-6) miss = a < lo || a > hi
        else {
          const u = (lo - a) / d[k]
          const v = (hi - a) / d[k]
          t0 = Math.max(t0, Math.min(u, v))
          t1 = Math.min(t1, Math.max(u, v))
          miss = t0 > t1
        }
      }
      if (!miss && t0 > 0 && t0 < best) best = t0
    }
    return best
  }
}
