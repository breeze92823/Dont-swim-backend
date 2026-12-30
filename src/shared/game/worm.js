// The worm's mind. One state at a time. It takes swimmers, whoever jumps over the gap it lies under,
// and whoever stands about at an edge; it shakes people off pipes. Never without a sign first, and
// never anybody in the middle of a floor or on the first and last shore. Runs on the
// server for a stage with players in it (and in the browser when playing alone). No drawing in here.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { Nav } from './nav.js'

// hunt: m/s. hear: multiplies every hearing distance. notice: s next to a quiet swimmer before it
// knows. chase: least s between noticing and rising to strike. warn: s it shows its open mouth first.
// prowl: m/s on its way to an ambush. leap: s between two attempts on people who stay dry.
// loiter: s somebody can stand at an edge before it comes for them.
// These are for Stage 1; levelAt() makes it worse with every stage.
export const LEVELS = {
  easy: { hunt: 5.5, hear: 1, notice: 1.4, chase: 1.9, warn: 1, prowl: 6.5, leap: [13, 22], loiter: 6 },
  medium: { hunt: 5.8, hear: 1.15, notice: 1.25, chase: 1.75, warn: 0.95, prowl: 7, leap: [11, 18], loiter: 5.5 },
  hard: { hunt: 6.1, hear: 1.3, notice: 1.1, chase: 1.6, warn: 0.9, prowl: 7.5, leap: [9, 15], loiter: 5 },
}
export const LEAST_WARNING = 0.6
// Most of the change comes by Stage 6, the rest by Stage 20.
export function levelAt(door, stage = 1) {
  const L = LEVELS[door] ?? LEVELS.easy
  const a = Math.min(1, Math.max(0, stage - 1) / 5) ** 0.65
  const b = Math.min(1, Math.max(0, stage - 6) / 14)
  const k = 1 - 0.3 * a - 0.2 * b
  return {
    hunt: L.hunt + 1.5 * a + 0.6 * b,
    hear: L.hear * (1 + 0.25 * a + 0.1 * b),
    notice: L.notice * (1 - 0.25 * a - 0.1 * b),
    chase: L.chase * (1 - 0.2 * a - 0.08 * b),
    warn: Math.max(LEAST_WARNING, L.warn - 0.4 * a),
    prowl: L.prowl + 1.5 * a + 0.5 * b,
    leap: L.leap.map((s) => s * k),
    loiter: L.loiter * k,
    sulk: 1 - 0.7 * a, // how long it keeps away after somebody got out in time
  }
}

// How far away (m) each thing is heard.
export const NOISE = { flare: 24, still: 8, swim: 14, sprint: 26, under: 9, splash: 18, pebble: 32, wheel: 40 }

const LURK_SPEED = 2
const SEEK_SPEED = 3.4
const SHADOW_SPEED = 4.6 // deep down and unseen, keeping up with somebody
const CATCH_UP = 8
const LUNGE_SPEED = 11.5
const LUNGE_TIME = 0.55
const STRIKE_FROM = 5.6 // m
const KEEP_OFF = 4.2 // m
const TOO_CLOSE = 3 // m: it does not come up closer than this
const REACH = 1.5 // m from the head's middle to the swimmer's chest
const TURN = 2.6 // rad/s
const DEEP = -3.1
const WATCH_EVERY = [45, 120] // s
const FIRST_WATCH = [9, 20]
const LEAP_TIME = 0.4 // s from under the water to somebody in the air
const LEAP_FROM = 4 // m: jumps this near to where it lies are worth a try
const LEAP_REACH = 1.45
const FEINT = 0.22 // of all leaps are only meant to frighten
const EDGE_REACH = 3.1 // m from where it stands: whoever steps back in time is safe
const BACK = 0.55 // s to slide back under

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const spot = { x: 0, z: 0 }
const push = { x: 0, y: -2, z: 0 }

export const isSwimming = (p) => p.mode === 'swim'

