// Where a moving platform is. A pure function of the server clock, so every player sees it in the
// same place without anything being sent.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.

// move.r: goes round in a circle of that radius instead.
// move: { x, y, z: how far it travels each way from its middle, period: s there and back, phase: 0..1 }
export function offsetAt(move, t, out) {
  const a = (t / move.period + (move.phase ?? 0)) * Math.PI * 2
  const s = Math.sin(a)
  // Eased at both ends, so nobody is thrown off when it turns round.
  out.x = (move.x ?? 0) * s
  out.y = (move.y ?? 0) * s
  out.z = (move.z ?? 0) * s
  if (move.r) {
    out.x += move.r * Math.cos(a)
    out.z += move.r * s
  }
  return out
}
