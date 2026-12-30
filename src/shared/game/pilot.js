// Plays a route by itself: for tests, for checking that every route works without gear, and for the
// bots that fill a room. Fills `input` for move().
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { blows } from './solid.js'

export class Pilot {
  // path: [[x, z, how, id], ...]; how: 'jump' leaps on the way TO this point, 'dive' stays under,
  // 'up' jumps onto something higher, 'vent' waits to be launched, 'turn' turns valve number id, 'water'
  // waits until the water is at height id, 'steam' until wall id is gone, 'thin' must be hit exactly.
  // With an id (of a platform) the point moves with that platform.
  constructor(path) {
    this.path = path
    this.at = 0
    this.stuck = 0
    this.goal = { x: 0, z: 0 }
    this.turn = -1 // a valve to be turned now: whoever runs the pilot does it and sets it back
  }
  get done() {
    return this.at >= this.path.length
  }
  aim(solids) {
    const [x, z, how, id] = this.path[this.at]
    const b = id && how !== 'turn' && how !== 'water' && how !== 'steam' ? solids.byId[id] : null
    this.goal.x = x + (b ? b.x0 - (b.home.x - b.home.w / 2) : 0)
    this.goal.z = z + (b ? b.z0 - (b.home.z - b.home.d / 2) : 0)
    return this.goal
  }
  update(b, input, solids, dt) {
    input.x = input.z = 0
    input.jump = input.sprint = input.dive = false
    let g
    while (!this.done) {
      g = this.aim(solids)
      const how = this.path[this.at][2]
      if (Math.hypot(g.x - b.x, g.z - b.z) > (how === 'vent' ? 0.7 : how === 'thin' ? 0.5 : 1)) break
      if (how === 'vent' && !b.launched) return void (this.stuck += dt) // stand still until it blows
      if (how === 'turn') this.turn = this.path[this.at][3]
      const ready = how !== 'water' && how !== 'steam' ? true : how === 'water' ? Math.abs(solids.water.y - this.path[this.at][3]) < 0.15 : [0, 0.5, 1].every((s) => !blows(solids.byId[this.path[this.at][3]].blink, solids.time + s))
      if (!ready) return void (this.stuck += dt)
      this.at++
      this.stuck = 0
    }
    if (this.done) return
    this.stuck += dt
    const how = this.path[this.at][2]
    const d = Math.hypot(g.x - b.x, g.z - b.z)
    input.x = (g.x - b.x) / d
    input.z = (g.z - b.z) / d
    input.dive = how === 'dive'
    if (b.mode === 'climb' || b.mode === 'air' || b.mode === 'swim') return
    if (how === 'up') {
      // Onto something higher: run at it and jump just before.
      const up = solids.boxUnder(b.x + input.x * 1.5, b.y + 1.5, b.z + input.z * 1.5, 0.1, 0.1)
      input.jump = !!up && up.y1 > b.y + 0.35
      return
    }
    // A step in the way: hop onto it.
    const wall = solids.boxUnder(b.x + input.x * 0.8, b.y + 1.5, b.z + input.z * 0.8, 0.1, 0.1)
    if (wall && wall.y1 > b.y + 0.42) return void (input.jump = true)
    if (how !== 'jump') return
    // Jump off the last bit of the platform.
    input.sprint = d > 5
    const ahead = solids.boxUnder(b.x + input.x * 0.9, b.y, b.z + input.z * 0.9, 0.1, 0.4)
    input.jump = !ahead || ahead.y1 < b.y - 1
  }
}