export class Worm {
  // nav: the map of this hall's water, if it was made before.
  constructor(solids, { level = 'easy', rand = Math.random, nav = null, small = false, stage = 1, hops = [], calmEnds = 9 } = {}) {
    this.solids = solids
    this.nav = nav ?? new Nav(solids)
    this.level = levelAt(level, stage)
    this.hops = hops // hopsOf(course)
    this.calmEnds = calmEnds // m of shore at both ends where nobody is attacked on dry floor
    this.teach = stage === 1 // the first leap at everybody misses, to show what it can do
    this.taught = new Set()
    this.leapIn = this.level.leap[0] * 0.6
    this.mercy = 0 // 0..1: it loses interest where the same people keep dying
    this.idle = new Map() // id -> s spent standing about at an edge
    this.small = small // a younger, slower one
    if (small) this.level = { ...this.level, hunt: this.level.hunt * 0.86, hear: this.level.hear * 0.8, leap: this.level.leap.map((s) => s * 1.5) }
    this.rand = rand
    const c = this.farCell(0, 0, 50)
    this.x = this.nav.xOf(c)
    this.z = this.nav.zOf(c)
    this.y = DEEP // above the water's surface, wherever that is
    this.yaw = 0
    this.speed = 0
    this.state = 'lurk'
    this.t = 0 // s in this state
    this.mouth = 0 // 0 shut .. 1 wide open
    this.tilt = 0
    this.target = '' // player id
    this.goalX = this.x
    this.goalZ = this.z
    this.goalFor = 0
    this.calm = 6 // s during which it hardly listens
    this.deaf = 0 // s busy with a noise
    this.trust = 1 // how readily it believes a pebble
    this.watchIn = this.between(FIRST_WATCH)
    this.backIn = 8
    this.hold = 0
    this.attention = new Map() // id -> 0..1
    this.chased = new Map() // id -> how much it has been picked on lately
    this.events = [] // { type, id, x, z }: the owner empties it
  }

  between([a, b]) {
    return a + this.rand() * (b - a)
  }
  say(type, id = this.target) {
    this.events.push({ type, id, x: this.x, z: this.z })
  }
  go(state) {
    this.state = state
    if (state !== 'leap' && state !== 'snatch' && state !== 'feast') this.fromX = this.fromZ = undefined
    this.t = 0
  }
  farCell(x, z, far) {
    const { cells } = this.nav
    let best = cells[0]
    for (let i = 0; i < 24; i++) {
      const c = cells[Math.floor(this.rand() * cells.length)]
      const d = Math.hypot(this.nav.xOf(c) - x, this.nav.zOf(c) - z)
      if (d > far) return c
      if (d > Math.hypot(this.nav.xOf(best) - x, this.nav.zOf(best) - z)) best = c
    }
    return best
  }

  // Something was heard at (x, z). kind: 'splash' | 'pebble'.
  hear(x, z, kind) {
    if (Math.hypot(x - this.x, z - this.z) > NOISE[kind] * this.level.hear) return false
    const s = this.state
    if (s === 'strike' || s === 'feast' || s === 'watch' || s === 'leap' || s === 'snatch' || s === 'shake') return false
    if (kind === 'pebble') {
      const fooled = this.rand() < this.trust
      this.trust *= 0.6
      if (!fooled) return false
      this.deaf = 3.5
    } else if (s !== 'lurk') return false
    this.target = ''
    this.goalX = x
    this.goalZ = z
    this.go('investigate')
    this.say('investigate')
    return true
  }

  // A wheel squeals: it knows that somebody is busy there, and what they will do next.
  called(x, z) {
    this.leapIn = Math.min(this.leapIn, 0.5)
    this.calm = 0
    this.hear(x, z, 'wheel')
  }
  // Woken: it comes, and it is not in the mood to be fooled.
  rouse(x, z) {
    this.calm = 0
    this.deaf = 0
    this.trust = 0.3
    if (this.state !== 'lurk' && this.state !== 'investigate' && this.state !== 'stalk') return
    this.target = ''
    this.goalX = x
    this.goalZ = z
    for (const [id, a] of this.attention) this.attention.set(id, Math.max(a, 0.7))
    this.go('investigate')
    this.say('roused')
  }

  // Something bright and hot came down next to it.
  fright(x, z, reach) {
    if (Math.hypot(x - this.x, z - this.z) > reach || this.state === 'feast' || (this.state === 'strike' && this.lunging) || this.state === 'leap') return false
    this.go('lose')
    this.t = 2.2 // no staring: straight down
    this.hold = 0
    this.calm = 7
    this.say('fright')
    return true
  }

  // players: everyone in this stage's hall or tunnel: { id, x, y, z, vx, vz, facing, mode, under,
  // sprinting, safe }. safe = just came back, or paused.
  step(dt, players) {
    this.t += dt
    this.slow = Math.max(0, (this.slow ?? 0) - dt) // wrapped in bubbles
    this.calm = Math.max(0, this.calm - dt)
    this.deaf = Math.max(0, this.deaf - dt)
    this.trust = Math.min(1, this.trust + dt * 0.03)
    // Somebody plays the worm: they steer, the rules about warnings and swimmers stay.
    if (this.driver && this.state !== 'strike' && this.state !== 'feast') return this.driven(dt, players)
    this.leapIn -= dt
    this.listen(dt, players)
    this.loiter(dt, players)
    const target = this.target ? players.find((p) => p.id === this.target) : null
    this[this.state](dt, players, target)
  }

