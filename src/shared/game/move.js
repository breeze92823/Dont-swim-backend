// One body moving through a stage: running, jumping, riding platforms, swimming, diving and climbing
// out. Runs in the browser for the local player and on the server to check them. No drawing in here.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { blows } from './solid.js'
import { BODY, BOTTOM, CLIMB, MOVE, SWIM } from './tuning.js'

export const newBody = (x = 0, y = 0, z = 0, facing = 0) => ({
  x, y, z, // feet
  vx: 0, vy: 0, vz: 0,
  facing,
  mode: 'air', // 'ground' | 'air' | 'swim' | 'climb'
  under: false, // head below the surface
  sprinting: false,
  on: null, // the box stood on
  sinceGround: 1,
  jumpQueued: 0,
  against: 0, // s spent swimming against an edge
  climb: null, // { box, t, fx, fy, fz, tx, tz }: from and to, relative to the box
  air: SWIM.air,
  stamina: SWIM.stamina,
  tired: false, // sprint-swimming needs some stamina back first
  // What happened in the last move(), for sound, effects and the server. Cleared every call.
  landed: 0, // speed of a landing
  splash: 0, // speed of falling in
  jumped: false,
  climbed: false,
  launched: false, // by a steam vent
  swum: 0, // m swum
  doubled: false, // the second jump in the air is used up
  boosted: false,
  fuel: 1, // jetpack, 0..1
  dazed: 0, // s of little control after a push
  hook: null, // { x, y, z, t }: being pulled to a ring on the ceiling
})
// What a body can do: `b.can` (campaign.js perks()), kept when it is placed somewhere else.
const airOf = (b) => SWIM.air * (b.can?.air ?? 1)
const staminaOf = (b) => SWIM.stamina * (b.can?.stamina ?? 1)
export const JET = { time: 1.15, refill: 1.6, push: 36, most: 4.2 } // s of thrust, s to refill on the ground, m/s2, m/s
export const HOOK = { reach: 24, speed: 15, near: 2.2, up: 6.5, uses: 3, most: 2.6 }

export const newInput = () => ({ x: 0, z: 0, jump: false, hold: false, sprint: false, dive: false })

const MAX_DT = 1 / 60
const ledge = { box: null, nx: 0, nz: 0, d: 0 }
const stream = { x: 0, z: 0 }
const levelOf = (solids) => (solids.water ? solids.water.y : 0)

export function place(b, x, y, z, facing = b.facing) {
  Object.assign(b, newBody(x, y, z, facing))
  b.air = airOf(b)
  b.stamina = staminaOf(b)
}

// input: x, z = wanted direction in the world (length up to 1); jump = pressed since the last call.
// `time` = server seconds at the END of this step. Long steps are cut up so nobody passes through walls.
export function move(b, input, solids, time, dt) {
  b.landed = b.splash = b.swum = 0
  b.jumped = b.climbed = b.launched = b.boosted = false
  if (input.jump) b.jumpQueued = MOVE.buffer
  const n = Math.max(1, Math.ceil(dt / MAX_DT - 1e-6))
  const h = dt / n
  for (let i = 1; i <= n; i++) step(b, input, solids, time - dt + h * i, h)
}

function step(b, input, solids, time, dt) {
  // Whatever carries the body moves first, and takes it along.
  const ride = b.on && (b.on.move || b.on.sinks) ? b.on : null
  let cx = 0
  let cy = 0
  let cz = 0
  if (ride) {
    cx = ride.x0
    cy = ride.y1
    cz = ride.z0
  }
  solids.setTime(time)
  if (ride) {
    cx = ride.x0 - cx
    cy = ride.y1 - cy
    cz = ride.z0 - cz
    b.x += cx
    b.y += cy
    b.z += cz
  }
  b.jumpQueued = Math.max(0, b.jumpQueued - dt)
  b.dazed = Math.max(0, b.dazed - dt)

  if (b.hook) hooked(b, solids, dt)
  else if (b.mode === 'climb') climbing(b, dt)
  else if (b.mode === 'swim') swimming(b, input, solids, dt)
  else walking(b, input, solids, dt, cx / dt, cz / dt)

  b.under = b.mode === 'swim' && b.y + BODY.eye < levelOf(solids)
  b.air = b.under ? Math.max(0, b.air - dt) : Math.min(airOf(b), b.air + dt * SWIM.airBack)
  if (b.sprinting && b.mode === 'swim') b.stamina = Math.max(0, b.stamina - dt)
  else b.stamina = Math.min(staminaOf(b), b.stamina + dt * SWIM.staminaBack)
  if (b.stamina === 0) b.tired = true
  else if (b.stamina > staminaOf(b) * 0.25) b.tired = false
}

