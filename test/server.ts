import { ColyseusTestServer } from "@colyseus/testing";

import appConfig from "../src/app.config.js";

// One server per test file. Files run at once, each on its own port (run.mjs); the library's own
// boot() ignores the port for a ready-made server, so it is started here.
let server: Promise<ColyseusTestServer<typeof appConfig>> | null = null;
async function start() {
  await (appConfig as any).listen(Number(process.env.TEST_PORT) || 2568);
  return new ColyseusTestServer<typeof appConfig>(appConfig as any);
}
export const testServer = () => (server ??= start());
const timer = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Waits, and on a machine that can't keep up waits on until messages have had time to arrive (2 s more
// at most), so that a busy computer does not look like a bug.
export async function sleep(ms: number): Promise<void> {
  await timer(ms);
  for (let calm = 0, tries = 0; calm < 2 && tries < 60; tries++) {
    const from = performance.now();
    await timer(10);
    calm = performance.now() - from < 28 ? calm + 1 : 0;
  }
}
// For answers: until there is one.
export async function until<T>(get: () => T | undefined | null | false, ms = 8000): Promise<T> {
  for (const from = performance.now(); performance.now() - from < ms; await timer(15)) {
    const got = get();
    if (got) return got;
  }
  throw new Error("no answer");
}