  listen(dt, players) {
    const L = this.level
    for (const id of this.attention.keys()) if (!players.some((p) => p.id === id)) this.attention.delete(id)
    for (const [id, v] of this.chased) (v < 0.02 ? this.chased.delete(id) : this.chased.set(id, v * Math.exp(-dt / 40)))
    let swimmers = 0
    for (const p of players) if (isSwimming(p)) swimmers++
    const company = swimmers > 1
    let best = null
    let most = 0
    for (const p of players) {
      let a = this.attention.get(p.id) ?? 0
      if (!isSwimming(p) || p.safe) {
        // Out of the water it still remembers for a while, so one swim after another is a gamble.
        this.attention.set(p.id, p.safe ? 0 : Math.max(0, Math.min(a, 0.9) - dt * 0.06))
        continue
      }
      const v = Math.hypot(p.vx, p.vz)
      const r = (p.under ? NOISE.under : p.sprinting ? NOISE.sprint : v > 0.6 ? NOISE.swim : NOISE.still) * L.hear * (p.quiet ?? 1)
      const d = Math.hypot(p.x - this.x, p.z - this.z)
      if (d < r) a = Math.min(1.2, a + (dt / (L.notice * (1 + 2 * this.mercy))) * Math.min(1, 1.7 * (1 - d / r)) * (p.sprinting ? 1.5 : 1) * (this.calm > 0 ? 0.3 : 1) / (company ? 1 + 0.6 * (this.chased.get(p.id) ?? 0) : 1))
      else a = Math.max(0, a - dt * 0.35)
      this.attention.set(p.id, a)
      // Loud and close wins, but it does not pick on the same one every time.
      const score = a * (1.4 - d / 40) / (1 + 1.5 * (this.chased.get(p.id) ?? 0))
      if (a >= 1 && score > most) {
        most = score
        best = p
      }
    }
    if (best && !this.deaf && (this.state === 'lurk' || this.state === 'investigate' || this.state === 'stalk' || this.state === 'prowl' || this.state === 'ambush')) {
      this.target = best.id
      this.chased.set(best.id, (this.chased.get(best.id) ?? 0) + 1)
      // It was lying in wait here: half of the chase is over already.
      const ready = this.state === 'ambush'
      this.go('hunt')
      if (ready) this.t = this.level.chase * 0.5
      this.say('notice')
    }
  }

  // --- People who stay dry ------------------------------------------------------------------------------
  // On a floor or in the air, in the hall proper, and not just come back.
  fair(p) {
    return !p.safe && !isSwimming(p) && p.z < -this.calmEnds && p.z > this.solids.water.z0 + this.calmEnds
  }
  // Who has been standing at the edge of the water, and for how long.
  loiter(dt, players) {
    for (const id of this.idle.keys()) if (!players.some((p) => p.id === id)) this.idle.delete(id)
    for (const p of players) {
      const was = this.idle.get(p.id) ?? 0
      const still = this.fair(p) && p.mode === 'ground' && Math.hypot(p.vx, p.vz) < 2.5 && this.edge(p)
      this.idle.set(p.id, still ? was + dt : Math.max(0, was - dt * 3))
    }
  }
  // Open water within reach of somebody on a floor that stands still: the cell, or 0.
  edge(p) {
    const on = p.on
    if (on && (on.move || on.sinks || (on.y0 > -1 && !on.pipe))) return 0
    // From beside a pipe, not from right under it.
    const c = on?.pipe ? this.nav.near(p.x + (this.x > p.x ? 2 : -2), p.z, 4) : this.nav.near(p.x, p.z, 4)
    return Math.hypot(this.nav.xOf(c) - p.x, this.nav.zOf(c) - p.z) < EDGE_REACH - 0.25 ? c : 0
  }
  // Is there a floor over its head?
  roofed(x = this.x, z = this.z) {
    const b = this.solids.boxUnder(x, 3.5, z, 0.8, 0)
    return !!b && b.y1 > -1
  }
  // Picks somebody and a place to wait for them. -> true when it has gone.
  plan(players) {
    this.leapIn = 0.8
    const dry = players.filter((p) => this.fair(p))
    if (!dry.length || players.some((p) => isSwimming(p) && !p.safe)) return false
    const p = dry[Math.floor(this.rand() * dry.length)]
    const idle = (this.idle.get(p.id) ?? 0) > this.level.loiter
    let x
    let z
    let how = ''
    if (idle) {
      const c = this.edge(p)
      if (!c) return false
      x = this.nav.xOf(c)
      z = this.nav.zOf(c)
      how = 'edge'
    } else if (p.on?.pipe) {
      x = p.x + p.vx * 0.5
      z = p.z + p.vz * 0.5
      how = 'pipe'
    } else {
      const h = this.hopAhead(p)
      if (!h) return false
      x = h.x
      z = h.z
      how = 'hop'
    }
    this.goalX = x
    this.goalZ = z
    this.how = how
    this.target = p.id
    this.go('prowl')
    return true
  }
  // The next gap on somebody's way that it can reach before they do.
  hopAhead(p) {
    let at = null
    let atD = 20
    for (const h of this.hops) {
      const d = Math.hypot(h.x - p.x, h.z - p.z)
      if (d < atD) {
        atD = d
        at = h
      }
    }
    if (!at) return null
    let best = null
    let bestD = 34
    for (const h of this.hops) {
      if (h.r !== at.r || h.i < at.i) continue
      const d = Math.hypot(h.x - p.x, h.z - p.z)
      const mine = Math.hypot(h.x - this.x, h.z - this.z)
      if (d > bestD || d < 3 || d / 4.4 < mine / this.level.prowl + this.level.warn) continue
      const c = this.nav.near(h.x, h.z)
      if (Math.hypot(this.nav.xOf(c) - h.x, this.nav.zOf(c) - h.z) > 2.6) continue
      bestD = d
      best = h
    }
    return best
  }
  rest(k = 1) {
    this.leapIn = this.between(this.level.leap) * k * (1 + 3 * this.mercy)
    this.goalFor = 0
    this.go('lurk')
  }

