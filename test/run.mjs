// Runs the test files side by side, as many as there are processors, each in its own process and on
// its own port (test/server.ts). The one that walks every route of every hall is cut into parts.
import { spawn } from "child_process";
import { readdirSync } from "fs";
import { availableParallelism } from "os";

const PARTS = 6;
const jobs = readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".test.ts")).flatMap((file) => (file === "GameStages.test.ts" ? Array.from({ length: PARTS }, (_, k) => ({ file, part: `${k}/${PARTS}` })) : [{ file }]));
const run = ({ file, part = "" }, i) =>
  new Promise((done) => {
    let out = "";
    const p = spawn(process.execPath, ["node_modules/mocha/bin/mocha.js", "-r", "tsx", `test/${file}`, "--exit", "--timeout", "170000"], { env: { ...process.env, TEST_PORT: String(2570 + i), PART: part } });
    const kill = setTimeout(() => p.kill(), 300_000);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => {
      clearTimeout(kill);
      console.log(`\n=== ${file} ${part} (${code === 0 ? "ok" : "FAILED"})\n${out.split("\n").filter((l) => /✔|passing|failing|pending|Error|^\s+\d+\)|^\s+[-+] /.test(l)).join("\n")}`);
      done(code);
    });
  });
// Tests that watch a clock go first, a few at a time; the ones that only calculate would starve them.
const CLOCK = ["Hub", "GameRoom", "Countdown", "GameMove"];
const codes = [];
async function wave(list, most) {
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      codes.push(await run(list[i], jobs.indexOf(list[i])));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(list.length, most)) }, worker));
}
const timed = ({ file }) => CLOCK.includes(file.replace(".test.ts", ""));
await wave(jobs.filter(timed), 3);
await wave(jobs.filter((j) => !timed(j)), Math.max(2, availableParallelism() - 1));
process.exit(codes.every((c) => c === 0) ? 0 : 1);
