// One game session: who is where, what the worm does, who is caught, what is cleared. The server
// runs it for a room of ten; a browser that is playing alone runs the very same code for one.
// It knows nothing of sockets, screens or databases: they are handed in.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { MEDIC, MONSTER_PAY } from '../economy.js'
import { buy, earn, equip, newProfile } from '../rules.js'
import { doorPay, buyGear, finishEndless, finishStage, gateLeft, openChest, parOf, payGate, perks, spend, upgrade } from './campaign.js'
import { Dynamics } from './dynamics.js'
import { count, find, findIn, roll, todays, welcome } from './daily.js'
import { pickupsOf } from './pickups.js'
import { FLARE, burnFlare, newFlare, tossFlare } from './flare.js'
import { hopsOf } from './hops.js'
import { WHEEL, drawLocks } from './locks.js'
import { Nav } from './nav.js'
import { SPAWN_POINT, SPOTS, areaOf, buildSolids, nextOrigin, routesWalked } from './place.js'
import { HEARTS, caught, comeBack, newRun } from './run.js'
import { ENDLESS, STAGES, VARIANTS, after, courseOf, weekOf } from './stages/index.js'
import { PEBBLE, fly, toss } from './throw.js'
import { HOOK, JET } from './move.js'
import { DECK, MOVE, SWIM } from './tuning.js'
import { Worm } from './worm.js'

export const THINK = 0.05 // s between two steps; every step is also sent out
export const BUBBLE = { reach: 22, every: 24, time: 4.5 }
export const PUSH = { reach: 2.6, every: 2.5, victim: 10, speed: 7.5, power: 13, up: 3.6 }
export const F = { swim: 1, under: 2, sprint: 4, climb: 8, ground: 16, held: 32, dead: 64, safe: 128 } // flags in a snapshot
const HOVER = 1.7 // s in the air with nothing below before it counts as swimming
const r2 = (v) => Math.round(v * 100) / 100
const r3 = (v) => Math.round(v * 1000) / 1000
export const topStage = (g) => (g.cleared >= STAGES.length ? ENDLESS : Math.min(STAGES.length, g.highest))
export const hallId = (stage, hall) => stage * 1000 + hall // tags every message about a hall
const num = (v) => typeof v === 'number' && Number.isFinite(v)

const navs = new Map() // course key -> the worm's map; the same for every session in this process
function navOf(course, solids) {
  if (!navs.has(course.key)) {
    if (navs.size > 60) navs.delete(navs.keys().next().value)
    navs.set(course.key, new Nav(solids))
  }
  return navs.get(course.key)
}

// A hall with somebody in it.
class Hall {
  constructor(core, stage, index) {
    this.course = courseOf(stage, index, core.variant, core.week)
    this.dark = core.lightsOut || this.course.dark || !!this.course.blackout
    this.solids = buildSolids(this.course, true)
    this.dyn = new Dynamics(this.course, this.solids)
    const n = this.course.safe ? 0 : (this.course.worms ?? 1)
    this.worms = Array.from({ length: n }, (_, i) => new Worm(this.solids, { level: core.level, rand: core.rand, nav: navOf(this.course, this.solids), small: i > 0, stage, hops: hopsOf(this.course) }))
    if (this.course.locks) this.dyn.shuffle(drawLocks(this.course, core.rand))
    this.find = findIn(this.course)
    this.floor = new Map(this.course.platforms.map((f, i) => [this.solids.byId[f.id], i]))
    this.flares = [] // lying or flying: { n, by, ...flare }
    this.stones = [] // in the air
    this.idle = 0
    this.sent = ''
  }
}

export class GameCore {
  // send(id, type, message)
  // bank: { profile(id), change(id, action, fn(profile) -> { ok, ... }, keep) -> Promise }: the saves.
  //   keep: a reward; it is never lost, even when it can't be written now.
  constructor({ level = 'easy', lightsOut = false, variant, rand = Math.random, send, bank = solo(), eventMult = () => 1, knobs = () => ({}), withWorm = true }) {
    this.eventMult = eventMult
    this.knobs = knobs
    this.level = level
    this.lightsOut = lightsOut
    this.rand = rand
    this.variant = variant ?? Math.floor(rand() * VARIANTS)
    this.send = send
    this.bank = bank
    this.withWorm = withWorm
    this.week = weekOf(Date.now() / 1000) // stays the same for this game, even over midnight on Sunday
    this.players = new Map()
    this.halls = new Map()
    this.time = 0
    this.serial = 0
  }

