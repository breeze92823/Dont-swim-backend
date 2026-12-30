// The eight doors and who is waiting behind them. Single-threaded and synchronous, so two players
// joining "at once" are simply handled one after the other.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.
import { DOORS } from './layout.js'
import { PARTY } from './economy.js'

export class Parties {
  // onChange(door) after anything visible changed; onStart(door, members) when a party teleports.
  constructor({ onChange, onStart }) {
    this.onChange = onChange
    this.onStart = onStart
    this.serial = 0
    this.doors = DOORS.map((d, index) => ({ ...d, index, status: 'idle', members: [], seconds: 0, left: 0, partyId: '' }))
  }

  doorOf(id) {
    return this.doors.find((d) => d.members.includes(id)) || null
  }

  // -> '' when the player is in, else why not.
  join(id, doorId, unlocked) {
    const d = this.doors.find((x) => x.id === doorId)
    if (!d) return 'unknown'
    if (this.doorOf(id)) return 'already'
    if (!unlocked) return 'locked'
    if (d.status === 'teleporting') return 'teleporting'
    if (d.members.length >= PARTY.maxPlayers) return 'full'
    if (!d.members.length) {
      d.status = 'open'
      d.left = d.seconds = PARTY.countdown
      d.partyId = `${d.id}-${Date.now().toString(36)}-${++this.serial}`
    }
    d.members.push(id)
    this.onChange(d)
    return ''
  }

  // Leaving, kicked or disconnected. The next in line becomes the leader (members[0]).
  leave(id) {
    const d = this.doorOf(id)
    if (!d || d.status === 'teleporting') return null
    d.members = d.members.filter((m) => m !== id)
    if (!d.members.length) this.reset(d)
    this.onChange(d)
    return d
  }

  // START NOW: the leader only.
  startNow(id) {
    const d = this.doorOf(id)
    if (!d || d.status !== 'open' || d.members[0] !== id) return false
    this.launch(d)
    return true
  }

  launch(d) {
    d.status = 'teleporting'
    d.left = PARTY.teleportTime
    d.seconds = 0
    this.onChange(d)
    this.onStart(d, [...d.members])
  }

  reset(d) {
    d.status = 'idle'
    d.members = []
    d.left = d.seconds = 0
    d.partyId = ''
  }

  tick(dt) {
    for (const d of this.doors) {
      if (d.status === 'idle') continue
      d.left -= dt
      if (d.status === 'teleporting') {
        if (d.left > 0) continue
        this.reset(d)
        this.onChange(d)
      } else if (d.left <= 0) this.launch(d)
      else if (Math.ceil(d.left) !== d.seconds) {
        d.seconds = Math.ceil(d.left)
        this.onChange(d)
      }
    }
  }
}

// The object handed to startMatch() on every member's client.
export function matchFor(door, players) {
  return {
    mode: door.mode, // 'normal' | 'lightsOut' ('monster' from the monster pad)
    difficulty: door.difficulty,
    lightsOut: door.mode === 'lightsOut',
    partyId: door.partyId,
    players, // [{ id, name, leader }]
  }
}
