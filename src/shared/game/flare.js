// Flares: light in the dark, in the hand or wherever they were thrown.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { fly } from './throw.js'

export const FLARE = { burn: 75, gutter: 12, water: 4.5, speed: 12.5, lift: 3.2, reach: 1.5, fright: 6 } // s, s, s, m/s, m/s, m, m

export const newFlare = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, left: FLARE.burn, flying: false, wet: false, age: 0 })

export function tossFlare(f, x, y, z, yaw, pitch) {
  const c = Math.cos(pitch)
  f.x = x - Math.sin(yaw) * 0.6
  f.y = y - 0.2
  f.z = z - Math.cos(yaw) * 0.6
  f.vx = -Math.sin(yaw) * c * FLARE.speed
  f.vy = Math.sin(pitch) * FLARE.speed + FLARE.lift
  f.vz = -Math.cos(yaw) * c * FLARE.speed
  f.flying = true
  f.age = 0
  return f
}
// Burns down, flies and lies. -> 'water' | 'solid' | 'out' | ''
export function burnFlare(f, solids, dt) {
  if (f.left <= 0) return ''
  f.left -= dt
  if (f.left <= 0) return 'out'
  if (!f.flying) return ''
  const hit = fly(f, solids, dt)
  if (hit === 'water') {
    f.flying = false
    f.wet = true
    f.y = (solids.water?.y ?? 0) - 0.05
    f.left = Math.min(f.left, FLARE.water)
  } else if (hit === 'solid' && Math.hypot(f.vx, f.vy, f.vz) < 2.2) f.flying = false
  return hit
}
// 0..1: how bright. Flickers, and gutters before it dies.
export function brightness(left, time) {
  if (left <= 0) return 0
  const calm = 0.9 + 0.1 * Math.sin(time * 17) * Math.sin(time * 11.3)
  if (left > FLARE.gutter) return calm
  const k = left / FLARE.gutter
  return calm * (0.25 + 0.75 * k) * (Math.sin(time * 23) * Math.sin(time * 7.1) > 0.55 * k + 0.2 ? 0.35 : 1)
}
