// Where things are. A course is one hall with the tunnel that leads into it; courses follow each
// other, each in its own coordinates: the tunnel comes in along +Z and ends at z = 0, the hall runs
// toward -Z. The spawn room stands at the far end of whichever tunnel the Stage Valve points at.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { BOTTOM, DECK } from './tuning.js'
import { Solids } from './solid.js'

export const TUNNEL = { half: 4.6, z0: 0, z1: 25, wall: 3.2, height: 7.4 } // straight walls, then an arch
export const SPAWN_ROOM = { half: 11, z0: 25.6, z1: 47, height: 11 }
export const DOORWAY = { half: 2, height: 6.6 }
// Set into the right wall of the tunnel: the keeper's counter. And the chest by the way out.
export const DESK = { z0: 8.5, z1: 16.5, y0: 1.75, y1: 3.1, deep: 2.3 }
export const CHEST = { x: 3.3, z: 3.6, w: 1.1, d: 2 }
export const GATE_Z = 1.2 // the gate at the tunnel's mouth, shut until it is paid for
export const SHUTTER_Z = 24.4 // comes down behind whoever has left the last hall
export const SPAWN_POINT = { x: 0, y: DECK, z: 41, facing: Math.PI, radius: 2.4 }
// Things to use, with F. at: where to stand; r: how near.
export const SPOTS = {
  quests: { x: -9.4, z: 39.6, r: 2.6 },
  shop: { x: 9, z: 36.4, r: 3.2 },
  valve: { x: 0, z: 45.2, r: 2.6 },
  desk: { x: 3.4, z: 12.5, r: 3 },
  chest: { x: 2, z: 3.6, r: 2.2 },
  gate: { x: 0, z: 2.6, r: 3.4 },
}

const WALL = 0.6

