// The parts of a hall that react to players or follow a rhythm: floors that sink or snap, valves and
// the water they move, eggs. Owned by the server; everybody else is told the numbers.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { wheelsOf } from './locks.js'
import { DECK } from './tuning.js'

export const SINK = { rate: 0.55, back: 0.5, deepest: 2.4 } // m/s down while stood on, up again
export const SNAP = { hold: 0.9, gone: 6 } // s a plank holds, s until it is whole again

export class Dynamics {
  constructor(course, solids) {
    this.course = course
    this.solids = solids
    this.floors = course.platforms.filter((p) => p.sink || p.snap).map((p) => ({ p, box: solids.byId[p.id], down: 0, held: 0, gone: 0 }))
    this.valves = (course.valves ?? []).map((v) => ({ ...v, turned: false }))
    this.eggs = (course.eggs ?? []).map((e) => ({ ...e, broken: false }))
    this.level = course.water?.start ?? 0
    this.draw = (course.locks?.slots ?? []).map(() => 0) // where the wheels are: locks.js
    this.open = this.draw.map(() => false)
    this.place()
    this.events = [] // { type, index, x, z }
  }
  place() {
    this.wheels = this.course.locks ? wheelsOf(this.course, this.draw) : []
  }
  // How many locks still bar the way out.
  get left() {
    return this.open.filter((o) => !o).length
  }
  bars() {
    if (this.solids.byId.bars) this.solids.byId.bars.off = !this.left
  }
  // Another place for every wheel, all of them shut.
  shuffle(draw) {
    this.draw = draw
    this.lockUp()
    this.place()
  }
  lockUp() {
    this.open = this.draw.map(() => false)
    this.bars()
  }
  unlock(k, wheel) {
    if (this.open[k] !== false) return false
    this.open[k] = true
    this.bars()
    this.events.push({ type: 'lock', k, left: this.left, x: wheel.x, z: wheel.z })
    return true
  }
  // Where the water wants to be.
  wanted(time) {
    const w = this.course.water
    if (!w) return 0
    if (w.tide) return w.start + (w.tide.to - w.start) * (0.5 - 0.5 * Math.cos((time / w.tide.period) * Math.PI * 2))
    return this.valves.reduce((y, v) => y + (v.turned ? v.water : 0), w.start)
  }
  // bodies: everybody in this hall
  step(dt, time, bodies) {
    for (const f of this.floors) {
      const on = bodies.some((b) => b.on === f.box)
      if (f.p.sink) {
        f.down = Math.max(0, Math.min(f.p.sink.deepest ?? SINK.deepest, f.down + (on ? f.p.sink.rate ?? SINK.rate : -SINK.back) * dt))
        f.box.drop = f.down
      } else if (f.gone > 0) {
        f.gone -= dt
        f.box.off = f.gone > 0
        if (!f.box.off) this.events.push({ type: 'whole', id: f.p.id, x: f.p.x, z: f.p.z })
      } else {
        f.held = on ? f.held + dt : Math.max(0, f.held - dt * 0.5)
        if (f.held > SNAP.hold) {
          f.held = 0
          f.gone = SNAP.gone
          f.box.off = true
          this.events.push({ type: 'snap', id: f.p.id, x: f.p.x, z: f.p.z })
        }
      }
    }
    const want = this.wanted(time)
    const rate = this.course.water?.rate ?? 0.6
    this.level = this.course.water?.tide ? want : this.level + Math.max(-rate * dt, Math.min(rate * dt, want - this.level))
    if (this.solids.water) this.solids.water.y = this.level
    this.eggs.forEach((e, index) => {
      if (e.broken) return
      for (const b of bodies) if (!b.safe && Math.hypot(b.x - e.x, b.z - e.z) < 1.15 && Math.abs(b.y - (e.y ?? DECK)) < 1.6) {
        e.broken = true
        this.events.push({ type: 'egg', index, x: e.x, z: e.z })
        break
      }
    })
  }
  turn(index) {
    const v = this.valves[index]
    if (!v || (v.once && v.turned)) return false
    v.turned = !v.turned
    this.events.push({ type: 'valve', index, x: v.x, z: v.z })
    return true
  }
  // What somebody who arrives now has to know, and what the server sends when it changes.
  save() {
    return { f: this.floors.map((f) => Math.round((f.p.sink ? f.down : f.gone) * 100) / 100), v: this.valves.map((v) => (v.turned ? 1 : 0)), e: this.eggs.map((e) => (e.broken ? 1 : 0)), y: Math.round(this.level * 1000) / 1000, ...(this.draw.length ? { l: this.draw, o: this.open.map((o) => (o ? 1 : 0)) } : {}) }
  }
  // soft: ease toward it, for a copy that also runs by itself.
  load(s, soft = false) {
  this.floors.forEach((f, i) => {
    if (f.p.sink) f.box.drop = f.down = soft ? f.down + ((s.f[i] ?? 0) - f.down) * 0.35 : s.f[i] ?? 0
    else {
      f.gone = s.f[i] ?? 0
      f.box.off = f.gone > 0
    }
  })
  if (s.l) {
    if (s.l.join() !== this.draw.join()) {
      this.draw = s.l
      this.place()
    }
    this.open = s.o.map((o) => !!o)
    this.bars()
  }
  this.valves.forEach((v, i) => (v.turned = !!s.v[i]))
  this.eggs.forEach((e, i) => (e.broken = !!s.e[i]))
  this.level = soft && Math.abs(s.y - this.level) < 0.5 ? this.level + (s.y - this.level) * 0.35 : s.y
  if (this.solids.water) this.solids.water.y = this.level
}
}