  // On its way to the ambush: deep, dark and without a sound.
  prowl(dt, players, target) {
    this.jaw(dt, 0)
    this.tilt *= Math.exp(-3 * dt)
    if (!target || target.safe || this.t > 9 || (!this.fair(target) && this.how !== 'hop')) return this.rest(0.3)
    if (this.how === 'pipe') {
      if (target.mode === 'ground' && !target.on?.pipe) return this.rest(0.15)
      this.goalX = target.x + target.vx * 0.4
      this.goalZ = target.z + target.vz * 0.4
    } else if (this.how === 'edge') {
      const c = this.edge(target)
      if (!c || !(this.idle.get(target.id) > 0)) return this.rest(0.25)
      this.goalX = this.nav.xOf(c)
      this.goalZ = this.nav.zOf(c)
    }
    if (this.swim(dt, this.goalX, this.goalZ, this.level.prowl, DEEP) > (this.how === 'pipe' ? 1.8 : 0.9)) return
    if (this.how !== 'pipe' && this.roofed()) return this.rest(0.2)
    this.hold = 3.5 + this.rand() * 4
    this.go({ hop: 'ambush', edge: 'snatch', pipe: 'shake' }[this.how])
    this.say({ hop: 'shadow', edge: 'warn', pipe: 'tremble' }[this.how])
  }

  // Under a gap, just out of sight: bubbles and a dark shape are the sign. Whoever jumps now...
  ambush(dt, players, target) {
    this.speed = 0
    this.depth(dt, -1.35, 2.4)
    if (target) this.face(dt, target, 3)
    if (this.t > this.hold || !target || Math.hypot(target.x - this.x, target.z - this.z) > 24) return this.rest(0.4)
    if (this.t < this.level.warn || this.roofed()) return
    for (const p of players) {
      if (p.mode !== 'air' || !this.fair(p) || !this.solids.inWater(p.x, p.z)) continue
      const x = p.x + p.vx * LEAP_TIME * 0.8
      const z = p.z + p.vz * LEAP_TIME * 0.8
      if (Math.hypot(x - this.x, z - this.z) > LEAP_FROM || p.y > 4.5) continue
      this.target = p.id
      return this.leapAt(p, x, z)
    }
  }
  leapAt(p, x, z) {
    const first = this.teach && !this.taught.has(p.id)
    this.taught.add(p.id)
    this.feint = first || this.rand() < FEINT
    this.fromX = this.x
    this.fromZ = this.z
    // A feint comes up beside them, close enough to feel.
    const side = this.feint ? (this.rand() < 0.5 ? -1 : 1) * 2.4 : 0
    const d = Math.hypot(p.vx, p.vz) || 1
    this.aimX = x + (p.vz / d) * side
    this.aimZ = z - (p.vx / d) * side
    this.aimY = Math.min(3.4, Math.max(1, p.y + 1 - (this.solids.water?.y ?? 0)))
    this.yaw = Math.atan2(this.aimX - this.x || Math.sin(this.yaw) * 0.01, this.aimZ - this.z || Math.cos(this.yaw) * 0.01)
    this.go('leap')
    this.say('leap')
  }
  // Straight up out of the water, teeth first, and back in.
  leap(dt, players, target) {
    const k = Math.min(1, this.t / LEAP_TIME)
    if (this.t <= LEAP_TIME + 0.12) {
      this.x = this.fromX + (this.aimX - this.fromX) * k
      this.z = this.fromZ + (this.aimZ - this.fromZ) * k
      this.y = -1.35 + (this.aimY + 1.35) * Math.sin((k * Math.PI) / 2)
      this.jaw(dt, 1, 6)
      const off = target && !target.safe && !this.feint && (target.mode === 'air' || isSwimming(target)) && k > 0.45
      if (off && Math.hypot(target.x - this.x, target.z - this.z, target.y + 1 - (this.solids.water?.y ?? 0) - this.y) < LEAP_REACH) this.take()
      return
    }
    if (this.slideBack(dt, LEAP_TIME + 0.12)) return
    this.calm = Math.max(this.calm, 1.5)
    this.rest()
  }
  // After a leap or a snatch: back to where it came from, under water. -> still busy?
  slideBack(dt, since) {
    if (this.t - dt <= since + 0.12) this.say('miss')
    const k = Math.min(1, (dt * 3) / BACK)
    this.x += (this.fromX - this.x) * k
    this.z += (this.fromZ - this.z) * k
    this.jaw(dt, 0, 9)
    this.depth(dt, DEEP, 6)
    if (this.t < since + BACK) return true
    this.x = this.fromX
    this.z = this.fromZ
    return false
  }
  take() {
    this.go('feast')
    this.say('catch')
  }

