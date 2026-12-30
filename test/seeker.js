// Finds its own way from anywhere to anywhere in a hall, on foot, over gaps and through the water, as
// points for a Pilot. For proving that every wheel can be reached, and for bots that look for them.
// Knows nothing of floors that move: it swims past those.
const WALK = 1
const SWIM = 2.4
const HOP = 4.5 // costs as much as m walked

export class Seeker {
  constructor(course, solids) {
    const { half, length } = course.hall
    this.x0 = -half
    this.w = half * 2
    this.h = Math.ceil(length)
    const top = solids.water.y
    const n = this.w * this.h
    this.floor = new Int16Array(n).fill(-1) // the box stood on; -1 water, -2 nothing gets through
    const still = solids.boxes.filter((b) => !b.move && !b.blink && b !== solids.byId.bars && !b.off)
    this.boxes = still
    for (let i = 0; i < n; i++) {
      const x = this.xOf(i)
      const z = this.zOf(i)
      for (const p of solids.poles) if (Math.hypot(p.x - x, p.z - z) < p.r + 0.75) this.floor[i] = -2
      if (this.floor[i] === -2) continue
      still.forEach((b, k) => {
        if (this.floor[i] === -2 || b.y1 < top - 0.6 || b.y0 > 6) return
        const r = b.ledge ? 0 : 0.55
        if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) return
        if (b.ledge && b.y1 <= top + 1.35) this.floor[i] = k
        else if (b.y0 < 2.3) this.floor[i] = -2
      })
      if (this.floor[i] >= 0) continue
    }
  }
  xOf(i) { return this.x0 + (i % this.w) + 0.5 }
  zOf(i) { return -Math.floor(i / this.w) - 0.5 }
  at(x, z) {
    return Math.max(0, Math.min(this.h - 1, Math.floor(-z))) * this.w + Math.max(0, Math.min(this.w - 1, Math.floor(x - this.x0)))
  }
  // The nearest place somebody can be.
  open(x, z) {
    let best = this.at(x, z)
    let bestD = this.floor[best] === -2 ? Infinity : 0
    for (let dx = -2; dx <= 2 && bestD; dx++) for (let dz = -2; dz <= 2; dz++) {
      const c = this.at(x + dx, z + dz)
      const d = dx * dx + dz * dz
      if (this.floor[c] !== -2 && d < bestD) (best = c), (bestD = d)
    }
    return best
  }
  // hops: jump over gaps, or (false) swim through all of them. -> points, or null when there is no way
  path(ax, az, bx, bz, hops = true) {
    const { w, floor } = this
    const n = floor.length
    const from = this.open(ax, az)
    const to = this.open(bx, bz)
    const cost = new Float64Array(n).fill(Infinity)
    const back = new Int32Array(n).fill(-1)
    const buckets = []
    const put = (i, c, p) => {
      if (c >= cost[i]) return
      cost[i] = c
      back[i] = p
      ;(buckets[Math.floor(c)] ??= []).push(i)
    }
    put(from, 0, -1)
    for (let q = 0; q < buckets.length; q++) for (let k = 0; k < (buckets[q]?.length ?? 0); k++) {
      const i = buckets[q][k]
      if (Math.floor(cost[i]) !== q) continue
      if (i === to) q = buckets.length
      const cx = i % w
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = cx + dx
        const j = i + dx + dz * w
        if (c < 0 || c >= w || j < 0 || j >= n || floor[j] === -2) continue
        const climb = floor[j] >= 0 && floor[i] < 0 ? 2 : 0
        put(j, cost[i] + (floor[j] < 0 ? SWIM : WALK) + climb, i)
        // Over a gap of up to three cells
        if (!hops || floor[i] < 0 || floor[j] !== -1) continue
        for (let m = 2; m <= 4; m++) {
          const e = i + (dx + dz * w) * m
          if (cx + dx * m < 0 || cx + dx * m >= w || e < 0 || e >= n || floor[e] === -2) break
          if (floor[e] < 0) continue
          put(e, cost[i] + HOP, i)
          break
        }
      }
    }
    if (back[to] < 0 && to !== from) return null
    const cells = []
    for (let i = to; i >= 0; i = back[i]) cells.push(i)
    cells.reverse()
    const out = []
    for (let k = 1; k < cells.length; k++) {
      const [i, j] = [cells[k - 1], cells[k]]
      const jump = Math.abs((i % w) - (j % w)) > 1 || Math.abs(Math.floor(i / w) - Math.floor(j / w)) > 1
      if (jump) {
        out.push([this.xOf(i), this.zOf(i), ''], [this.xOf(j), this.zOf(j), 'jump'])
        continue
      }
      // Every third cell will do on the straight.
      if (k % 3 === 0 || (floor[i] < 0) !== (floor[j] < 0) || k === cells.length - 1) out.push([this.xOf(j), this.zOf(j), ''])
    }
    out.push([bx, bz, ''])
    return out
  }
}
