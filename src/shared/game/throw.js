// Things that are thrown: pebbles now, flares later.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
export const PEBBLE = { speed: 17, lift: 2.6, gravity: -20, cooldown: 0.45, most: 20, pile: 5, pileEvery: 25 }

// From the thrower's eyes along their view. yaw 0 looks toward -Z, pitch up is positive.
export function toss(x, y, z, yaw, pitch, out = {}) {
  const c = Math.cos(pitch)
  out.x = x - Math.sin(yaw) * 0.5
  out.y = y - 0.15
  out.z = z - Math.cos(yaw) * 0.5
  out.vx = -Math.sin(yaw) * c * PEBBLE.speed
  out.vy = Math.sin(pitch) * PEBBLE.speed + PEBBLE.lift
  out.vz = -Math.cos(yaw) * c * PEBBLE.speed
  out.age = 0
  return out
}

// -> 'water' the moment it falls in, 'solid' when it hits something, '' while it flies.
export function fly(p, solids, dt) {
  p.age += dt
  p.vy += PEBBLE.gravity * dt
  p.x += p.vx * dt
  p.y += p.vy * dt
  p.z += p.vz * dt
  for (const b of solids.boxes) {
    if (b.off) continue
    if (p.x <= b.x0 || p.x >= b.x1 || p.y <= b.y0 || p.y >= b.y1 || p.z <= b.z0 || p.z >= b.z1) continue
    const top = p.vy < 0 && p.y > b.y1 - 0.5
    if (top) {
      p.y = b.y1 + 0.01
      p.vy = Math.abs(p.vy) * 0.35
      p.vx *= 0.55
      p.vz *= 0.55
    } else {
      p.x -= p.vx * dt * 1.5
      p.z -= p.vz * dt * 1.5
      p.vx *= -0.3
      p.vz *= -0.3
    }
    return 'solid'
  }
  if (p.y < (solids.water?.y ?? 0) && solids.inWater(p.x, p.z)) return 'water'
  return ''
}