  // Up beside somebody who has stood at the edge for too long: mouth open, then a snap over the edge.
  snatch(dt, players, target) {
    const warn = Math.max(LEAST_WARNING, this.level.warn)
    this.speed = 0
    if (this.t < warn) {
      this.fromX = this.x
      this.fromZ = this.z
      if (target) this.face(dt, target, 6)
      this.depth(dt, 1.4 + Math.max(0, (target?.y ?? 0.7) - 0.7), 5)
      this.jaw(dt, 1, 1.8)
      this.lunging = false
      this.gone = false
      return
    }
    if (!this.lunging && !this.gone) {
      // Stepped back, or already in the air: it bites at nothing.
      const d = target ? Math.hypot(target.x - this.x, target.z - this.z) : 99
      this.lunging = !!target && this.fair(target) && d < EDGE_REACH
      if (!this.lunging) return this.giveUp()
      this.gone = true
      this.aimX = this.x + ((target.x - this.x) / (d || 1)) * Math.max(0, d - 0.7)
      this.aimZ = this.z + ((target.z - this.z) / (d || 1)) * Math.max(0, d - 0.7)
      this.aimY = target.y + 1 - (this.solids.water?.y ?? 0)
      this.say('lunge')
    }
    if (this.t < warn + 0.35) {
      const k = Math.min(1, (this.t - warn) / 0.25)
      this.x = this.fromX + (this.aimX - this.fromX) * k
      this.z = this.fromZ + (this.aimZ - this.fromZ) * k
      this.depth(dt, this.aimY, 7)
      if (target && !target.safe && k > 0.5 && Math.hypot(target.x - this.x, target.z - this.z, (target.y + 1 - (this.solids.water?.y ?? 0) - this.y) * 0.7) < LEAP_REACH) this.take()
      return
    }
    this.lunging = false
    if (!this.slideBack(dt, warn + 0.35)) this.rest(0.8)
  }

  // Under a pipe with somebody on it: it trembles, and then comes the blow. A jump in time beats it.
  shake(dt, players, target) {
    const warn = this.level.warn + 0.2
    if (this.t < warn) {
      if (!target || target.safe || (target.mode === 'ground' && !target.on?.pipe)) return this.rest(0.2)
      this.swim(dt, target.x, target.z, this.level.prowl * 0.8, -1.8)
      this.gone = false
      return
    }
    if (!this.gone) {
      this.gone = true
      this.calm = 0
      this.say('ram')
      // Whoever falls in now has its full attention.
      if (target) this.attention.set(target.id, 0.6)
    }
    this.depth(dt, this.t < warn + 0.2 ? 0.1 : DEEP, 7)
    if (this.t > warn + 0.9) this.rest(0.7)
  }

