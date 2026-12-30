// 2: wooden floors that drift. The safe lane's links slide sideways, the middle zigzags on rafts, and
// the long swims of the risky lane each have one that comes and goes.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { lane, makeHall, paintArrows, random } from '../gen.js'

export function movingFloors(v) {
  const h = makeHall({ seed: 200 + v, length: 128, mirror: v % 2 === 1 })
  const rand = random(900 + v)
  const m = v % 2 === 1 ? -1 : 1
  for (const p of lane(h, 'safe')) if (p.id.endsWith('b')) Object.assign(p, { wood: true, w: 6, move: { x: 4.2, period: 11 + rand() * 4, phase: rand() } })
  lane(h, 'normal').forEach((p, i) => Object.assign(p, { wood: i % 3 !== 2, tint: i % 3 === 2 ? '#9fb6cf' : undefined, w: 7, d: 7, move: { x: 3.6, z: i % 2 ? 1.4 : 0, period: 10 + rand() * 5, phase: rand() } }))
  const r = lane(h, 'risky')
  for (let i = 1; i < r.length; i++) {
    const a = r[i - 1]
    const b = r[i]
    const gap = a.z - a.d / 2 - (b.z + b.d / 2)
    if (gap < 9) continue
    h.platforms.push({ id: `raft${i}`, lane: 'risky', x: (a.x + b.x) / 2 + m, z: (a.z - a.d / 2 + b.z + b.d / 2) / 2, w: 4.5, d: 3.6, wood: true, move: { z: gap / 2 - 2.6, period: 13 + rand() * 4, phase: rand() } })
  }
  return paintArrows(h, 1, rand)
}
