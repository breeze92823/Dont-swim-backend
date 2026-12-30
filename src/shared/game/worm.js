// The worm's mind. One state at a time; it only ever takes players who are swimming. Runs on the
// server for a stage with players in it (and in the browser when playing alone). No drawing in here.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { Nav } from './nav.js'

// hunt: m/s. hear: multiplies every hearing distance. notice: s next to a quiet swimmer before it
// knows. chase: least s between noticing and rising to strike. warn: s it shows its open mouth first.
export const LEVELS = {
  easy: { hunt: 4.8, hear: 1, notice: 1.4, chase: 1.95, warn: 1.1 },
  medium: { hunt: 5.2, hear: 1.15, notice: 1.3, chase: 1.85, warn: 1.05 },
  hard: { hunt: 5.6, hear: 1.3, notice: 1.1, chase: 1.6, warn: 0.95 },
}
export const LEAST_WARNING = 0.8

// How far away (m) each thing is heard.
export const NOISE = { flare: 24, still: 8, swim: 14, sprint: 26, under: 9, splash: 18, pebble: 32 }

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

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const spot = { x: 0, z: 0 }
const push = { x: 0, y: -2, z: 0 }

export const isSwimming = (p) => p.mode === 'swim'

export class Worm {
  // nav: the map of this hall's water, if it was made before.
  constructor(solids, { level = 'easy', rand = Math.random, nav = null, small = false } = {}) {
    this.solids = solids
    this.nav = nav ?? new Nav(solids)
    this.level = LEVELS[level]
    this.small = small // a younger, slower one
    if (small) this.level = { ...this.level, hunt: this.level.hunt * 0.86, hear: this.level.hear * 0.8 }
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
    if (s === 'strike' || s === 'feast' || s === 'watch') return false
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
    if (Math.hypot(x - this.x, z - this.z) > reach || this.state === 'feast' || (this.state === 'strike' && this.lunging)) return false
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
    this.listen(dt, players)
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
      if (d < r) a = Math.min(1.2, a + (dt / L.notice) * Math.min(1, 1.7 * (1 - d / r)) * (p.sprinting ? 1.5 : 1) * (this.calm > 0 ? 0.3 : 1) / (company ? 1 + 0.6 * (this.chased.get(p.id) ?? 0) : 1))
      else a = Math.max(0, a - dt * 0.35)
      this.attention.set(p.id, a)
      // Loud and close wins, but it does not pick on the same one every time.
      const score = a * (1.4 - d / 40) / (1 + 1.5 * (this.chased.get(p.id) ?? 0))
      if (a >= 1 && score > most) {
        most = score
        best = p
      }
    }
    if (best && !this.deaf && (this.state === 'lurk' || this.state === 'investigate' || this.state === 'stalk')) {
      this.target = best.id
      this.chased.set(best.id, (this.chased.get(best.id) ?? 0) + 1)
      this.go('hunt')
      this.say('notice')
    }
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
    // Somebody in the water draws it closer, long before it knows exactly where they are.
    let wet = null
    for (const p of players) if (isSwimming(p) && !p.safe && (!wet || Math.hypot(p.x - this.x, p.z - this.z) < Math.hypot(wet.x - this.x, wet.z - this.z))) wet = p
    if (wet && !this.calm) {
      this.goalX = wet.x
      this.goalZ = wet.z
      this.goalFor = 0
      // Never underneath anybody: it waits a little way off.
      return this.approach(dt, wet, 7, SHADOW_SPEED, DEEP)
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
    this.swim(dt, this.goalX, this.goalZ, near > 24 ? CATCH_UP : near > 13 ? SHADOW_SPEED : LURK_SPEED, this.backIn < 0 ? -0.75 : DEEP)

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

  investigate(dt) {
    this.jaw(dt, 0.1)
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
    const way = this.approach(dt, target, KEEP_OFF, this.level.hunt, -0.55)
    if (this.t > 16) return this.giveUp()
    if (this.t < this.level.chase || way > STRIKE_FROM + 3) return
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
    this.calm = 2 + this.rand() * 3
    const c = this.farCell(this.x, this.z, 12)
    this.goalX = this.nav.xOf(c)
    this.goalZ = this.nav.zOf(c)
    this.goalFor = 7
    this.go('lurk')
  }

  // Pulls its catch under. Whoever owns the player puts them at the mouth meanwhile.
  feast(dt) {
    this.speed = 0
    this.jaw(dt, this.t < 0.9 ? 0.85 : 0.2, 5)
    this.depth(dt, -4, 2.6)
    if (this.t < 2) return
    this.attention.clear()
    this.target = ''
    this.calm = 12
    this.goalFor = 0
    this.go('lurk')
  }
}