  // --- Moving -------------------------------------------------------------------------------------
  // Swims toward a point round the platforms. Returns the length of the way that is left.
  swim(dt, x, z, speed, y) {
    const way = this.nav.next(this.x, this.z, x, z, spot)
    this.steer(dt, spot.x, spot.z, Math.min(speed, 0.6 + way * 2.5))
    this.depth(dt, y)
    return way
  }
  // Toward somebody, but no nearer than `off` metres; closer than that it backs away.
  approach(dt, p, off, speed, y) {
    const dx = this.x - p.x
    const dz = this.z - p.z
    const d = Math.hypot(dx, dz)
    if (d > off - 0.7) return this.swim(dt, p.x, p.z, clamp((d - off) * 3, 0, speed), y)
    // Whichever way out has the most open water, starting with straight back.
    const back = d > 0.3 ? Math.atan2(dx, dz) : this.yaw
    let bx = this.x
    let bz = this.z
    let best = d
    for (const a of [0, 0.7, -0.7, 1.4, -1.4]) {
      const x = p.x + Math.sin(back + a) * off
      const z = p.z + Math.cos(back + a) * off
      const c = this.nav.near(x, z)
      const far = Math.hypot(this.nav.xOf(c) - p.x, this.nav.zOf(c) - p.z)
      if (far <= best + 0.4) continue
      best = far
      bx = this.nav.xOf(c)
      bz = this.nav.zOf(c)
      if (far > off - 0.8) break
    }
    // Backwards, still looking at them.
    const m = Math.hypot(bx - this.x, bz - this.z)
    this.face(dt, p, 3)
    this.speed = 0
    if (m > 0.05) {
      const go = Math.min(m, 3.4 * dt)
      push.x = this.x + ((bx - this.x) / m) * go
      push.z = this.z + ((bz - this.z) / m) * go
      push.y = -2.5
      this.solids.resolve(push, 0.7, 1.2, 0)
      this.x = push.x
      this.z = push.z
    }
    this.depth(dt, Math.min(y, -1.6))
    return d
  }
  steer(dt, x, z, speed, turn = TURN) {
    const want = Math.atan2(x - this.x, z - this.z)
    const off = wrap(want - this.yaw)
    this.yaw = wrap(this.yaw + clamp(off, -turn * dt, turn * dt))
    // Slows down to take a sharp corner.
    const s = speed * (this.slow > 0 ? 0.45 : 1) * Math.max(0.25, Math.cos(Math.min(Math.PI / 2, Math.abs(off))))
    this.speed += clamp(s - this.speed, -12 * dt, 6 * dt)
    this.advance(dt)
  }
  advance(dt) {
    push.x = this.x + Math.sin(this.yaw) * this.speed * dt
    push.z = this.z + Math.cos(this.yaw) * this.speed * dt
    push.y = -2.5
    this.solids.resolve(push, 0.7, 1.2, 0)
    const w = this.solids.water
    this.x = clamp(push.x, w.x0 + 0.9, w.x1 - 0.9)
    this.z = clamp(push.z, w.z0 + 0.9, w.z1 - 0.9)
  }
  depth(dt, y, rate = 1.8) {
    this.y += clamp(y - this.y, -rate * dt, rate * dt)
  }
  face(dt, p, rate = 2) {
    this.yaw = wrap(this.yaw + clamp(wrap(Math.atan2(p.x - this.x, p.z - this.z) - this.yaw), -rate * dt, rate * dt))
  }
  jaw(dt, v, rate = 4) {
    this.mouth += clamp(v - this.mouth, -rate * dt, rate * dt)
  }

  // --- States ---------------------------------------------------------------------------------------
  // Deep and slow, never far from somebody. Now and then its back breaks the surface.
  lurk(dt, players) {
    this.jaw(dt, 0)
    this.tilt *= Math.exp(-3 * dt)
    this.goalFor -= dt
    if (this.leapIn <= 0 && !this.calm && this.plan(players)) return
    // Somebody in the water draws it closer, long before it knows exactly where they are.
    let wet = null
    for (const p of players) if (isSwimming(p) && !p.safe && (!wet || Math.hypot(p.x - this.x, p.z - this.z) < Math.hypot(wet.x - this.x, wet.z - this.z))) wet = p
    if (wet && !this.calm) {
      this.goalX = wet.x
      this.goalZ = wet.z
      this.goalFor = 0
      // Never underneath anybody: it waits a little way off.
      return this.approach(dt, wet, 6, this.level.prowl * 0.75, DEEP)
    }
    if (players.length && (this.goalFor <= 0 || Math.hypot(this.goalX - this.x, this.goalZ - this.z) < 2)) {
      const p = players[Math.floor(this.rand() * players.length)]
      for (let i = 0; i < 80; i++) {
        const c = this.nav.cells[Math.floor(this.rand() * this.nav.cells.length)]
        const d = Math.hypot(this.nav.xOf(c) - p.x, this.nav.zOf(c) - p.z)
        this.goalX = this.nav.xOf(c)
        this.goalZ = this.nav.zOf(c)
        // Rather ahead of them, toward the way out, than behind.
        if (d > 6 && d < 16 && (this.goalZ < p.z - 3 || i > 50)) break
      }
      this.goalFor = 2.5 + this.rand() * 4
    }
    this.backIn -= dt
    if (this.backIn < -3.5) this.backIn = 9 + this.rand() * 14
    const near = players.reduce((m, p) => Math.min(m, Math.hypot(p.x - this.x, p.z - this.z)), 99)
    this.swim(dt, this.goalX, this.goalZ, near > 20 ? CATCH_UP : near > 11 ? this.level.prowl : LURK_SPEED, this.backIn < 0 ? -0.75 : DEEP)

    this.watchIn -= dt
    if (this.watchIn > 0) return
    // Somebody who stands about, not somebody running past.
    const dry = players.filter((p) => !isSwimming(p) && !p.safe && p.z < -4 && Math.hypot(p.vx, p.vz) < 3)
    if (!dry.length || players.some(isSwimming)) return (this.watchIn = 1)
    const p = dry[Math.floor(this.rand() * dry.length)]
    const front = this.rand() < 0.75
    for (let i = 0; i < 60; i++) {
      const a = p.facing + (front ? (this.rand() - 0.5) * 1.5 : this.rand() * 6.3)
      const d = 5.5 + this.rand() * 6
      const x = p.x + Math.sin(a) * d
      const z = p.z + Math.cos(a) * d
      if (!this.solids.inWater(x, z) || !this.nav.open[this.nav.at(x, z)]) continue
      this.goalX = x
      this.goalZ = z
      this.target = p.id
      return this.go('stalk')
    }
    this.watchIn = 4
  }

