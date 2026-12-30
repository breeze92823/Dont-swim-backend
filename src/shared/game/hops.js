// The gaps people jump over or swim through: where a worm lies in wait. Worked out from the written paths, once a hall.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
const cache = new WeakMap()

// -> [{ x, z, r (which route), i (how far along it) }]
export function hopsOf(course) {
  if (cache.has(course)) return cache.get(course)
  const over = (x, z) => course.platforms.some((p) => Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2)
  const hops = []
  course.routes.forEach((route, r) => {
    for (let i = 1; i < route.path.length; i++) {
      const [ax, az] = route.path[i - 1]
      const [bx, bz] = route.path[i]
      const d = Math.hypot(bx - ax, bz - az)
      // Every stretch of open water on the way; in a longer one it waits nearer to the far side.
      let from = -1
      for (let s = 0; s <= d; s += 0.2) {
        const wet = !over(ax + ((bx - ax) * s) / d, az + ((bz - az) * s) / d)
        if (wet && from < 0) from = s
        if (wet || from < 0) continue
        const m = from + (s - from) * (s - from < 5 ? 0.5 : 0.62)
        if (s - from > 1.2 && s - from < 14 && d > 0) hops.push({ x: ax + ((bx - ax) * m) / d, z: az + ((bz - az) * m) / d, r, i })
        from = -1
      }
    }
  })
  cache.set(course, hops)
  return hops
}