// vent: { period, on (s), phase, power }
export const blowing = blows
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
function turn(b, x, z, dt) {
  if (Math.hypot(x, z) < 0.05) return
  const d = wrap(Math.atan2(x, z) - b.facing)
  const m = MOVE.turn * dt
  b.facing = wrap(b.facing + Math.max(-m, Math.min(m, d)))
}

// Eases the horizontal speed toward a target by at most `rate` m/s.
function steer(b, tx, tz, rate) {
  const dx = tx - b.vx
  const dz = tz - b.vz
  const d = Math.hypot(dx, dz)
  const k = d <= rate ? 1 : rate / d
  b.vx += dx * k
  b.vz += dz * k
}

function slide(b, solids, wantX, wantZ, dt) {
  // Speed into a wall is lost; speed along it is kept. Being pushed out of something never adds any.
  const x = (b.x - wantX) / dt
  const z = (b.z - wantZ) / dt
  if (x * b.vx < 0) b.vx = Math.abs(x) > Math.abs(b.vx) ? 0 : b.vx + x
  if (z * b.vz < 0) b.vz = Math.abs(z) > Math.abs(b.vz) ? 0 : b.vz + z
}

function walking(b, input, solids, dt, carryX, carryZ) {
  const grounded = b.mode === 'ground'
  const len = Math.hypot(input.x, input.z)
  const k = len > 1 ? 1 / len : 1
  b.sprinting = input.sprint && len > 0.1
  // Live events may make everybody faster or floatier, never slower: every way has to stay possible.
  const speed = (b.sprinting ? MOVE.sprint : MOVE.run) * Math.max(1, b.knobs?.moveSpeed ?? 1)
  const hop = MOVE.jump * Math.max(1, b.knobs?.jumpPower ?? 1)
  steer(b, input.x * k * speed, input.z * k * speed, (b.dazed ? 0.12 : 1) * (!grounded ? (len > 0.05 ? MOVE.airAccel : MOVE.airAccel * 0.25) : len > 0.05 ? MOVE.accel : MOVE.decel) * dt)

  b.sinceGround = grounded ? 0 : b.sinceGround + dt
  let leaving = false
  if (b.jumpQueued > 0 && b.sinceGround <= MOVE.coyote) {
    b.vy = hop
    // A jump keeps the speed of the platform it started from.
    b.vx += carryX
    b.vz += carryZ
    b.jumpQueued = 0
    b.sinceGround = 1
    b.jumped = true
    leaving = true
  } else if (b.jumpQueued > 0 && !grounded && b.can?.doubleJump && !b.doubled) {
    b.vy = hop * 0.92
    b.jumpQueued = 0
    b.doubled = b.jumped = true
  }
  if (grounded) {
    b.doubled = false
    b.fuel = Math.min(1, b.fuel + dt / JET.refill)
  } else if (b.can?.jetpack && input.hold && b.fuel > 0 && b.sinceGround > 0.25 && b.vy < JET.most) {
    b.vy = Math.min(JET.most, b.vy + JET.push * dt)
    b.fuel = Math.max(0, b.fuel - dt / JET.time)
    b.boosted = true
  }

  b.x += b.vx * dt
  b.z += b.vz * dt
  const wantX = b.x
  const wantZ = b.z
  if (solids.resolve(b, BODY.radius, BODY.height, MOVE.step)) {
    slide(b, solids, wantX, wantZ, dt)
    const now = Math.hypot(b.vx, b.vz)
    if (now > MOVE.sprint * 1.3) {
      b.vx *= (MOVE.sprint * 1.3) / now
      b.vz *= (MOVE.sprint * 1.3) / now
    }
  }

  const under = solids.boxUnder(b.x, b.y, b.z, BODY.radius, MOVE.step)
  const ground = under ? under.y1 : -Infinity
  // Stood on a steam vent while it blows, or water risen over the floor.
  const lift = under?.vent && grounded && blowing(under.vent, solids.time) ? under.vent.power ?? 13 : 0
  if (lift && !leaving) {
    b.vy = lift
    b.launched = true
    leaving = true
  }
  if (grounded && !leaving && b.y < levelOf(solids) + SWIM.enterY - 0.1 && solids.inWater(b.x, b.z)) {
    b.mode = 'swim'
    b.on = null
    b.against = 0
    b.splash = 1.5
    return
  }
  if (grounded && !leaving && b.y - ground < MOVE.snap) {
    b.y = ground
    b.vy = 0
    b.on = under
  } else {
    if (grounded && !leaving) {
      b.vx += carryX
      b.vz += carryZ
    }
    b.mode = 'air'
    b.on = null
    const before = b.y
    b.vy += MOVE.gravity * Math.min(1, b.knobs?.gravity ?? 1) * dt
    b.y += b.vy * dt
    if (b.vy > 0) {
      const top = solids.ceiling(b.x, before + BODY.height - 0.05, b.z, BODY.radius * 0.7) - BODY.height
      if (b.y > top) {
        b.y = top
        b.vy = 0
      }
    }
    if (b.y <= ground && b.vy <= 0) {
      b.y = ground
      b.landed = Math.max(b.landed, -b.vy)
      b.vy = 0
      b.mode = 'ground'
      b.on = under
      b.sinceGround = 0
    } else if (b.y < levelOf(solids) + SWIM.enterY && solids.inWater(b.x, b.z)) {
      b.splash = Math.max(b.splash, -b.vy)
      b.mode = 'swim'
      b.vy *= 0.35
      b.vx *= 0.7
      b.vz *= 0.7
      b.against = 0
    }
  }
  turn(b, input.x, input.z, dt)
}

