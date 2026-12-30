import { schema, t, type SchemaType } from "@colyseus/schema";

// Who is in the game: what changes seldom. Positions go out as plain messages, only to the players in
// the same hall.
export const GamePlayer = schema(
  {
    name: t.string().default(""),
    uid: t.string().default(""), // verified Boxity id without prefix, "" = guest
    wins: t.uint32().default(0),
    hearts: t.uint8().default(3),
    stage: t.uint8().default(1),
    hall: t.uint8().default(0),
    hand: t.string().default(""),
    wear: t.string().default(""),
    skin: t.string().default(""),
    outfitKey: t.string().default(""),
    equipped: t.string().default(""),
    emote: t.string().default(""),
    emoteAt: t.float64().default(0),
    monster: t.boolean().default(false),
    party: t.string().default(""),
    away: t.boolean().default(false), // connection lost, place kept
  },
  "GamePlayer",
);
export type GamePlayer = SchemaType<typeof GamePlayer>;

export const GameState = schema(
  {
    players: t.map(GamePlayer), // by session id
    level: t.string().default("easy"),
    lightsOut: t.boolean().default(false),
    variant: t.uint8().default(0),
    knobs: t.string().default(""),
  },
  "GameState",
);
export type GameState = SchemaType<typeof GameState>;
