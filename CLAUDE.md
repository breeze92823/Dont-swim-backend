# Don't Swim: BACKEND (hub and game server)

Colyseus + MongoDB. The 3D client is `../Dont-swim`. This server runs the hub and the games behind its doors.

- `npm start` (tsx watch, port 2567), `npm run build`, `npm test` (every test file in its own process, see `test/run.mjs`), `npm run bots -- 19` (walking players in a running hub, for looks and FPS).
- **Prices, rewards, chances, cooldowns, unlocks: `src/shared/economy.js`, the only place.** `src/shared/` (also `layout.js`, `rules.js`, `parties.js`) is plain JS shared with the client: edit it here only, the client copies it (`npm run sync-shared`, automatic before dev/build; a test fails when the copies differ).
- Never any Gems, Robux or other premium currency.
- One room, `hub` (`src/rooms/HubRoom.ts`), 20 players. Movement is relayed and bounded. Parties, countdowns, Coins, crates, limited stock and unlocks are decided here. `act()` runs one change at a time on a copy of the profile and keeps it only once saved.
- `src/db.ts`: `MongoStore`, or `MemoryStore` when `MONGODB_URI` is unset. Saves are compare-and-set on `rev`, so one account on two pods cannot duplicate anything. Limited Crate stock is one shared counter per season.
- `src/boxity.ts`: every call to Boxity (token verify, ads verify, leaderboards, stats, ribbons, event knobs, video items). Reports are off unless `BLOXITY_REPORT_TOKEN` and `BLOXITY_GAME_ID` are injected. An account id only ever comes from `verifyPlayer()`.
- Match results: the server hands out `startMatch`; `finishMatchFor(sessionId, { result, coinsEarned, time })` pays. In production, results sent by a browser count as "quit" unless `HUB_CLIENT_RESULTS=1`: match server code should call `finishMatchFor` itself.

## The game
- `src/game.ts` (10 players; places only from `src/games.ts`, same process as the hub) gives `src/shared/game/core.js` a clock, a wire and the hub's saves. **It is not a Colyseus room:** everything goes over the player's hub connection as `g` messages `[type, message]`, because Boxity's relay refuses some players a second connection. The hub session is the only writer of a profile (`HubRoom.actFor`); rewards that can't be saved wait in `owed`.
- `src/shared/game/` is plain JS, also run by the client: `core.js` decides everything; `campaign.js`, `daily.js` are pure functions over `profile.game`.
- **A new or changed hall must pass `STAGE=7 npx mocha -r tsx test/GameStages.test.ts`**: a bot walks every route of every layout without gear.
- **Prices and pay:** after a change run `npx tsx scripts/halls.ts` (only if halls changed) and `node scripts/pace.mjs`; `test/GameMoney.test.ts` keeps the average player between 18 and 26 hours.
- Load: `npx tsx test/gamebots.ts 10` plays with real connections and prints the cost of a step.