// Pulled to a ring on the ceiling, then let go with a swing upward.
function hooked(b, solids, dt) {
  const h = b.hook
  h.t += dt
  const dx = h.x - b.x
  const dy = h.y - 1.9 - b.y
  const dz = h.z - b.z
  const d = Math.hypot(dx, dy, dz)
  b.mode = 'air'
  b.on = null
  b.sinceGround = 1
  if (d < HOOK.near || h.t > HOOK.most) {
    b.hook = null
    b.vx *= 0.55
    b.vz *= 0.55
    b.vy = HOOK.up
    return
  }
  const k = 1 - Math.exp(-7 * dt)
  b.vx += ((dx / d) * HOOK.speed - b.vx) * k
  b.vy += ((dy / d) * HOOK.speed - b.vy) * k
  b.vz += ((dz / d) * HOOK.speed - b.vz) * k
  b.x += b.vx * dt
  b.y += b.vy * dt
  b.z += b.vz * dt
  b.facing = Math.atan2(dx, dz)
  if (solids.resolve(b, BODY.radius, BODY.height, 0.6) && h.t > 0.6) b.hook = null
}

function swimming(b, input, solids, dt) {
  const len = Math.hypot(input.x, input.z)
  const k = len > 1 ? 1 / len : 1
  b.sprinting = input.sprint && len > 0.3 && !b.tired && b.stamina > 0
  const speed = (b.sprinting ? SWIM.sprint : SWIM.speed) * (b.swimBoost ?? 1) * (b.can?.swim ?? 1)
  const top = levelOf(solids)
  steer(b, input.x * k * speed, input.z * k * speed, (len > 0.05 ? SWIM.accel : SWIM.glide) * dt)

  const down = input.dive && b.air > 0
  const wantY = Math.max(BOTTOM + 0.05, top + (down ? SWIM.deepest : SWIM.floatY))
  const vy = Math.max(-SWIM.dive, Math.min(SWIM.rise, (wantY - b.y) * 4))
  b.vy += (vy - b.vy) * Math.min(1, dt * 7)

  const px = b.x
  const pz = b.z
  solids.flow(b.x, b.z, stream)
  b.x += (b.vx + stream.x) * dt
  b.y = Math.max(BOTTOM + 0.02, b.y + b.vy * dt) // the floor: never inside it, or it would push sideways
  b.z += (b.vz + stream.z) * dt
  const wantX = b.x
  const wantZ = b.z
  if (solids.resolve(b, BODY.radius, BODY.height, 0)) slide(b, solids, wantX, wantZ, dt)
  const under = solids.boxUnder(b.x, b.y, b.z, BODY.radius, MOVE.step)
  if (under && b.y < under.y1) {
    b.y = under.y1
    b.vy = Math.max(0, b.vy)
  }
  b.swum += Math.hypot(b.x - px, b.z - pz)
  turn(b, input.x, input.z, dt)

  // Out of the water: pressing jump near an edge, or simply swimming at one.
  if (b.y > top + SWIM.floatY - 0.7 && !down && solids.ledgeNear(b.x, b.z, BODY.radius + CLIMB.reach, top + CLIMB.height, ledge)) {
    const toward = len > 0.1 ? (input.x * ledge.nx + input.z * ledge.nz) / len : 0
    const touching = ledge.d < BODY.radius + 0.12
    b.against = touching && toward > 0.3 ? b.against + dt : 0
    if (b.against >= CLIMB.hold || (b.jumpQueued > 0 && toward > -0.2)) return startClimb(b, ledge)
  } else b.against = 0
  // Walked into the shallows.
  if (!solids.inWater(b.x, b.z)) b.mode = 'air'
  // The water has fallen away, or a floor has come up underneath.
  else if (under && b.y <= under.y1 + 0.02 && under.y1 > top - 0.5) {
    b.mode = 'ground'
    b.on = under
  }
}