  join(id, { name = 'Player', stage = null } = {}) {
    const q = this.bank.profile(id) ?? newProfile()
    const p = {
      id, name, progress: q.game, can: perks(q),
      x: 0, y: DECK, z: 40, vx: 0, vz: 0, facing: 0, mode: 'ground', under: false, sprinting: false, on: null, quiet: 1, safe: true,
      stage: 1, hall: 0, run: newRun(), stones: 3, flare: 0, touched: new Set(), walked: new Map(), clock: 0, started: false,
      through: false, held: 0, dead: false, paused: false, away: false, hover: 0, heardAt: this.time, throwAt: 0, pileAt: 0, pushAt: 0, pushed: new Map(), wrong: 0, streak: 0,
      coins: new Set(), tally: {}, tallyAt: 0, found: 0, swings: 0, hooked: -99, boosted: 0, tank: 0, bubbleAt: 0, useAt: 0, lost: null, work: null, fails: {},
      reached: 1, // the furthest stage of this run: whoever leaves the game starts at Stage 1 again
    }
    this.players.set(id, p)
    this.outfit(p)
    this.enter(p, stage ?? 1, 0)
    // What the pump brought up while they were away, and today's gift.
    void this.deal(p, 'welcome', (g) => welcome(g, Date.now(), earn, this.eventMult()), true)
    return p
  }
  // What a player owns changes what they can do.
  outfit(p) {
    const q = this.bank.profile(p.id)
    if (!q) return
    p.progress = q.game
    p.can = perks(q)
    if (p.today?.stage === p.stage) p.can[p.today.what] = true // out of a chest, for this stage only
    p.quiet = p.can.quiet
    p.powerPushes = q.game.gear.powerPush ?? 0
    this.send(p.id, 'me', { can: p.can, profile: q })
  }
  // One change to the save, and the player told how it went.
  async deal(p, action, fn, keep = false) {
    const r = await this.bank.change(p.id, action, fn, keep)
    if (this.players.get(p.id) !== p) return r
    this.outfit(p)
    this.send(p.id, 'deal', { ...r, action })
    return r
  }
  // Back after a lost connection: the same place, as it is now.
  again(p) {
    const h = this.hallOf(p)
    this.send(p.id, 'place', { stage: p.stage, hall: p.hall, x: r2(p.x), y: r2(p.y), z: r2(p.z), facing: p.facing, hearts: p.run.hearts, stones: p.stones, flare: p.flare, again: true, dead: p.dead, clock: p.clock, reached: p.reached, ...this.scene(h) })
  }
  leave(id) {
    if (this.monster?.id === id) {
      const w = this.halls.get(`${this.monster.stage}/${this.monster.hall}`)?.worms[0]
      if (w) w.driver = null
      this.monster = null
    }
    this.players.delete(id)
    for (const p of this.players.values()) p.pushed.delete(id)
  }

  // Makes a hall's map of the water before anybody walks in.
  prepare(stage, hall) {
    const c = courseOf(stage, hall, this.variant, this.week)
    if (!c.safe && !navs.has(c.key)) navOf(c, buildSolids(c, true))
  }
  hallOf(p) {
    const key = `${p.stage}/${p.hall}`
    if (!this.halls.has(key)) this.halls.set(key, new Hall(this, p.stage, p.hall))
    return this.halls.get(key)
  }
  *mates(p) {
    for (const q of this.players.values()) if (q.stage === p.stage && q.hall === p.hall) yield q
  }
  tell(stage, hall, type, message, except = '') {
    message.h = hallId(stage, hall)
    for (const q of this.players.values()) if (q.stage === stage && q.hall === hall && q.id !== except && !q.away) this.send(q.id, type, message)
    if (this.monster?.stage === stage && this.monster.hall === hall) this.send(this.monster.id, type, message)
  }

  // Into the spawn room at the head of a hall's tunnel.
  enter(p, stage, hall, stay = false) {
    p.hallAt = this.time
    // All hearts gone: the whole stage again. The long ones (four halls and more) have a point half way.
    if (!p.run.hearts) hall = stage !== ENDLESS && STAGES[stage - 1].halls.length > 3 && hall > 1 ? 2 : 0
    const changed = p.stage !== stage || p.hall !== hall
    p.stage = stage
    p.hall = hall
    p.reached = Math.max(p.reached, stage)
    const h = this.hallOf(p)
    p.work = null
    // Nobody else is at it: the wheels are as they were. With friends inside, what is open stays open.
    if (h.course.locks && ![...this.mates(p)].some((q) => q !== p && q.z < 0 && !q.dead)) h.dyn.lockUp()
    const a = this.rand() * Math.PI * 2
    const r = Math.sqrt(this.rand()) * SPAWN_POINT.radius
    Object.assign(p, { x: stay ? p.x : SPAWN_POINT.x + Math.cos(a) * r, y: SPAWN_POINT.y, z: stay ? p.z : SPAWN_POINT.z + Math.sin(a) * r, vx: 0, vz: 0, facing: SPAWN_POINT.facing, mode: 'ground', under: false, on: null, held: 0, dead: false, hover: 0, wrong: 0, started: false, through: false })
    p.touched.clear()
    if (!hall || changed) p.clock = 0
    if (!hall) {
      p.walked.clear()
      p.par = 0
      if (changed || !p.dead) p.slipped = false
    }
    p.flare = h.dark || p.can.flare ? FLARE.burn : 0
    p.boosted = p.tank = p.videoRevives = 0 // a normal return ends the run for video revives
    p.lost = null
    if (!hall || changed) {
      p.swings = 0
      p.found = 0
      p.coins.clear()
    }
    comeBack(p.run, this.time)
    this.send(p.id, 'place', { stage, hall, x: r2(p.x), y: p.y, z: r2(p.z), facing: p.facing, hearts: p.run.hearts, stones: p.stones, flare: p.flare, stay, reached: p.reached, ...this.scene(h) })
  }
  // What somebody new to a hall has to know.
  scene(h) {
    return { time: this.time, dyn: h.dyn.save(), flares: h.flares.map((f) => [f.n, r2(f.x), r2(f.y), r2(f.z), r2(f.vx), r2(f.vy), r2(f.vz), r2(f.left), f.flying ? 1 : 0]) }
  }

  // --- What players say -------------------------------------------------------------------------------
  receive(id, type, m) {
    if (this.monster?.id === id) return this.drive(type, m)
    const p = this.players.get(id)
    if (!p) return
    if (this[`on_${type}`]) this[`on_${type}`](p, m)
  }

