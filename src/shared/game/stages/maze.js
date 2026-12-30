// 15: flooded corridors. Each way keeps to its own two columns of cells, so all of them get through;
// other openings and dead ends join them up into a maze. The hidden way runs over the walls.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { lane, makeHall, paintArrows, random } from '../gen.js'

const W = 12 // a cell
const WALL = 5.2
export const maze = (stage, index, length, o = {}) => (v) => {
  const seed = o.seed ?? stage * 1000 + index * 100 + v
  const rand = random(seed + 3)
  const h = makeHall({ seed, length, hidden: true })
  const L = h.hall.length
  // Only the shores, the last floors and the way out of the plain hall are kept.
  const tail = Object.fromEntries(h.routes.map((r) => [r.id, r.path.slice(r.id === 'risky' ? -4 : r.id === 'hidden' ? -3 : r.id === 'safe' ? -7 : -7)]))
  const ends = lane(h, 'risky').slice(-1)
  h.platforms = h.platforms.filter((p) => !p.lane || p === ends[0])
  ends[0].lane = ''
  h.columns = []
  const z0 = -13
  const z1 = -(L - 37)
  const rows = Math.max(4, Math.round((z0 - z1) / 11))
  const D = (z0 - z1) / rows
  const cx = (c) => -30 + c * W
  const cz = (r) => z0 - D * (r + 0.5)
  // open[r][c]: ways south (to the next row) and east
  const south = Array.from({ length: rows + 1 }, () => new Array(6).fill(false))
  const east = Array.from({ length: rows }, () => new Array(6).fill(false))
  const bands = { safe: [0, 1], normal: [2, 3], risky: [4, 5] }
  for (const [id, [a, b]] of Object.entries(bands)) {
    let c = rand() < 0.5 ? a : b
    const path = [[cx(c), -8]]
    south[0][c] = true
    let step = 0
    for (let r = 0; r < rows; r++) {
      const visit = (col) => {
        const dry = id === 'safe' || (id === 'normal' ? step % 2 === 1 : step % 3 === 2)
        const x = cx(col)
        const z = cz(r)
        if (dry) h.platforms.push({ id: `${id[0]}${step}`, lane: id, x, z, w: id === 'safe' ? 8.4 : 6.4, d: id === 'safe' ? D - 3 : 5.4 })
        path.push([x, z, id === 'safe' ? 'jump' : ''])
        step++
      }
      visit(c)
      if (r < rows - 1 && rand() < 0.62) {
        const to = c === a ? b : a
        east[r][a] = true
        c = to
        visit(c)
      }
      south[r + 1][c] = true
    }
    // From the last cell out into the open water and on to the way out
    path.push([cx(c), z1 - 1.5])
    const r = h.routes.find((q) => q.id === id)
    r.path = [...path, ...(id === 'normal' ? [[-3, -(L - 26) + 5]] : []), ...tail[id]]
  }
  // Other openings: some join two ways, some lead nowhere.
  for (let r = 0; r < rows; r++) for (let c = 0; c < 6; c++) {
    if (c < 5 && rand() < 0.26) east[r][c] = true
    if (rand() < 0.22) south[r][c] = true
  }
  const wall = (x, z, w, d) => h.walls.push({ x, z, w, d, y1: WALL })
  for (let r = 0; r <= rows; r++) for (let c = 0; c < 6; c++) {
    const z = z0 - D * r
    if (!south[r][c]) wall(cx(c), z, W, 0.8)
    else for (const s of [-1, 1]) wall(cx(c) + s * (W / 2 - 0.9), z, 1.8, 0.8)
  }
  for (const s of [-1, 1]) wall(s * 37, z0, 2, 0.8), wall(s * 37, z1, 2, 0.8)
  for (let r = 0; r < rows; r++) for (let c = -1; c < 6; c++) {
    const x = cx(c) + W / 2
    if (c < 0 || c === 5 || !east[r][c]) wall(x, cz(r), 0.8, D)
    else for (const s of [-1, 1]) wall(x, cz(r) + s * (D / 2 - 0.8), 0.8, 1.6)
  }
  // Over the top: up three crates on the shore, then along an old pipe on the walls.
  const x = cx(3) + W / 2
  const own = []
  ;[1.9, 3.1, 4.3].forEach((y, i) => h.platforms.push({ id: `hs${i}`, lane: '', x: x - 3.4 + i * 1.7, z: -5.2 - i * 1.5, w: 1.7, d: 1.7, y, high: true }))
  const n = Math.max(4, Math.round((z0 - z1 + 3) / 13))
  const d = (z0 - z1 + 3) / n
  for (let i = 0; i < n; i++) {
    const z = z0 + 2.6 - d * (i + 0.5)
    h.platforms.push({ id: `h${i}`, lane: 'hidden', x, z, w: 1, d: d - (i % 2 ? 1.6 : 0), y: WALL + 0.35, thin: true, thick: 0.9, pipe: true, high: true })
    own.push([x, z + d / 2 - 1.2, i ? 'jump' : 'up'], [x, z, 'thin'], [x, z - d / 2 + 1.2, 'thin'])
  }
  h.routes.find((r) => r.id === 'hidden').path = [[x - 3.4, -3], [x - 3.4, -5.2, 'up'], [x - 1.7, -6.7, 'up'], [x, -8.2, 'up'], ...own, [x, z1 - 4], [21, -(L - 17)], [19, -(L - 14)], [18, -(L - 7)], [18, -(L + 2)]]
  Object.assign(h, { maze: true }, o.course)
  if (v % 2) flip(h)
  return paintArrows(h, 0.12, random(seed + 33))
}
function flip(h) {
  h.side = -1
  h.hall.exit.x *= -1
  for (const list of [h.platforms, h.columns, h.lamps, h.walls]) for (const p of list) p.x *= -1
  for (const r of h.routes) for (const p of r.path) p[0] *= -1
}
