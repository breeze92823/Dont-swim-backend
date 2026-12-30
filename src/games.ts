// Puts parties into game rooms. A game room lives in the same process as the hub its players came
// from, so a party always lands together; other parties from this server that chose the same door
// fill it up.
import { matchMaker } from "colyseus";

import * as C from "./constants.js";
import type { GameRoom } from "./rooms/GameRoom.js";

export interface Guest {
  hub: string; // hub room id
  sid: string; // their session in that hub
  uid: string;
  name: string;
  wins: number;
  look: Record<string, string>;
  party?: string; // the same for everybody who came through the door together
}
const open = new Map<string, Set<GameRoom>>(); // door kind -> rooms with space

export const gameKey = (mode: string, difficulty: string, club = "") => `${mode}/${difficulty}/${club}`;
export function listed(room: GameRoom, on: boolean): void {
  if (!open.has(room.key)) open.set(room.key, new Set());
  if (on) open.get(room.key)!.add(room);
  else open.get(room.key)!.delete(room);
}

// club: keeps the players of a private hub ("Play with friends") to themselves.
export async function seatParty(mode: string, difficulty: string, club: string, guests: Guest[]): Promise<any[]> {
  const key = gameKey(mode, difficulty, club);
  const rooms = [...(open.get(key) ?? [])].filter((r) => r.free >= guests.length);
  let room = rooms.sort((a, b) => a.free - b.free)[0];
  if (!room) {
    const made = await matchMaker.createRoom("game", { mode, difficulty, key });
    room = matchMaker.getLocalRoomById(made.roomId) as unknown as GameRoom;
  }
  room.expected += guests.length;
  try {
    const party = Math.random().toString(36).slice(2, 10);
    const seats = [];
    for (const g of guests) seats.push(await matchMaker.reserveSeatFor(room.listing, { ...g, party, pass: room.pass } as any));
    return seats;
  } finally {
    room.expected -= guests.length;
  }
}
// A running game that has no player for its worm yet.
export function monsterRoom(): GameRoom | undefined {
  return [...open.values()].flatMap((s) => [...s]).filter((r) => r.canHaveMonster).sort((a, b) => b.clients.length - a.clients.length)[0];
}
export async function seatMonster(room: GameRoom, guest: Guest): Promise<any> {
  return matchMaker.reserveSeatFor(room.listing, { ...guest, pass: room.pass, monster: true } as any);
}
export const MAX = C.GAME_MAX_CLIENTS;
