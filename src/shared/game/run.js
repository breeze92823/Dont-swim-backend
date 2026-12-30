// Hearts, and what being caught costs.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
export const HEARTS = 3
export const SAFE_AFTER = 3 // s nothing can hurt a player who has just come back

export const newRun = () => ({ hearts: HEARTS, streak: 0, catches: 0, safeUntil: 0 })

// -> true when that was the last heart: the streak is lost, everything else is kept.
export function caught(run) {
  run.catches++
  run.hearts = Math.max(0, run.hearts - 1)
  if (run.hearts) return false
  run.streak = 0
  return true
}
export function comeBack(run, time) {
  if (!run.hearts) run.hearts = HEARTS
  run.safeUntil = time + SAFE_AFTER
}