function startClimb(b, l) {
  const { box } = l
  const inside = 0.55
  // Straight in over the edge, kept away from the corners.
  const px = Math.min(box.x1 - inside, Math.max(box.x0 + inside, b.x))
  const pz = Math.min(box.z1 - inside, Math.max(box.z0 + inside, b.z))
  b.climb = { box, t: 0, fx: b.x - box.x0, fy: b.y - box.y1, fz: b.z - box.z0, tx: px - box.x0, tz: pz - box.z0 }
  b.mode = 'climb'
  b.on = null
  b.jumpQueued = 0
  b.against = 0
  b.sprinting = false
  b.vx = b.vy = b.vz = 0
  b.facing = Math.atan2(l.nx, l.nz)
}

function climbing(b, dt) {
  const c = b.climb
  c.t = Math.min(1, c.t + dt / CLIMB.time)
  // Up first, then forward.
  const up = 1 - (1 - Math.min(1, c.t * 1.5)) ** 2
  const f = Math.max(0, (c.t - 0.35) / 0.65)
  const over = f * f * (3 - 2 * f)
  b.x = c.box.x0 + c.fx + (c.tx - c.fx) * over
  b.z = c.box.z0 + c.fz + (c.tz - c.fz) * over
  b.y = c.box.y1 + c.fy * (1 - up) + (c.t < 1 ? 0.05 * Math.sin(c.t * Math.PI) : 0)
  if (c.t < 1) return
  b.y = c.box.y1
  b.mode = 'ground'
  b.on = c.box
  b.sinceGround = 0
  b.climb = null
  b.climbed = true
}