// room: with the spawn room at the tunnel's end, or (false) a shutter there.
export function buildSolids(course, room = true) {
  const s = new Solids()
  const T = TUNNEL
  const R = SPAWN_ROOM
  const H = course.hall
  const low = BOTTOM - 1

  if (room) {
    const rz = (R.z0 + R.z1) / 2
    const rd = R.z1 - R.z0
    s.box(0, rz, R.half * 2 + 2, rd + 2, low, DECK)
    s.box(-R.half - WALL / 2, rz, WALL, rd, DECK, R.height)
    s.box(R.half + WALL / 2, rz, WALL, rd, DECK, R.height)
    s.box(0, R.z1 + WALL / 2, R.half * 2, WALL, DECK, R.height)
    s.box(0, rz, R.half * 2, rd, R.height, R.height + 1)
    const side = (R.half - DOORWAY.half) / 2
    for (const k of [-1, 1]) s.box(k * (DOORWAY.half + side), (R.z0 + T.z1) / 2, side * 2, R.z0 - T.z1, DECK, R.height)
    s.box(0, (R.z0 + T.z1) / 2, DOORWAY.half * 2, R.z0 - T.z1, DOORWAY.height, R.height)
    for (const k of [-1, 1]) s.pole(k * 6.2, 29.6, 1.25, DECK, 4) // the old tanks
    s.box(-9.9, 45.9, 2, 2, DECK, 3.6) // the fan in the corner
    s.box(0, R.z1 - 0.6, 6.8, 1.2, DECK, 4.1) // the Stage Valve
  }
  // What closes the tunnel behind the player. Open until it is told to shut.
  s.byId.shutter = s.box(0, SHUTTER_Z + 0.3, T.half * 2, 0.6, DECK, T.height, { off: true })

  // Tunnel
  s.box(0, (T.z0 + T.z1) / 2, T.half * 2 + 1, T.z1 - T.z0 + 1, low, DECK)
  for (const k of [-1, 1]) s.box(k * (T.half + 0.5), (T.z0 + T.z1) / 2, 1, T.z1 - T.z0, DECK, T.height)
  s.box(0, (T.z0 + T.z1) / 2, T.half * 2, T.z1 - T.z0, T.height, T.height + 1)
  s.box(CHEST.x, CHEST.z, CHEST.w, CHEST.d, DECK, DECK + 1)
  s.byId.gate = s.box(0, GATE_Z, T.half * 2, 0.3, DECK, T.height, { off: true, noCamera: true })

  // Hall: floor, walls with a hole for the way in and one for the way out
  s.box(0, -H.length / 2, H.half * 2 + 2, H.length + 2, low, BOTTOM)
  s.box(-H.half - 0.5, -H.length / 2, 1, H.length, low, H.height)
  s.box(H.half + 0.5, -H.length / 2, 1, H.length, low, H.height)
  s.box(0, -H.length / 2, H.half * 2, H.length, H.height, H.height + 1)
  wallWithHole(s, 0.5, H, 0, T.half, T.height)
  wallWithHole(s, -H.length - 0.5, H, H.exit.x, H.exit.half, H.exit.height)
  // The bars across the way out, there until every lock is open (dynamics.js)
  s.byId.bars = s.box(H.exit.x, -H.length - 0.35, H.exit.half * 2, 0.3, DECK, H.exit.height, { noCamera: true, off: !course.locks })
  // The first metres of the next tunnel
  s.box(H.exit.x, -H.length - 13, H.exit.half * 2 + 1, 26, low, DECK)
  for (const k of [-1, 1]) s.box(H.exit.x + k * (H.exit.half + 0.5), -H.length - 13, 1, 26, DECK, H.exit.height)

  for (const p of course.platforms) {
    const top = p.y ?? DECK
    s.byId[p.id] = s.box(p.x, p.z, p.w, p.d, p.move || p.thin ? top - (p.thick ?? 1.1) : low, top, { ledge: !p.high, move: p.move ?? null, sinks: !!p.sink, vent: p.vent ?? null, pipe: !!p.pipe, noCamera: true })
  }
  for (const c of course.columns) {
    if (c.square) s.box(c.x, c.z, c.square, c.square, low, H.height)
    else {
      s.pole(c.x, c.z, c.r * 1.55, low, 1.2) // the flared foot
      s.pole(c.x, c.z, c.r * 1.2, 1.2, 3)
      s.pole(c.x, c.z, c.r, 3, H.height)
    }
  }
  // Walls inside the hall: { x, z, w, d, y0, y1 }
  for (const w of course.walls ?? []) {
    const b = s.box(w.x, w.z, w.w, w.d, w.y0 ?? low, w.y1 ?? H.height, { blink: w.blink ?? null })
    if (w.id) s.byId[w.id] = b
  }
  s.water = { y: course.water?.start ?? 0, x0: -H.half, x1: H.half, z0: -H.length, z1: 0 }
  s.zones = course.zones ?? []
  s.setTime(0)
  return s
}

function wallWithHole(s, z, hall, x, half, height) {
  const left = x - half + hall.half
  const right = hall.half - x - half
  s.box(-hall.half + left / 2, z, left, 1, BOTTOM - 1, hall.height)
  s.box(hall.half - right / 2, z, right, 1, BOTTOM - 1, hall.height)
  s.box(x, z, half * 2, 1, height, hall.height)
}

// Where the next course's own origin lies, seen from this one.
export const nextOrigin = (course) => ({ x: course.hall.exit.x, z: -course.hall.length - TUNNEL.z1 })

// Which part of the map somebody is in.
export function areaOf(x, z, course) {
  if (z > TUNNEL.z1) return 'spawn'
  if (z > 0) return 'tunnel'
  return z < -course.hall.length ? 'exit' : 'hall'
}

// Which routes were really walked: most of a route's own platforms touched. touched: Set of ids.
export function routesWalked(course, touched) {
  return course.routes.filter((r) => {
    const own = course.platforms.filter((p) => p.lane === r.id)
    return own.length > 0 && own.filter((p) => touched.has(p.id)).length >= Math.ceil(own.length * 0.6)
  }).map((r) => r.id)
}
