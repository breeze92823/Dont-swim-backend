// Where the worm can swim: a 1 m grid of the hall's open water, distances over it, and straight-line
// checks. Moving platforms are not in it: the worm passes under them.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
const CLEAR = 1.05 // m the middle of the worm keeps from walls

export class Nav {
  constructor(solids) {
    const w = solids.water
    this.x0 = w.x0
    this.z0 = w.z0
    this.w = Math.round(w.x1 - w.x0)
    this.h = Math.round(w.z1 - w.z0)
    const n = this.w * this.h
    this.open = new Uint8Array(n)
    this.dist = new Int16Array(n)
    this.queue = new Int32Array(n)
    this.goal = -1
    this.boxes = solids.boxes.filter((b) => !b.move && !b.off && b.y1 > -1 && b.y0 < -1)
    this.poles = solids.poles.filter((p) => p.y0 < -1)
    this.cells = []
    for (let i = 0; i < n; i++) {
      const x = this.xOf(i)
      const z = this.zOf(i)
      if (x - w.x0 < 1.6 || w.x1 - x < 1.6 || z - w.z0 < 1.6 || w.z1 - z < 1.6) continue
      let ok = true
      for (const b of this.boxes) {
        if (b.x0 - x > CLEAR || x - b.x1 > CLEAR || b.z0 - z > CLEAR || z - b.z1 > CLEAR) continue
        const dx = Math.max(b.x0 - x, 0, x - b.x1)
        const dz = Math.max(b.z0 - z, 0, z - b.z1)
        if (dx * dx + dz * dz < CLEAR * CLEAR) ok = false
      }
      for (const p of this.poles) if (Math.hypot(p.x - x, p.z - z) < p.r + CLEAR) ok = false
      if (ok) this.open[i] = 1
    }
    // Keep only the largest connected piece, so every open cell can reach every other.
    const seen = new Uint8Array(n)
    let best = []
    for (let i = 0; i < n; i++) {
      if (!this.open[i] || seen[i]) continue
      this.flood(i)
      const part = []
      for (let k = 0; k < n; k++) if (this.dist[k] >= 0) (part.push(k), (seen[k] = 1))
      if (part.length > best.length) best = part
    }
    this.open.fill(0)
    for (const k of best) this.open[k] = 1
    this.cells = best
    this.goal = -1
  }
  xOf(i) {
    return this.x0 + (i % this.w) + 0.5
  }
  zOf(i) {
    return this.z0 + Math.floor(i / this.w) + 0.5
  }
  at(x, z) {
    const i = Math.max(0, Math.min(this.w - 1, Math.floor(x - this.x0)))
    const j = Math.max(0, Math.min(this.h - 1, Math.floor(z - this.z0)))
    return j * this.w + i
  }
  // The open cell nearest to a point.
  near(x, z, most = 14) {
    const c = this.at(x, z)
    if (this.open[c]) return c
    const ci = c % this.w
    const cj = Math.floor(c / this.w)
    let best = -1
    let bestD = Infinity
    for (let r = 1; r < most; r++) {
      for (let j = cj - r; j <= cj + r; j++) {
        if (j < 0 || j >= this.h) continue
        const edge = j === cj - r || j === cj + r
        for (let i = ci - r; i <= ci + r; i += edge ? 1 : r * 2) {
          if (i < 0 || i >= this.w) continue
          const k = j * this.w + i
          if (!this.open[k]) continue
          const d = (this.xOf(k) - x) ** 2 + (this.zOf(k) - z) ** 2
          if (d < bestD) {
            bestD = d
            best = k
          }
        }
      }
      if (best >= 0 && r * r > bestD) break
    }
    return best >= 0 ? best : this.cells[0]
  }
  // Distance to `goal` (10 per straight step) in every cell; -1 = unreachable.
  flood(goal) {
    const { w, h, open, dist, queue } = this
    dist.fill(-1)
    let head = 0
    let tail = 0
    queue[tail++] = goal
    dist[goal] = 0
    while (head < tail) {
      const c = queue[head++]
      const i = c % w
      const j = (c / w) | 0
      const d = dist[c] + 1
      if (i > 0 && open[c - 1] && dist[c - 1] < 0) (dist[c - 1] = d), (queue[tail++] = c - 1)
      if (i < w - 1 && open[c + 1] && dist[c + 1] < 0) (dist[c + 1] = d), (queue[tail++] = c + 1)
      if (j > 0 && open[c - w] && dist[c - w] < 0) (dist[c - w] = d), (queue[tail++] = c - w)
      if (j < h - 1 && open[c + w] && dist[c + w] < 0) (dist[c + w] = d), (queue[tail++] = c + w)
    }
    this.goal = goal
  }
  // Is there open water on the straight line, `gap` metres wide on both sides?
  clear(ax, az, bx, bz, gap = 0.75) {
    for (const b of this.boxes) if (hits(ax, az, bx, bz, b.x0 - gap, b.x1 + gap, b.z0 - gap, b.z1 + gap)) return false
    const dx = bx - ax
    const dz = bz - az
    const l2 = dx * dx + dz * dz || 1e-6
    for (const p of this.poles) {
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l2))
      if (Math.hypot(ax + dx * t - p.x, az + dz * t - p.z) < p.r + gap) return false
    }
    return true
  }
  // Where to steer from (x, z) to get to (tx, tz). Fills out.x, out.z; returns the way's length in m.
  next(x, z, tx, tz, out) {
    const goal = this.near(tx, tz)
    out.x = this.xOf(goal)
    out.z = this.zOf(goal)
    if (this.clear(x, z, out.x, out.z)) return Math.hypot(out.x - x, out.z - z)
    if (goal !== this.goal) this.flood(goal)
    let c = this.near(x, z)
    const way = this.dist[c]
    // Walk down the distances and aim for the furthest point that can be seen.
    out.x = this.xOf(c)
    out.z = this.zOf(c)
    for (let i = 0; i < 26 && this.dist[c] > 0; i++) {
      const d = this.dist[c]
      const col = c % this.w
      let n = c
      if (col > 0 && this.dist[c - 1] === d - 1) n = c - 1
      if (col < this.w - 1 && this.dist[c + 1] === d - 1 && (n === c || i % 2)) n = c + 1
      if (c >= this.w && this.dist[c - this.w] === d - 1 && (n === c || i % 2)) n = c - this.w
      if (c + this.w < this.dist.length && this.dist[c + this.w] === d - 1 && (n === c || i % 2)) n = c + this.w
      if (n === c) break
      c = n
      if (i > 0 && !this.clear(x, z, this.xOf(c), this.zOf(c), 0.6)) break
      out.x = this.xOf(c)
      out.z = this.zOf(c)
    }
    return way
  }
}

function hits(ax, az, bx, bz, x0, x1, z0, z1) {
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dz = bz - az
  if (Math.abs(dx) < 1e-9) {
    if (ax <= x0 || ax >= x1) return false
  } else {
    const u = (x0 - ax) / dx
    const v = (x1 - ax) / dx
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  if (Math.abs(dz) < 1e-9) {
    if (az <= z0 || az >= z1) return false
  } else {
    const u = (z0 - az) / dz
    const v = (z1 - az) / dz
    t0 = Math.max(t0, Math.min(u, v))
    t1 = Math.min(t1, Math.max(u, v))
  }
  return t0 < t1
}
