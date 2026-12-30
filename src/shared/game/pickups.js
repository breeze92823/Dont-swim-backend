// Things laid out by rule and not by hand, the same in every browser and on the server: Coins over
// the brave way across, and rings on the ceiling for the Grappling Hook.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { DECK } from './tuning.js'

const cache = new WeakMap()
function lay(course) {
  const coins = []
  const hooks = []
  const inside = (x, z) => course.platforms.find((p) => Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2)
  for (const r of course.routes) {
    if (r.id !== 'risky' && r.id !== 'hidden') continue
    let gone = 3
    for (let i = 1; i < r.path.length; i++) {
      const [x0, z0] = r.path[i - 1]
      const [x1, z1] = r.path[i]
      const d = Math.hypot(x1 - x0, z1 - z0)
      for (; gone < d; gone += 6.5) {
        const x = x0 + ((x1 - x0) * gone) / d
        const z = z0 + ((z1 - z0) * gone) / d
        if (z > -4 || z < -course.hall.length + 3) continue
        const p = inside(x, z)
        if (p?.move || p?.snap || p?.sink) continue
        coins.push({ x, y: p ? (p.y ?? DECK) + 1 : (course.water?.start ?? 0) + 0.45, z })
      }
      gone -= d
      // A ring over the far side of every long gap.
      const from = inside(x0, z0)
      const to = inside(x1, z1)
      if (to && !to.move && d > 9 && from !== to && z1 < -14) hooks.push({ x: x1, y: Math.min(course.hall.height - 0.4, 8.6), z: z1 + 1 })
    }
  }
  return { coins: coins.slice(0, 40), hooks: course.hooks ?? hooks.slice(0, 12) }
}
export function pickupsOf(course) {
  if (!cache.has(course)) cache.set(course, lay(course))
  return cache.get(course)
}
