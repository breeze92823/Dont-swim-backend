import cors from "cors";
import { defineServer, defineRoom, WebSocketTransport } from "colyseus";

import { GameRoom } from "./rooms/GameRoom.js";
import { HubRoom } from "./rooms/HubRoom.js";
import { MAX_PAYLOAD_BYTES } from "./constants.js";

export default defineServer({
  transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD_BYTES }),
  // The client calls joinOrCreate("hub", ...); game rooms are made by the hub (src/games.ts).
  rooms: { hub: defineRoom(HubRoom), game: defineRoom(GameRoom) },
  express: (app) => {
    app.get("/health", (_req, res) => void res.sendStatus(200)); // Boxity's probe
    app.use(cors({ origin: process.env.CLIENT_ORIGIN || "*" }));
  },
});