  // [x, y, z, vx, vz, facing, flags]. The browser moves its own player; here it is only believed.
  on_move(p, m) {
    if (p.dead || p.paused || p.held > 0 || !Array.isArray(m) || m.length < 7 || !m.every(num)) return
    const h = this.hallOf(p)
    const dt = Math.min(1.5, Math.max(0.001, this.time - p.heardAt))
    const [x, y, z, vx, vz, facing, flags] = m
    // Faster than anything can go? One long step is forgiven (a stutter), a habit is not.
    const far = Math.hypot(x - p.x, z - p.z)
    const most = (MOVE.most * 1.35 * Math.max(1, this.knobs().moveSpeed ?? 1) + (p.shoved > this.time ? PUSH.power : 0) + (this.time < p.boosted ? 2 : 0) + (p.hooked > this.time - HOOK.most - 1 ? HOOK.speed : 0)) * (dt + 0.25) + 0.6
    p.wrong = Math.max(0, p.wrong - dt * 0.5)
    if (this.gateShut(p) && z < 0.9) return this.send(p.id, 'fix', [r2(p.x), r2(p.y), r2(Math.max(p.z, 1.9))])
    if (h.dyn.left && z < -h.course.hall.length - 0.2) return this.send(p.id, 'fix', [r2(p.x), r2(p.y), r2(Math.max(p.z, -h.course.hall.length + 0.8))])
    if (far > most || y > h.course.hall.height || y < -8 || Math.abs(x) > h.course.hall.half + 1 || z > 48 || z < -h.course.hall.length - 24) {
      if (++p.wrong > 1.5) {
        p.heardAt = this.time
        return this.send(p.id, 'fix', [r2(p.x), r2(p.y), r2(p.z)])
      }
      if (far > most * 2) return
    }
    p.heardAt = this.time
    p.x = x
    p.y = y
    p.z = z
    const v = Math.hypot(vx, vz)
    const k = v > 14 ? 14 / v : 1
    p.vx = vx * k
    p.vz = vz * k
    p.facing = facing
    p.sprinting = !!(flags & F.sprint)
    p.climbing = !!(flags & F.climb)
    this.judge(p, h)
  }
  floats(p) {
    return HOVER + (p.can?.jetpack ? JET.time + 0.6 : 0) + (p.can?.doubleJump ? 0.6 : 0) + (p.hooked > this.time - 4 ? 2 : 0)
  }
  // In the water, on something, or in the air: worked out here, never taken from the browser.
  judge(p, h) {
    const { solids } = h
    const box = solids.boxUnder(p.x, p.y + 0.1, p.z, 0.42, 0.5)
    const top = solids.water.y
    const wet = solids.inWater(p.x, p.z) && p.y < top - 0.45
    if (box && p.y - box.y1 < 0.6 && box.y1 > top - 0.8) {
      p.mode = 'ground'
      p.on = p.y - box.y1 < 0.35 ? box : null
      p.hover = 0
    } else if (wet) {
      // Climbing out counts as out only next to an edge.
      p.mode = p.climbing && solids.ledgeNear(p.x, p.z, 1.6, top + 1.5, edge) ? 'climb' : 'swim'
      p.on = null
    } else {
      p.on = null
      p.mode = p.hover > this.floats(p) && solids.inWater(p.x, p.z) && p.y < top + 3 ? 'swim' : 'air'
    }
    p.under = p.mode === 'swim' && p.y + 1.65 < top
  }