  // On its way, deep down, to somebody it wants to look at.
  stalk(dt, players, target) {
    if (!target || this.t > 14) {
      this.watchIn = 12
      return this.go('lurk')
    }
    if (this.swim(dt, this.goalX, this.goalZ, SHADOW_SPEED, DEEP) > 0.9) return
    if (isSwimming(target) || Math.hypot(target.x - this.x, target.z - this.z) > 17) {
      this.watchIn = 6
      return this.go('lurk')
    }
    this.hold = 3 + this.rand() * 3
    this.go('watch')
    this.say('rise')
  }

  // The signature: it comes up, looks at somebody who is safe, tilts its head, and goes. No attack.
  watch(dt, players, target) {
    this.speed = 0
    if (target) this.face(dt, target, this.t < 1 ? 4 : 1.4)
    const down = this.t > 1.6 + this.hold
    this.depth(dt, down ? DEEP : 1.75, down ? 2.4 : 2.3)
    const lean = this.t > 2.4 && !down ? 0.42 : 0
    this.tilt += (lean - this.tilt) * (1 - Math.exp(-1.8 * dt))
    this.jaw(dt, this.t > 2 && !down ? 0.22 : 0, 0.5)
    if (down && this.y <= DEEP + 0.3) {
      this.say('sink')
      this.watchIn = this.between(WATCH_EVERY)
      this.calm = Math.max(this.calm, 3)
      this.goalFor = 0
      this.go('lurk')
    }
  }

  investigate(dt, players) {
    this.jaw(dt, 0.1)
    if (this.leapIn <= 0 && !this.deaf && this.t > 1.5 && this.plan(players)) return
    this.target = ''
    const way = this.swim(dt, this.goalX, this.goalZ, SEEK_SPEED, -0.9)
    if (way < 1.6 || this.t > 9) {
      this.hold += dt
      if (this.hold > 2 || this.t > 11) {
        this.hold = 0
        this.goalFor = 0
        this.go('lurk')
      }
    } else this.hold = 0
  }

  // It knows. The wake, the music and the heartbeat are the first warning.
  hunt(dt, players, target) {
    this.jaw(dt, 0.25)
    if (!target || target.safe || !isSwimming(target)) return this.giveUp()
    // Closes in, then keeps a few metres off until it strikes: its open mouth has to be seen.
    const way = this.approach(dt, target, KEEP_OFF, this.level.hunt * (1 - 0.3 * this.mercy), -0.55)
    if (this.t > 16) return this.giveUp()
    if (this.t < this.level.chase * (1 + this.mercy) || way > STRIKE_FROM + 3) return
    const d = Math.hypot(target.x - this.x, target.z - this.z)
    if (d < STRIKE_FROM && d > TOO_CLOSE && this.nav.clear(this.x, this.z, target.x, target.z, 0.1)) {
      this.go('strike')
      this.say('warn')
    }
  }
  giveUp() {
    this.go('lose')
    this.hold = this.rand() < 0.45 ? 1 : 0 // will it snap?
    this.say('lost')
  }

  // Up out of the water with its mouth open (the second warning), then one straight lunge.
  strike(dt, players, target) {
    const warn = Math.max(LEAST_WARNING, this.level.warn)
    if (this.t < warn) {
      if (!target || target.safe || !isSwimming(target)) return this.giveUp()
      // Keeps up with somebody who swims away, at a distance.
      const near = Math.hypot(target.x - this.x, target.z - this.z)
      this.steer(dt, target.x, target.z, clamp((near - KEEP_OFF + 0.4) * 3, 0, this.level.hunt * 0.6), 5)
      this.depth(dt, 1.75, 3.4)
      this.jaw(dt, 1, 1.8)
      this.aimX = target.x + target.vx * 0.2
      this.aimZ = target.z + target.vz * 0.2
      this.aimY = target.y + 1 - (this.solids.water?.y ?? 0)
      this.lunging = false
      return
    }
    if (!this.lunging) {
      this.lunging = true
      this.yaw = Math.atan2(this.aimX - this.x, this.aimZ - this.z)
      this.left = Math.hypot(this.aimX - this.x, this.aimZ - this.z) + 0.8
      this.speed = LUNGE_SPEED
      this.say('lunge')
    }
    if (this.t < warn + LUNGE_TIME && this.left > 0) {
      this.advance(dt)
      this.left -= this.speed * dt
      this.depth(dt, this.aimY, 7)
      if (target && isSwimming(target) && !target.safe && Math.hypot(target.x - this.x, target.z - this.z, target.y + 1 - (this.solids.water?.y ?? 0) - this.y) < REACH) {
        this.go('feast')
        return this.say('catch')
      }
      return
    }
    // Missed.
    if (this.speed > 0) this.say('miss')
    this.speed = 0
    this.jaw(dt, 0, 9)
    this.depth(dt, -0.6)
    if (this.t < warn + LUNGE_TIME + 0.9) return
    if (target && isSwimming(target) && !target.safe) {
      this.go('hunt')
      this.t = this.level.chase * 0.5
    } else this.giveUp()
  }

