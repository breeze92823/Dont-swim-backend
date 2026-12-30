import cors from "cors";
import { defineServer, defineRoom, WebSocketTransport } from "colyseus";

import { HubRoom } from "./rooms/HubRoom.js";
import { MAX_PAYLOAD_BYTES } from "./constants.js";

export default defineServer({
  transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD_BYTES }),
  // The only room: the games behind the doors run inside it (src/games.ts).
  rooms: { hub: defineRoom(HubRoom) },
  express: (app) => {
    app.get("/health", (_req, res) => void res.sendStatus(200)); // Boxity's probe
    app.use(cors({ origin: process.env.CLIENT_ORIGIN || "*" }));
  },
});