  on_throw(p, m) {
    if (p.dead || p.held || p.paused || this.time < p.throwAt || ![m?.x, m?.y, m?.z, m?.yaw, m?.pitch].every(num) || Math.hypot(m.x - p.x, m.z - p.z) > 3) return
    const h = this.hallOf(p)
    p.throwAt = this.time + PEBBLE.cooldown * 0.8
    if (m.k === 'flare') {
      if (p.flare <= 0) return
      const f = Object.assign(tossFlare(newFlare(), m.x, m.y, m.z, m.yaw, m.pitch), { n: ++this.serial, by: p.id, left: p.flare })
      p.flare = 0
      h.flares.push(f)
      if (h.flares.length > 16) h.flares.shift()
      this.tell(p.stage, p.hall, 'flare', { n: f.n, by: p.id, x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, left: f.left })
    } else {
      if (p.stones > 0) p.stones--
      else if ((p.progress.gear.pebbles ?? 0) > 0) {
        p.progress.gear.pebbles-- // at once, so that two quick throws can't use the same one
        const left = p.progress.gear.pebbles
        void this.bank.change(p.id, 'use', (g) => ((g.game.gear.pebbles = left), { ok: true }))
      } else return
      h.stones.push(toss(m.x, m.y, m.z, m.yaw, m.pitch, { by: p.id }))
      this.tell(p.stage, p.hall, 'pebble', { x: r2(m.x), y: r2(m.y), z: r2(m.z), yaw: r3(m.yaw), pitch: r3(m.pitch), by: p.id }, p.id)
    }
  }
  on_take(p, m) {
    const h = this.hallOf(p)
    const i = h.flares.findIndex((f) => f.n === m?.n && !f.flying && !f.wet && Math.hypot(f.x - p.x, f.z - p.z) < FLARE.reach + 1)
    if (i < 0 || p.flare > 0 || p.dead) return
    const [f] = h.flares.splice(i, 1)
    p.flare = f.left
    this.tell(p.stage, p.hall, 'taken', { n: f.n, by: p.id, left: f.left })
  }
  // The pile of pebbles on every first shore.
  on_pile(p) {
    if (this.time < p.pileAt || p.stones >= PEBBLE.most || Math.hypot(p.x - 5.5, p.z + 5.5) > 3) return
    p.pileAt = this.time + PEBBLE.pileEvery - 1
    p.stones = Math.min(PEBBLE.most, p.stones + PEBBLE.pile)
    this.send(p.id, 'stones', { n: p.stones })
  }
  on_push(p, m) {
    const q = this.players.get(m?.to)
    const h = this.hallOf(p)
    const no = (why) => this.send(p.id, 'pushNo', { why })
    if (!q || q === p || q.stage !== p.stage || q.hall !== p.hall || p.dead || p.held || q.dead || q.held) return no('far')
    if (this.time < p.pushAt) return no('wait')
    if (p.z > -0.5 || q.z > -0.5 || p.z < -h.course.hall.length || q.z < -h.course.hall.length) return no('calm') // never in the rooms
    if (Math.hypot(p.x - q.x, p.z - q.z) > PUSH.reach + (p.can.noodle ? 0.8 : 0) || Math.abs(p.y - q.y) > 2) return no('far')
    if (q.run.safeUntil > this.time) return no('safe')
    if ((p.pushed.get(q.id) ?? -99) > this.time - PUSH.victim) return no('again')
    const strong = !!m.power && (p.powerPushes ?? 0) > 0
    if (strong) {
      p.powerPushes--
      void this.deal(p, 'use', (g) => spend(g, 'powerPush'))
    }
    p.pushAt = this.time + PUSH.every
    p.pushed.set(q.id, this.time)
    const d = Math.hypot(q.x - p.x, q.z - p.z) || 1
    const v = (strong ? PUSH.power : PUSH.speed) * (p.can.noodle ? 1.25 : 1)
    q.shoved = this.time + 1.5
    this.send(q.id, 'pushed', { by: p.id, vx: r2(((q.x - p.x) / d) * v), vz: r2(((q.z - p.z) / d) * v), up: strong ? PUSH.up * 1.3 : PUSH.up })
    this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'push', to: q.id, strong })
  }
  on_back(p) {
    if (p.dead || p.held > 0) this.enter(p, p.stage, p.hall)
  }
  // "Reset character": back to the spawn room, no heart lost.
  on_home(p) {
    if (!p.held && !p.dead) this.enter(p, p.stage, p.hall)
  }
  on_valve(p, m) {
    if (!Number.isInteger(m?.stage) || m.stage < 1 || m.stage > Math.min(p.reached, topStage(p.progress)) || areaOf(p.x, p.z, this.hallOf(p).course) !== 'spawn') return
    this.enter(p, m.stage, 0, true)
  }
  // The keeper's counter, the wall shop and the backpack.
  on_deal(p, m) {
    if (this.time < p.useAt) return
    p.useAt = this.time + 0.15
    const id = typeof m?.id === 'string' ? m.id : ''
    const shop = areaOf(p.x, p.z, this.hallOf(p).course)
    if (m?.do !== 'equip' && shop !== 'spawn' && shop !== 'tunnel') return
    if (m?.do === 'buy') void this.deal(p, 'buy', (q) => buy(q, m.kind, id))
    else if (m?.do === 'equip') void this.deal(p, 'equip', (q) => equip(q, m.kind, id))
    else if (m?.do === 'gear') void this.deal(p, 'gear', (q) => buyGear(q, id))
    else if (m?.do === 'upgrade') void this.deal(p, 'upgrade', (q) => upgrade(q, id))
  }
  counted(q, what) {
    return count(q, what, Date.now(), earn, this.rand, this.eventMult())
  }
  // Metres swum and the like are saved up, and only sent on while a quest wants them.
  flush(p) {
    const t = p.tally
    p.tally = {}
    const d = todays(p.progress, Date.now())
    if (!d || !Object.keys(t).some((k) => d.list.some((x) => x.id === k && !x.paid))) return
    void this.bank.change(p.id, 'quest', (q) => this.counted(q, t), true).then((r) => {
      if (this.players.get(p.id) !== p) return
      this.outfit(p)
      if (r.done?.length || r.grand) this.send(p.id, 'quest', r)
    })
  }
  on_lever(p) {
    if (areaOf(p.x, p.z, this.hallOf(p).course) === 'spawn') void this.deal(p, 'lever', (q) => roll(q, Date.now(), this.rand))
  }
  // --- After a video the server has checked ---
  double(p) {
    const pay = p.lastPay
    if (!pay || this.time > pay.until) return
    p.lastPay = null
    void this.deal(p, 'double', (q) => {
      q.coins = Math.min(1e9, q.coins + pay.coins)
      q.coinsEarned = Math.min(1e9, q.coinsEarned + pay.coins)
      return { ok: true, coins: pay.coins }
    }, true)
  }
  reroll(p) {
    const { stage } = p
    if (p.rerolled === `${stage}:${p.progress.chests.length}`) return
    p.rerolled = `${stage}:${p.progress.chests.length}`
    void this.deal(p, 'chest', (q) => openChest(q, stage, earn, this.rand, this.eventMult(), true), true)
  }
  gateShut(p) {
    return p.hall === 0 && p.stage > 1 && p.stage > p.progress.highest
  }
  on_gate(p) {
    if (!this.gateShut(p) || Math.hypot(p.x - SPOTS.gate.x, p.z - SPOTS.gate.z) > SPOTS.gate.r + 2) return
    void this.deal(p, 'gate', (q) => payGate(q, p.stage - 1))
  }
  on_chest(p) {
    if (p.hall || Math.hypot(p.x - SPOTS.chest.x, p.z - SPOTS.chest.z) > SPOTS.chest.r + 1.5) return
    const { stage } = p
    void this.deal(p, 'chest', (q) => {
      const r = openChest(q, stage, earn, this.rand, this.eventMult())
      if (r.ok) r.quests = this.counted(q, { chest: 1 })
      return r
    }).then((r) => {
      const what = { hookToday: 'hook', jetToday: 'jetpack' }[r.got?.id]
      if (!what || this.players.get(p.id) !== p) return
      p.today = { stage, what }
      this.outfit(p)
    })
  }
  // Medicine, drinks and one more flare. Each is only used up when it does something.
  on_use(p, m) {
    const id = m?.id
    if (p.held || p.paused || this.time < p.useAt) return
    if (p.dead) return id === 'lifebuoy' ? this.revive(p, id) : undefined
    const can = { bandage: p.run.hearts < HEARTS, medkit: p.run.hearts < HEARTS, energy: this.time > p.boosted, oxygen: this.time > p.tank, extraFlare: p.flare <= 0 && !p.under }
    if (!can[id]) return
    const has = MEDIC[id] ? this.bank.profile(p.id)?.medic[id] : p.progress.gear[id]
    if (!has) return
    p.useAt = this.time + 0.6
    if (id === 'bandage') p.run.hearts++
    else if (id === 'medkit') p.run.hearts = HEARTS
    else if (id === 'energy') p.boosted = this.time + 15
    else if (id === 'oxygen') p.tank = this.time + 60
    else p.flare = FLARE.burn
    void this.deal(p, 'use', (q) => spend(q, id))
    this.send(p.id, 'used', { id, hearts: p.run.hearts, flare: p.flare })
    this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'use', what: id }, p.id)
  }
  // Back up, on the floor nearest to where the worm struck, with the heart it took.
  revive(p, how) {
    if (!p.dead || !p.lost) return
    if (how === 'lifebuoy') {
      if (!this.bank.profile(p.id)?.medic.lifebuoy) return
      void this.deal(p, 'use', (q) => spend(q, 'lifebuoy'))
    }
    const h = this.hallOf(p)
    let best = null
    let bestD = Infinity
    for (const f of h.course.platforms) {
      const b = h.solids.byId[f.id]
      if (!b || b.off || f.move || f.sink || f.snap || f.thin || b.y1 < h.solids.water.y + 0.3) continue
      const x = Math.max(b.x0 + 0.8, Math.min(b.x1 - 0.8, p.lost.x))
      const z = Math.max(b.z0 + 0.8, Math.min(b.z1 - 0.8, p.lost.z))
      const d = Math.hypot(x - p.lost.x, z - p.lost.z)
      if (d < bestD) {
        bestD = d
        best = { x, y: b.y1, z }
      }
    }
    if (!best) best = { x: 0, y: DECK, z: -3 }
    if (how === 'video') p.videoRevives = (p.videoRevives ?? 0) + 1
    p.run.streak = p.lost.streak
    p.run.hearts = p.lost.hearts
    p.lost = null
    Object.assign(p, best, { vx: 0, vz: 0, mode: 'ground', under: false, dead: false, held: 0, hover: 0, wrong: 0 })
    comeBack(p.run, this.time)
    this.send(p.id, 'place', { stage: p.stage, hall: p.hall, ...best, facing: Math.PI, hearts: p.run.hearts, stones: p.stones, flare: p.flare, again: true, revived: true, clock: p.clock, reached: p.reached, ...this.scene(h) })
  }
  // A swing from one of the rings on the ceiling.
  on_hook(p, m) {
    const h = this.hallOf(p)
    const ring = pickupsOf(h.course).hooks[m?.i]
    if (!p.can.hook || !ring || p.dead || p.held || p.swings >= HOOK.uses || Math.hypot(ring.x - p.x, ring.z - p.z) > HOOK.reach + 2) return
    p.swings++
    p.hooked = this.time
    this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'hook', i: m.i }, p.id)
  }
  // The Bubble Launcher: a worm wrapped in bubbles is slow for a while.
  on_bubble(p, m) {
    if (!p.can.launcher || p.dead || p.held || this.time < p.bubbleAt || !num(m?.yaw)) return
    p.bubbleAt = this.time + BUBBLE.every
    const h = this.hallOf(p)
    let hit = -1
    h.worms.forEach((w, i) => {
      const dx = w.x - p.x
      const dz = w.z - p.z
      const d = Math.hypot(dx, dz)
      if (d < BUBBLE.reach && (-Math.sin(m.yaw) * dx - Math.cos(m.yaw) * dz) / d > 0.6) hit = i
    })
    if (hit >= 0) h.worms[hit].slow = BUBBLE.time
    this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'bubble', yaw: m.yaw, hit })
  }
  on_pause(p, m) {
    p.paused = !!m?.on
  }
  on_turn(p, m) {
    const h = this.hallOf(p)
    if (m?.w !== undefined) {
      // One of the wheels that open the way out: it takes a moment, and it squeals.
      const w = h.dyn.wheels[m.w]
      if (!w || h.dyn.open[w.k] || p.work || p.dead || p.held || p.paused || p.mode !== 'ground' || Math.hypot(w.x - p.x, w.z - p.z) > WHEEL.reach + 0.9) return
      p.work = { w, left: WHEEL.time, x: p.x, z: p.z }
      for (const q of h.worms) q.called(w.x, w.z)
      this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'wheel', w: m.w })
      return
    }
    const v = h.dyn.valves[m?.i]
    if (v && !p.dead && !p.held && Math.hypot(v.x - p.x, v.z - p.z) < 3.2) h.dyn.turn(m.i)
  }
  // Through the exit and into the next tunnel.
  on_go(p) {
    const h = this.hallOf(p)
    const { course } = h
    const to = after(p.stage, p.hall)
    // The browser has walked on already: if that was wrong, it is put back.
    if (!to || p.dead || p.held || p.z > -course.hall.length - 1.5) return this.again(p)
    this.out(p, course) // in case no step fell between the hall and here
    const o = nextOrigin(course)
    p.stage = to.stage
    p.hall = to.hall
    p.reached = Math.max(p.reached, to.stage)
    p.hallAt = this.time
    p.x -= o.x
    p.z -= o.z
    p.touched.clear()
    p.through = false
    if (!to.hall) {
      p.clock = 0
      p.walked.clear()
    }
    p.started = false
    const n = this.hallOf(p)
    if (n.dark && p.flare <= 0) p.flare = FLARE.burn
    else if (n.dark) p.flare = Math.max(p.flare, FLARE.burn)
    else p.flare = p.can.flare ? FLARE.burn : 0
    if (!to.hall) p.swings = 0
    this.judge(p, n)
    this.send(p.id, 'moved', { stage: p.stage, hall: p.hall, flare: p.flare, reached: p.reached, ...this.scene(n) })
  }
  pace() {
    return MOVE.run * Math.max(1, this.knobs().moveSpeed ?? 1)
  }
  // Through the exit of a hall.
  out(p, course) {
    if (p.through || this.hallOf(p).dyn.left) return
    p.through = true
    if (p.stage === ENDLESS) {
      const real = this.time - p.hallAt >= (course.hall.length / this.pace()) * 0.8
      const report = { week: this.week, halls: p.hall + 1, real, level: this.level, lightsOut: this.lightsOut }
      return void this.bank.change(p.id, 'endless', (q) => finishEndless(q, report, earn, this.eventMult()), true).then((r) => {
        if (this.players.get(p.id) !== p) return
        this.outfit(p)
        this.send(p.id, 'endless', r)
      })
    }
    p.walked.set(p.hall, routesWalked(course, p.touched))
    p.par = (p.par ?? 0) + parOf(course)
    if (p.hall < course.of - 1) return this.send(p.id, 'checkpoint', {})
    // Paid for the whole stage: whoever came back to its last hall has to walk the others again first.
    if (p.walked.size === course.of) this.cleared(p, course)
    p.walked.clear()
    p.clock = p.par = 0
    p.slipped = p.started = false
  }
  cleared(p, course) {
    const id = p.stage
    delete p.fails[id]
    const all = p.walked.get(0) ?? []
    const routes = all.filter((r) => [...p.walked.values()].every((w) => w.includes(r)))
    const time = p.clock
    p.streak = ++p.run.streak
    // Nobody crosses faster than running the straight line would take.
    const least = (course.hall.length / this.pace()) * course.of * 0.8
    const report = { stage: id, halls: course.of, routes, time, real: time >= least, streak: p.streak, level: this.level, lightsOut: this.lightsOut, found: p.found }
    report.clean = !p.slipped
    report.par = p.par
    p.lastPay = null
    p.found = 0
    p.coins.clear()
    void this.bank.change(p.id, 'stage', (q) => {
      const r = finishStage(q, report, earn, this.eventMult())
      if (r.ok) p.lastPay = { coins: r.coins, until: this.time + 120 } // a video may double it
      if (r.ok) r.quests = this.counted(q, { stages: 1, finished: id, risky: routes.some((x) => x === 'risky' || x === 'hidden') ? 1 : 0, clean: report.clean ? 1 : 0, star: r.fresh.length ? 1 : 0, dark: this.lightsOut || course.dark ? 1 : 0 })
      return r
    }, true).then((r) => {
      if (this.players.get(p.id) !== p) return
      this.outfit(p)
      this.send(p.id, 'cleared', { fresh: [], coins: 0, ...r, stage: id, time: r3(time), routes })
    }).catch((err) => console.warn('[game] payout failed', err))
    this.tell(p.stage, p.hall, 'act', { id: p.id, a: 'cleared' }, p.id)
  }

  // --- A player as the worm -----------------------------------------------------------------------------
  joinMonster(id, { name = 'Player' } = {}) {
    this.monster = { id, name, stage: 0, hall: 0, driver: { x: 0, z: 0, fast: false, lunge: false, rise: false, power: 1 }, catches: 0, coins: 0, idle: 0 }
    this.haunt()
  }
  // Puts the player's worm where most people are.
  haunt() {
    const m = this.monster
    const many = new Map()
    for (const p of this.players.values()) {
      const key = `${p.stage}/${p.hall}`
      if (!p.away) many.set(key, (many.get(key) ?? 0) + (areaOf(p.x, p.z, this.hallOf(p).course) === 'hall' ? 1.5 : 1))
    }
    const [best] = [...many].sort((a, b) => b[1] - a[1])
    if (!best) return false
    const [stage, hall] = best[0].split('/').map(Number)
    m.idle = 0
    if (stage === m.stage && hall === m.hall) return true
    const old = this.halls.get(`${m.stage}/${m.hall}`)
    if (old) old.worms[0].driver = null
    m.stage = stage
    m.hall = hall
    const h = this.hallOf(m)
    const w = h.worms[0]
    w.driver = m.driver
    if (w.state !== 'strike' && w.state !== 'feast') w.go('lurk')
    this.send(m.id, 'place', { stage, hall, x: r2(w.x), y: -1.5, z: r2(w.z), facing: w.yaw, hearts: HEARTS, stones: 0, flare: 0, worm: true, ...this.scene(h) })
    return true
  }
  drive(type, m) {
    const d = this.monster.driver
    if (type !== 'steer' || !Array.isArray(m) || !num(m[0]) || !num(m[1])) return
    const l = Math.max(1, Math.hypot(m[0], m[1]))
    d.x = m[0] / l
    d.z = m[1] / l
    d.fast = !!m[2]
    d.rise = !!m[4]
    if (m[3]) d.lunge = true
  }
  stepMonster(dt) {
    const m = this.monster
    let near = 0
    for (const p of this.players.values()) if (p.stage === m.stage && p.hall === m.hall && !p.away) near++
    m.idle = near ? 0 : m.idle + dt
    if (m.idle > 6 && !this.haunt() && m.idle > 30) {
      this.send(m.id, 'over', { catches: m.catches, coins: m.coins })
      m.idle = -999
    }
    this.halls.get(`${m.stage}/${m.hall}`)?.worms[0] && this.send(m.id, 'power', { v: r2(m.driver.power), n: m.catches, coins: m.coins })
  }
  fed(level) {
    const m = this.monster
    m.catches++
    void this.bank.change(m.id, 'catch', (q) => ({ ok: true, coins: earn(q, MONSTER_PAY * doorPay(level, this.lightsOut), this.eventMult()) }), true).then((r) => {
      if (this.monster !== m) return
      m.coins += r.coins ?? 0
      this.send(m.id, 'fed', { coins: r.coins ?? 0, n: m.catches })
    })
  }

  // --- Time passes ------------------------------------------------------------------------------------
  step(dt, time) {
    this.time = time
    for (const p of this.players.values()) this.live(p, dt)
    if (this.monster) this.stepMonster(dt)
    for (const [key, h] of this.halls) {
      const [stage, hall] = key.split('/').map(Number)
      const all = []
      for (const p of this.players.values()) if (p.stage === stage && p.hall === hall) all.push(p)
      if (!all.length) {
        if ((h.idle += dt) > 12) this.halls.delete(key)
        continue
      }
      h.idle = 0
      this.stepHall(h, all, dt, stage, hall)
    }
  }
  live(p, dt) {
    const h = this.hallOf(p)
    p.safe = p.paused || p.away || p.run.safeUntil > this.time || p.dead || p.held > 0
    if (p.held > 0) {
      p.held -= dt
      if (p.held <= 0) {
        p.held = 0
        p.dead = true
      }
      return
    }
    if (p.dead) return
    const area = areaOf(p.x, p.z, h.course)
    if (p.mode === 'air' && h.solids.inWater(p.x, p.z)) p.hover += dt
    else p.hover = 0
    if (p.hover > this.floats(p)) this.judge(p, h)
    if (area === 'hall') {
      const lie = pickupsOf(h.course).coins
      for (let i = 0; i < lie.length; i++) {
        const c = lie[i]
        const n = p.hall * 100 + i
        if (Math.abs(c.x - p.x) > 1.5 || Math.abs(c.z - p.z) > 1.5 || Math.abs(c.y - p.y - 0.8) > 2 || p.coins.has(n)) continue
        p.coins.add(n)
        p.found++
        p.tally.coins = (p.tally.coins ?? 0) + 1
        this.send(p.id, 'coin', { i, n: p.found })
      }
      if (!p.started) p.started = true
      if (p.flare > 0) p.flare = p.under ? 0 : Math.max(0, p.flare - (p.paused ? 0 : dt))
      if (p.on) for (const f of h.course.platforms) if (h.solids.byId[f.id] === p.on) p.touched.add(f.id)
    }
    if (area === 'hall') {
      if (p.mode === 'swim') {
        p.tally.swim = (p.tally.swim ?? 0) + Math.min(0.4, Math.hypot(p.vx, p.vz) * dt)
        if (p.under) p.tally.dive = (p.tally.dive ?? 0) + dt
      }
      const f = h.find
      if (f && !p.finding && Math.abs(f.x - p.x) < 1.4 && Math.abs(f.z - p.z) < 1.4 && Math.abs(f.y - p.y - 0.7) < 1.8 && !p.progress.found.includes(p.stage)) {
        p.finding = true
        const { stage } = p
        void this.deal(p, 'find', (q) => find(q, stage, earn, this.eventMult())).then(() => (p.finding = false))
      }
    }
    if (this.time > p.tallyAt) {
      p.tallyAt = this.time + 4
      this.flush(p)
    }
    if (p.work) this.working(p, h, dt)
    if (area === 'exit' && p.started) this.out(p, h.course)
    if (p.started && !p.paused) p.clock += dt
  }
  // Turning a wheel: let go of it, or be thrown off, and it springs back.
  working(p, h, dt) {
    const { work } = p
    if (p.paused) return
    if (p.mode !== 'ground' || Math.hypot(p.x - work.x, p.z - work.z) > WHEEL.stray || h.dyn.open[work.w.k]) {
      p.work = null
      return this.send(p.id, 'wheel', { left: 0, ok: h.dyn.open[work.w.k] })
    }
    if ((work.left -= dt) > 0) return
    p.work = null
    h.dyn.unlock(work.w.k, work.w)
    this.send(p.id, 'wheel', { left: 0, ok: true })
  }
  // Off the pipe, to whichever side is nearer to falling.
  shaken(h, w, all) {
    for (const p of all) {
      if (p.mode !== 'ground' || !p.on?.pipe || p.safe || Math.hypot(p.x - w.x, p.z - w.z) > 5) continue
      const along = p.on.x1 - p.on.x0 > p.on.z1 - p.on.z0
      const s = this.rand() < 0.5 ? -1 : 1
      p.shoved = this.time + 1.5
      this.send(p.id, 'pushed', { by: '', worm: true, vx: along ? 0 : s * 5.5, vz: along ? s * 5.5 : 0, up: 2.6 })
    }
  }
  stepHall(h, all, dt, stage, hall) {
    const { solids, dyn } = h
    solids.setTime(this.time)
    dyn.step(dt, this.time, all.filter((p) => !p.dead && !p.held))
    for (const e of dyn.events.splice(0)) {
      if (e.type === 'egg') for (const w of h.worms) w.rouse(e.x, e.z)
      this.tell(stage, hall, 'hall', { ...e, dyn: dyn.save() })
    }
    for (let i = h.stones.length - 1; i >= 0; i--) {
      const s = h.stones[i]
      for (let k = 0; k < 3; k++) {
        const hit = fly(s, solids, dt / 3)
        if (hit === 'water') {
          for (const w of h.worms) w.hear(s.x, s.z, 'pebble')
          const by = this.players.get(s.by)
          if (by) by.tally.pebbles = (by.tally.pebbles ?? 0) + 1
          s.age = 99
        }
        if (hit) break
      }
      if (s.age > 3.5) h.stones.splice(i, 1)
    }
    for (let i = h.flares.length - 1; i >= 0; i--) {
      const f = h.flares[i]
      for (let k = 0; k < 3; k++) {
        if (burnFlare(f, solids, dt / 3) !== 'water') continue
        for (const w of h.worms) if (!w.fright(f.x, f.z, FLARE.fright)) w.hear(f.x, f.z, 'flare')
      }
      if (f.left <= 0) h.flares.splice(i, 1)
    }
    // The worm: only players in the hall, or at the mouth of its tunnel, exist for it.
    const about = all.filter((p) => !p.dead && !p.held && !p.away && p.z < 8 && p.z > -h.course.hall.length)
    for (const p of about) {
      if (p.mode === 'swim' && p.was !== 'swim') for (const w of h.worms) w.hear(p.x, p.z, 'splash')
      // Where everything echoes, coming down from a jump is as loud as falling in. A jetpack always is.
      if (((h.course.hush && p.mode === 'ground' && p.was === 'air') || (p.can.jetpack && p.mode === 'air' && p.hover > 1)) && this.time > (p.loudAt ?? 0)) {
        p.loudAt = this.time + 0.8
        for (const w of h.worms) w.hear(p.x, p.z, 'splash')
      }
      p.was = p.mode
    }
    // The last hall: it always knows roughly where somebody is.
    if (h.course.chase && about.length && this.time > (h.chaseAt ?? 0)) {
      h.chaseAt = this.time + 5
      const p = about[Math.floor(this.rand() * about.length)]
      for (const w of h.worms) w.rouse(p.x, p.z)
    }
    if (this.withWorm) {
      // Easier, bit by bit, from the fifth death in the same stage on; the one who struggles least counts.
      let fails = 99
      for (const p of about) fails = Math.min(fails, p.fails[stage] ?? 0)
      const mercy = about.length ? Math.min(1, Math.max(0, fails - 4) * 0.12) : 0
      h.worms.forEach((w, k) => {
        w.mercy = mercy
        w.step(dt, about)
        for (const e of w.events.splice(0)) {
          if (e.type === 'catch') {
            this.grab(h, e.id, k)
            if (w.driver) this.fed(this.level)
          } else if (e.type === 'ram') this.shaken(h, w, about)
          this.tell(stage, hall, 'worm', { ...e, x: r2(e.x), z: r2(e.z), k })
        }
      })
    }
    this.snapshot(h, all)
  }
  grab(h, id) {
    const p = this.players.get(id)
    if (!p || p.dead || p.held) return
    p.lost = { x: p.x, z: p.z, streak: p.run.streak, hearts: p.run.hearts }
    const out = caught(p.run)
    p.slipped = true
    p.held = 1.7
    p.fails[p.stage] = (p.fails[p.stage] ?? 0) + 1
    p.vx = p.vz = 0
    p.streak = p.run.streak
    this.send(id, 'caught', { hearts: p.run.hearts, out })
  }
  snapshot(h, all) {
    const w = this.withWorm ? h.worms.map((v) => [r2(v.x), r2(v.y), r2(v.z), r3(v.yaw), r2(v.mouth), r2(v.tilt), v.state, v.target, v.lunging ? 1 : 0, r2(v.speed)]) : []
    const rows = all.map((p) => this.row(p, h, 0, 0))
    // Those who have just gone through the exit can still be seen in the tunnel behind it.
    const to = after(h.course.stage, h.course.index)
    const n = to && this.halls.get(`${to.stage}/${to.hall}`)
    if (n) {
      const o = nextOrigin(h.course)
      for (const p of this.players.values()) if (p.stage === to.stage && p.hall === to.hall && p.z > 0 && p.z < 26) rows.push(this.row(p, n, o.x, o.z))
    }
    const d = JSON.stringify(h.dyn.save())
    const m = { h: hallId(h.course.stage, h.course.index), t: r3(this.time), w, p: rows }
    if (d !== h.sent && (h.quiet = (h.quiet ?? 0) - 1) < 0) {
      m.d = h.dyn.save()
      h.sent = d
      h.quiet = 3
    }
    for (const p of all) if (!p.away) this.send(p.id, 'snap', m)
    if (this.monster?.stage === h.course.stage && this.monster.hall === h.course.index) this.send(this.monster.id, 'snap', m)
  }
  // The floor they stand on goes along, so that they are drawn riding it and not trailing behind it.
  row(p, h, x, z) {
    return [p.id, r2(p.x + x), r2(p.y), r2(p.z + z), r2(p.vx), r2(p.vz), r2(p.facing), this.flags(p), Math.ceil(p.flare), p.run.hearts, x || z ? -1 : h.floor.get(p.on) ?? -1]
  }
  flags(p) {
    return (p.mode === 'swim' ? F.swim : 0) | (p.under ? F.under : 0) | (p.sprinting ? F.sprint : 0) | (p.mode === 'climb' ? F.climb : 0) | (p.mode === 'ground' ? F.ground : 0) | (p.held ? F.held : 0) | (p.dead ? F.dead : 0) | (p.safe ? F.safe : 0)
  }
}
const edge = { box: null, nx: 0, nz: 0, d: 0 }

// Playing alone without a server: progress lasts as long as the page.
export function solo(profile = newProfile()) {
  return {
    profile: () => profile,
    async change(id, action, fn) {
      const next = structuredClone(profile)
      const r = await fn(next)
      if (r.ok) Object.assign(profile, next)
      return r
    },
  }
}
export { HEARTS, SWIM, gateLeft }
