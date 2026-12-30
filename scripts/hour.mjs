// How long somebody needs from Stage 1 to a later one, measured and not guessed: bots play the real
// rules (GameCore: worm, wheels, deaths, restarts), see a wheel only from nearby, and remember it.
//   node scripts/hour.mjs [kind] [stage] [runs] [first seed]       kind: rusher | average
// One line for every run; start one process for every stage, side by side.
import { pathToFileURL } from 'url'
import { F, GameCore } from '../src/shared/game/core.js'
import { move, newBody, newInput } from '../src/shared/game/move.js'
import { Pilot } from '../src/shared/game/pilot.js'
import { STAGES } from '../src/shared/game/stages/index.js'
import { Seeker } from '../test/seeker.js'

const DT = 1 / 30
// react: how often a sign is understood in time. pause: stops a second. look: s to get one's bearings
// in a hall seen for the first time. menu: s lost after every death (screen, shop, a breath).
export const KINDS = {
  rusher: { react: 0.65, pause: 0.03, look: 4, menu: 6, straight: 0.95 },
  average: { react: 0.5, pause: 0.1, look: 15, menu: 14, straight: 0.85 },
}
const rng = (a) => () => {
  a = (a + 0x6d2b79f5) | 0
  let t = Math.imul(a ^ (a >>> 15), 1 | a)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export function playStage(kind, stage, seed, most = 9000) {
  const who = KINDS[kind]
  const rand = rng(seed * 7919 + stage)
  const inbox = []
  const core = new GameCore({ level: 'easy', rand, variant: seed % 3, send: (id, t, m) => inbox.push([t, m]) })
  const p = core.join('a', { stage: 1 })
  p.progress.highest = Math.max(stage, 1)
  core.enter(p, stage, 0)
  let t = 0
  let extra = 0 // s that pass outside of the hall
  let deaths = 0
  let stuck = 0
  const knows = new Map() // hall -> wheels seen
  const per = []
  const how = {}
  let last = ''
  const input = newInput()
  const edge = { box: null, nx: 0, nz: 0, d: 0 }
  while (p.stage === stage && t < most) {
    // One go at a hall
    const { hall } = p
    const h = core.hallOf(p)
    const from = t + extra
    if (!knows.has(hall)) (knows.set(hall, { seen: new Set(), been: new Set() }), (extra += who.look))
    const know = knows.get(hall)
    const draw = h.dyn.draw.join()
    if (know.draw !== draw) Object.assign(know, { draw, seen: new Set(), been: new Set() })
    extra += 40 / 5.5 // the tunnel
    const seeker = (h.seeker ??= new Seeker(h.course, h.solids))
    const b = newBody((rand() - 0.5) * 20, 0.7, -3, Math.PI)
    Object.assign(p, { x: b.x, y: b.y, z: b.z, heardAt: t })
    p.run.safeUntil = 0
    let pilot = null
    let goal = null
    let wait = 0
    let work = 0
    let hide = 0
    let sent = 0
    let wet = 0
    let dead = false
    const all = h.course.locks.slots.flat(h.course.locks.together ? 2 : 1)
    const L = h.course.hall.length
    while (!dead && t < most) {
      t += DT
      // What can be seen from here
      const sight = h.dark ? 13 : 30
      h.dyn.wheels.forEach((w, i) => Math.hypot(w.x - b.x, w.z - b.z) < sight && know.seen.add(i))
      for (const a of all) if (Math.hypot(a.x - b.x, a.z - b.z) < sight) know.been.add(a)
      const at = goal && Math.hypot(goal.x - b.x, goal.z - b.z)
      if (goal?.w !== undefined && h.dyn.open[h.dyn.wheels[goal.w].k]) goal = null
      if (goal?.look && know.been.has(goal.look)) goal = null
      if (!goal || !pilot || (pilot.done && b.mode === 'ground' && at > 2) || pilot.stuck > 12) {
        if (pilot?.stuck > 12) stuck++
        const near = (list) => list.sort((q, r) => q[0] - r[0])[0]?.[1]
        const w = near([...know.seen].filter((i) => !h.dyn.open[h.dyn.wheels[i].k]).map((i) => [Math.hypot(h.dyn.wheels[i].x - b.x, h.dyn.wheels[i].z - b.z), i]))
        const u = w === undefined && near(all.filter((a) => !know.been.has(a)).map((a) => [Math.hypot(a.x - b.x, a.z - b.z) - a.z * 0.2 + rand() * 8, a]))
        if (!h.dyn.left) goal = { x: h.course.hall.exit.x, z: -L + 1.5, out: true }
        else if (w !== undefined) goal = { ...h.dyn.wheels[w], w }
        else if (u) goal = { ...u, look: u }
        else (know.been.clear(), (goal = { x: h.course.hall.exit.x, z: -L + 6 }))
        const path = seeker.path(b.x, Math.min(-0.6, b.z), goal.x, goal.z, rand() < 0.8)
        if (!path) return { t, deaths, stuck: 99 }
        pilot = new Pilot(path)
      }
      pilot.update(b, input, h.solids, DT)
      if (pilot.stuck > 2.5 && pilot.stuck % 3 > 1.5) {
        const k = Math.sin(t * 2) * 1.4
        const { x, z } = input
        input.x = x * Math.cos(k) - z * Math.sin(k)
        input.z = z * Math.cos(k) + x * Math.sin(k)
        input.jump = b.mode === 'ground'
      }
      const wheel = goal.w !== undefined && b.mode === 'ground' && Math.hypot(goal.x - b.x, goal.z - b.z) < 2
      if (wheel) {
        input.x = input.z = 0
        input.jump = false
        if (!p.work && (work -= DT) < 0) (core.receive('a', 'turn', { w: goal.w }), (work = 0.5))
      } else if (goal.out && b.z < -L + 3 && b.mode === 'ground') {
        input.x = Math.sign(goal.x - b.x) * Math.min(1, Math.abs(goal.x - b.x))
        input.z = -1
      } else if (wait > 0) {
        wait -= DT
        if (b.mode === 'ground') (input.x = input.z = 0), (input.jump = false)
      } else if (b.mode === 'ground' && rand() < who.pause * DT) wait = 0.5 + rand() * 3
      wet = b.mode === 'swim' ? wet + DT : 0
      if (wet) {
        const hunted = h.worms.some((w) => w.state === 'hunt' || w.state === 'strike')
        if (!hunted) hide = 0
        else if (!hide) hide = rand() < who.react ? 1 : 2
        if (hide === 1 && h.solids.ledgeNear(b.x, b.z, 14, h.solids.water.y + 1.35, edge)) (input.x = edge.nx), (input.z = edge.nz)
        input.sprint = hunted
        const k = who.straight * (wet < 0.7 ? 0.3 : 1)
        input.x *= k
        input.z *= k
      }
      move(b, input, h.solids, t, DT)
      core.receive('a', 'move', [b.x, b.y, b.z, b.vx, b.vz, b.facing, (b.sprinting ? F.sprint : 0) | (b.mode === 'climb' ? F.climb : 0)])
      if ((sent += DT) >= 0.0499) (core.step(sent, t), (sent = 0))
      for (const [type, m] of inbox.splice(0)) {
        if (type === 'worm' && m.type === 'shadow' && Math.hypot(m.x - b.x, m.z - b.z) < 14 && rand() < who.react) wait = 3 + rand() * 4
        if (type === 'worm' && m.type === 'warn' && b.mode === 'ground' && rand() < who.react) wait = 0
        if (type === 'worm' && ['notice', 'leap', 'lunge'].includes(m.type)) last = { notice: 'swimming', leap: 'jumping', lunge: h.worms[0].how === 'edge' && last !== 'swimming' ? 'edge' : last }[m.type]
        if (type === 'pushed') Object.assign(b, { vx: m.vx, vz: m.vz, vy: m.up, mode: 'air', on: null, dazed: 0.55 })
        if (type === 'caught') (dead = true), (how[last] = (how[last] ?? 0) + 1)
      }
      if (b.z < -L - 1.6 && !h.dyn.left) break
    }
    per[hall] = (per[hall] ?? 0) + t + extra - from
    if (dead) {
      deaths++
      extra += 3 + who.menu
      Object.assign(p, { held: 0, dead: true })
      core.receive('a', 'back', {})
    } else {
      Object.assign(p, { x: b.x, z: -L - 3.2 })
      core.receive('a', 'go', {})
    }
    inbox.length = 0
  }
  return { t: t + extra, deaths, stuck, per, how, halls: STAGES[stage - 1].halls.length }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [kind = 'average', stage = '1', runs = '8', first = '1'] = process.argv.slice(2)
  const all = Array.from({ length: +runs }, (_, i) => playStage(kind, +stage, i + +first))
  const mean = (f) => all.reduce((n, r) => n + f(r), 0) / all.length
  const mins = all.map((r) => r.t / 60).sort((a, b) => a - b)
  console.log(`${kind} stage ${stage}: ${mean((r) => r.t / 60).toFixed(1)} min (${mins[0].toFixed(0)} to ${mins.at(-1).toFixed(0)}), ${mean((r) => r.deaths).toFixed(1)} deaths, halls ${all[0].per.map((_, i) => mean((r) => (r.per[i] ?? 0) / 60).toFixed(1)).join(' + ')}, lost its way ${mean((r) => r.stuck).toFixed(1)}, died ${['swimming', 'jumping', 'edge'].map((k) => `${k} ${mean((r) => r.how[k] ?? 0).toFixed(1)}`).join(', ')}`)
}
