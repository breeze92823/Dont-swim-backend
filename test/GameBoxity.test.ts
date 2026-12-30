import assert from "assert";

import { dayOf } from "../src/shared/game/daily.js";
import { weekOf } from "../src/shared/game/stages/index.js";
import { newProfile } from "../src/shared/rules.js";

// What this server tells Boxity, checked against the shapes in docs.bloxity.io.
describe("reports to Boxity", () => {
  it("sends scores, stats and ribbons for accounts only, from the server's own save", async () => {
    Object.assign(process.env, { BLOXITY_REPORT_TOKEN: "t", BLOXITY_GAME_ID: "g", BLOXITY_API_URL: "http://boxity.test" });
    const sent: { url: string; body: any; auth: string }[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: any, o: any) => {
      const body = o.body ? JSON.parse(o.body) : null;
      sent.push({ url: String(url).replace("http://boxity.test", ""), body, auth: o.headers.Authorization });
      return new Response(JSON.stringify(String(url).includes("/owned") ? { owned: { a1: ["welcome"] } } : { ok: true }), { status: 200 });
    }) as any;
    try {
      const boxity: any = await import(`../src/boxity.js?reports` as any);
      const p: any = newProfile();
      Object.assign(p, { runs: 3, wins: 12, coinsEarned: 5000, best: { "normal-easy": 48000 } });
      Object.assign(p.game, { cleared: 10, highest: 11, stars: { 1: ["safe", "clean"], 2: ["safe"] }, endless: { week: weekOf(Date.now() / 1000), best: 4, ever: 11 }, days: { day: dayOf(Date.now()), count: 1 } });
      await boxity.loadRibbons("legion_a1", p);
      boxity.report("legion_a1", p);
      boxity.report("dev_x", p);
      await boxity.flush();
      const of = (part: string) => sent.filter((s) => s.url.includes(part));
      const boards = of("/leaderboards/")[0].body;
      assert(boards.boards.length <= 10, "Boxity allows ten boards");
      assert(boards.boards.every((b: any) => /^[a-z0-9_-]{1,32}$/.test(b.id)));
      assert.deepStrictEqual(Object.fromEntries(boards.scores.map((s: any) => [s.board, s.score])), { stage: 10, wins: 12, coins: 5000, endless: 4, "fast-normal-easy": 48000 });
      assert(boards.scores.every((s: any) => s.userId === "legion_a1"));
      assert.deepStrictEqual(of("/stats")[0].body.players, [{ userId: "legion_a1", values: { stage: 10, stars: 3, runs: 3, wins: 12, coins_earned: 5000 } }]);
      const won = of("/award").flatMap((s) => s.body.awards.map((a: any) => a.key));
      assert.deepStrictEqual(won.sort(), ["deeper", "endless", "survivor", "two_of_them"]);
      assert(sent.every((s) => s.auth === "Bearer t"));
      // Last week's Endless is not this week's.
      sent.length = 0;
      p.game.endless.week--;
      boxity.report("legion_a1", p);
      await boxity.flush();
      assert(!of("/leaderboards/")[0].body.scores.some((s: any) => s.board === "endless"));
    } finally {
      globalThis.fetch = real;
    }
  });
  it("takes a refusal (the dev channel gets them) for an answer, and keeps trying after a mere failure", async () => {
    Object.assign(process.env, { BLOXITY_REPORT_TOKEN: "t", BLOXITY_GAME_ID: "g", BLOXITY_API_URL: "http://boxity.test" });
    const real = globalThis.fetch;
    let status = 500;
    let asked = 0;
    globalThis.fetch = (async (url: any) => (String(url).includes("/leaderboards/") && asked++, new Response("{}", { status }))) as any;
    try {
      const boxity: any = await import(`../src/boxity.js?refused` as any);
      const p: any = newProfile();
      p.wins = 1;
      const flush = async () => (boxity.report("legion_a1", p), boxity.flush());
      await flush();
      await flush();
      assert.strictEqual(asked, 2, "a failure is tried again");
      status = 403;
      await flush();
      await flush();
      await flush();
      assert.strictEqual(asked, 3, "a refusal is not");
    } finally {
      globalThis.fetch = real;
    }
  });
});