  // driver: { x, z (where to, up to 1 long), fast, lunge, rise, power 0..1 }
  driven(dt, players) {
    const d = this.driver
    const len = Math.hypot(d.x, d.z)
    this.rest = Math.max(0, (this.rest ?? 0) - dt)
    const fast = d.fast && len > 0.2 && d.power > 0 && !d.spent
    d.power = Math.max(0, Math.min(1, d.power + (fast ? -dt / 5 : dt / 9)))
    if (d.power === 0) d.spent = true
    else if (d.power > 0.3) d.spent = false
    this.jaw(dt, 0, 4)
    // The nearest swimmer knows that something is coming before anything can happen to them.
    let near = null
    let most = 12
    for (const p of players) {
      if (!isSwimming(p) || p.safe) continue
      const far = Math.hypot(p.x - this.x, p.z - this.z)
      if (far < most) {
        most = far
        near = p
      }
    }
    const L = this.level.hunt
    // Never right under anybody: it keeps its distance until it strikes.
    const close = near && most < 3.8 && (near.x - this.x) * d.x + (near.z - this.z) * d.z > 0
    if (len > 0.1 && !close) this.steer(dt, this.x + (d.x / len) * 6, this.z + (d.z / len) * 6, (fast ? L * 1.12 : L * 0.74) * Math.min(1, len), 3.2)
    else {
      this.speed *= Math.exp(-3 * dt)
      this.advance(dt)
    }
    if (near?.id !== this.target) {
      this.target = near?.id ?? ''
      this.known = 0
      if (near) this.say('notice')
    } else this.known = (this.known ?? 0) + dt
    this.depth(dt, d.rise && !fast ? 1.1 : near ? -0.75 : -1.5, 2.2)
    const state = near ? 'hunt' : d.rise ? 'watch' : 'lurk'
    if (state !== this.state) {
      if (state === 'watch') this.say('rise')
      this.go(state)
    }
    if (!d.lunge) return
    d.lunge = false
    if (!near || most > 7 || this.known < 1.2 || this.rest > 0 || d.power < 0.3) return
    d.power -= 0.3
    this.rest = 5
    this.go('strike')
    this.say('warn')
  }

  // Too late: they are out. It stares, sometimes snaps its teeth, then swims off.
  lose(dt, players, target) {
    if (this.t < 2.2 && target) {
      this.speed *= Math.exp(-4 * dt)
      this.advance(dt)
      this.face(dt, target)
      this.depth(dt, 1.1, 2)
      if (this.hold && this.t > 1.2) {
        this.hold = 0
        this.mouth = 1
        this.say('snap')
      }
      this.jaw(dt, 0.12, 7)
      return
    }
    this.jaw(dt, 0)
    this.depth(dt, DEEP)
    if (this.t < 2.3) return
    if (this.y > -1.6) return
    this.target = ''
    this.calm = (1.5 + this.rand() * 2.5) * this.level.sulk * (1 + 5 * this.mercy)
    const c = this.farCell(this.x, this.z, 12)
    this.goalX = this.nav.xOf(c)
    this.goalZ = this.nav.zOf(c)
    this.goalFor = 7
    this.go('lurk')
  }

  // Pulls its catch under. Whoever owns the player puts them at the mouth meanwhile.
  feast(dt) {
    this.speed = 0
    if (this.fromX !== undefined) {
      // Taken over a floor or in the air: down where it came up.
      const k = Math.min(1, dt * 6)
      this.x += (this.fromX - this.x) * k
      this.z += (this.fromZ - this.z) * k
    }
    this.jaw(dt, this.t < 0.9 ? 0.85 : 0.2, 5)
    this.depth(dt, -4, 2.6)
    if (this.t < 2) return
    this.attention.clear()
    this.idle.clear()
    if (this.fromX !== undefined) {
      this.x = this.fromX
      this.z = this.fromZ
      this.fromX = this.fromZ = undefined
    }
    this.target = ''
    this.calm = 8 + 10 * this.mercy
    this.rest()
  }
}
