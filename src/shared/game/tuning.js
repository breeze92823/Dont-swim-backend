// How moving feels in the game. Metres and seconds. Starting values: tune by playing.
// Water is at y = 0, platform tops at DECK.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
export const DECK = 0.7
export const BOTTOM = -5 // the floor of every hall, under water

export const BODY = { radius: 0.42, height: 1.8, eye: 1.65 }

export const MOVE = {
  run: 5.5, // the only speed on land: there is no running faster
  most: 7.5, // nothing a player does alone goes faster (used by the server's check, not by movement)
  accel: 60,
  decel: 50,
  airAccel: 20,
  turn: 12, // rad/s the body turns toward its heading
  gravity: -22,
  jump: 8.2,
  coyote: 0.12, // s after leaving a ledge a jump still counts
  buffer: 0.14, // s a jump pressed before landing is remembered
  step: 0.4, // ledges up to this height are walked onto
  snap: 0.4, // stays glued to the ground over drops up to this
}

export const SWIM = {
  speed: 2.6,
  sprint: 3.6,
  accel: 9,
  glide: 3.2, // how quickly a swimmer slows down without input
  floatY: -1.35, // feet when floating: the head is out of the water
  enterY: -0.75, // feet this deep = swimming
  dive: 2.4, // m/s down
  rise: 2.6, // m/s back up
  deepest: -3.6, // feet
  air: 20, // s
  airBack: 6, // times faster than it is used
  stamina: 6, // s of sprint-swimming
  staminaBack: 0.55, // of a second per second
}

export const CLIMB = {
  reach: 0.9, // m from the edge
  height: 1.35, // edges up to this far above the water can be climbed
  time: 0.42,
  hold: 0.06, // s of swimming against the edge before it climbs by itself
}
