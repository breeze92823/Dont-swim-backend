import { listen } from "@colyseus/tools";

import app from "./app.config.js";
import { connectDb } from "./db.js";
import { installBoxity } from "./boxity.js";
import { installRoomReporter } from "./legion-room-reporter.js";

await connectDb(); // never throws: degrades to an in-memory store
await listen(app); // PORT, or 2567
installRoomReporter();
void installBoxity();
