import { schema, t, type SchemaType } from "@colyseus/schema";

// What everyone in the hub sees. Private things (coins, items owned) go to their owner by message.
export const HubPlayer = schema(
  {
    name: t.string().default(""),
    uid: t.string().default(""), // verified Boxity id without prefix ("" = guest): matches chat messages
    wins: t.uint32().default(0),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    yaw: t.float32().default(0),
    speed: t.float32().default(0),
    air: t.int8().default(0), // 0 on the ground, 1 rising, -1 falling
    door: t.int8().default(-1), // index of the door this player waits behind
    away: t.boolean().default(false), // in a match: not drawn in the hub
    hand: t.string().default(""),
    wear: t.string().default(""),
    skin: t.string().default(""),
    outfitKey: t.string().default(""),
    equipped: t.string().default(""), // Boxity equipped ids + proportions as JSON
    emote: t.string().default(""),
    emoteAt: t.float64().default(0), // server epoch ms it started
  },
  "HubPlayer",
);
export type HubPlayer = SchemaType<typeof HubPlayer>;

export const HubDoor = schema(
  {
    status: t.string().default("idle"), // idle | open | teleporting
    seconds: t.uint8().default(0),
    members: t.string().default(""), // session ids joined by ",", leader first
  },
  "HubDoor",
);
export type HubDoor = SchemaType<typeof HubDoor>;

export const HubState = schema(
  {
    players: t.map(HubPlayer), // by session id
    doors: t.array(HubDoor), // in shared/layout.js DOORS order
    limitedLeft: t.uint16().default(0),
    limitedEnds: t.float64().default(0),
    knobs: t.string().default(""), // live Boxity event values as JSON
  },
  "HubState",
);
export type HubState = SchemaType<typeof HubState>;
