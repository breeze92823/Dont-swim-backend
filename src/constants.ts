// Technical limits of the server. Prices, rewards and chances live in shared/economy.js.
export const ROOM_MAX_CLIENTS = 20; // players per hub (the deploy workflow reads this as roomSize)

export const GAME_MAX_CLIENTS = 10; // players in one game behind the doors
export const READY_SECONDS = 40; // how long a place in a game waits for a slow browser

export const PROD = process.env.NODE_ENV === "production";
// This game's slug on Boxity (keep in step with GAME_SLUG in the client's src/config.js).
export const GAME_SLUG = process.env.BLOXITY_GAME_SLUG || "dont-swim";

// Until a match server exists, results reach the hub from the player's own browser, which can lie.
// So production only counts results that server code reports (HubRoom.finishMatchFor). Set
// HUB_CLIENT_RESULTS=1 to accept the browser's word (still bounded by MATCH_REWARDS).
export const CLIENT_RESULTS = process.env.HUB_CLIENT_RESULTS === "1" || !PROD;

export const NAME_MAX = 24;
export const EQUIPPED_MAX = 1500; // the avatar's equipped ids as JSON
export const OUTFIT_KEY_MAX = 600;
export const MAX_PAYLOAD_BYTES = 8 * 1024;
export const RECONNECT_SECONDS = 20;
export const PATCH_MS = 80;
export const BOARD_SIZE = 10;
export const BOARD_EVERY_MS = 60_000;
export const DRAIN_MS = 8_000; // how long players get to hop to a fresh pod on a deploy
