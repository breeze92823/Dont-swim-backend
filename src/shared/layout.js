// Where things stand in the hub (metres, +X east, +Z south, +Y up). Shared by the client, which
// builds the room from it, and the server, which checks that a player really is at a door.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.

export const HALL = { minX: -30, maxX: 30, minZ: -26, maxZ: 26, height: 21 }
export const SPAWN = { x: -4, z: 4, radius: 3.2, yaw: Math.PI }
export const DOOR = { width: 4, height: 5.2, roomWidth: 6.4, roomDepth: 6.5, pad: 3.6, padOffset: 2.4 }

const north = (x) => ({ x, z: HALL.minZ, nx: 0, nz: 1 })
const east = (z) => ({ x: HALL.maxX, z, nx: -1, nz: 0 })

// n = the direction the door faces (into the hall).
export const DOORS = [
  { id: 'n-easy-1', mode: 'normal', difficulty: 'easy', ...north(-23) },
  { id: 'n-easy-2', mode: 'normal', difficulty: 'easy', ...north(-11.5) },
  { id: 'n-medium', mode: 'normal', difficulty: 'medium', ...north(0) },
  { id: 'n-hard', mode: 'normal', difficulty: 'hard', ...north(11.5) },
  { id: 'lo-easy-1', mode: 'lightsOut', difficulty: 'easy', ...east(-16.5) },
  { id: 'lo-easy-2', mode: 'lightsOut', difficulty: 'easy', ...east(-7) },
  { id: 'lo-medium', mode: 'lightsOut', difficulty: 'medium', ...east(2.5) },
  { id: 'lo-hard', mode: 'lightsOut', difficulty: 'hard', ...east(12) },
]

export const padCentre = (d) => ({ x: d.x + d.nx * DOOR.padOffset, z: d.z + d.nz * DOOR.padOffset })
// Where party member `slot` (0-3) stands inside the little room, and where a leaver is put back.
export function roomSlot(d, slot) {
  const side = slot % 2 ? 1.1 : -1.1
  const deep = 1.9 + Math.floor(slot / 2) * 1.8
  return { x: d.x - d.nx * deep + d.nz * side, z: d.z - d.nz * deep + d.nx * side }
}
export const exitSpot = (d) => ({ x: d.x + d.nx * 5.6, z: d.z + d.nz * 5.6 })

// True on the glowing square (with `slack` metres to spare).
export function onPad(d, x, z, slack = 0) {
  const c = padCentre(d)
  const h = DOOR.pad / 2 + slack
  return Math.abs(x - c.x) <= h && Math.abs(z - c.z) <= h
}

// Interactive spots: walk onto a ring, or stand near an object.
export const SPOTS = {
  medic: { x: 11.6, z: 0.2, radius: 1.7 },
  equipment: { x: -14.6, z: 11.2, radius: 1.7 },
  gift: { x: 2.6, z: -7.6, radius: 3.4 },
  crate: { x: -23.6, z: -2.2, radius: 3.6 },
  limited: { x: -23.6, z: -10.2, radius: 3.6 },
  monster: { x: 1.5, z: 14.2, radius: 1.7 },
}
