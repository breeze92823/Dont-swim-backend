// Puts parties into games. A game lives in the same process as the hub its players came from, so a
// party always lands together; other parties from this server that chose the same door fill it up.
import { Game } from "./game.js";

export interface Guest {
  hub: string; // hub room id
  sid: string; // their session in that hub, also their id in the game
  uid: string;
  name: string;
  wins: number;
  look: Record<string, string>;
  party?: string; // the same for everybody who came through the door together
  monster?: boolean; // plays the worm
}
const running = new Map<string, Game>(); // by id
const open = new Map<string, Set<Game>>(); // door kind -> games

export const gameById = (id: string): Game | undefined => running.get(id);
export const gameKey = (mode: string, difficulty: string, club = "") => `${mode}/${difficulty}/${club}`;
export function listed(game: Game, on: boolean): void {
  if (!open.has(game.key)) open.set(game.key, new Set());
  if (on) open.get(game.key)!.add(game);
  else open.get(game.key)!.delete(game);
}
export const closed = (game: Game): void => void running.delete(game.id);

// club: keeps the players of a private hub ("Play with friends") to themselves.
export function seatParty(mode: string, difficulty: string, club: string, guests: Guest[]): Game {
  const key = gameKey(mode, difficulty, club);
  let game = [...(open.get(key) ?? [])].filter((g) => g.free >= guests.length).sort((a, b) => a.free - b.free)[0];
  if (!game) running.set((game = new Game({ mode, difficulty, key })).id, game);
  const party = Math.random().toString(36).slice(2, 10);
  for (const g of guests) game.expect({ ...g, party });
  return game;
}
// A running game that has no player for its worm yet.
export function monsterGame(): Game | undefined {
  return [...running.values()].filter((g) => g.canHaveMonster).sort((a, b) => b.count - a.count)[0];
}
