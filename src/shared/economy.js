// THE one file for every price, reward, chance, cooldown and unlock in the hub.
// Currency is Coins (earned in matches and gifts); doors unlock with Wins. There is no premium
// currency anywhere in this game: never add one here.
// EDIT ONLY in Dont-swim-backend/src/shared: `npm run sync-shared` copies it into the client.

export const PARTY = {
  maxPlayers: 4,
  countdown: 20, // s from the first player entering to the teleport
  hideStartBelow: 5, // s: START NOW disappears for the last seconds
  teleportTime: 3, // s a door shows "Teleporting..." before it opens again
}

// Wins needed to open each door.
export const UNLOCKS = {
  normal: { easy: 0, medium: 3, hard: 10 },
  lightsOut: { easy: 5, medium: 15, hard: 30 },
}

// What a match may pay. `coins` is the base for a win, `maxCoins` the most one match can report,
// `minTime` the fastest believable win in seconds.
export const MATCH_REWARDS = {
  normal: {
    easy: { coins: 80, maxCoins: 160, minTime: 20 },
    medium: { coins: 150, maxCoins: 300, minTime: 30 },
    hard: { coins: 260, maxCoins: 520, minTime: 40 },
  },
  lightsOut: {
    easy: { coins: 170, maxCoins: 340, minTime: 20 },
    medium: { coins: 290, maxCoins: 580, minTime: 30 },
    hard: { coins: 480, maxCoins: 960, minTime: 40 },
  },
}

export const MONSTER_GAME = { price: 600 } // Coins for "Join a random game as a monster"
export const MONSTER_PAY = 75 // Coins for each player caught, times the door's own multiplier

export const RARITY = {
  common: { label: 'Common', color: '#b9c4d0' },
  uncommon: { label: 'Uncommon', color: '#5fdc6b' },
  rare: { label: 'Rare', color: '#4db4ff' },
  epic: { label: 'Epic', color: '#c46bff' },
  legendary: { label: 'Legendary', color: '#ffc531' },
}

// Used up in a match. Stacks.
export const MEDIC = {
  bandage: { name: 'Bandage', desc: 'Gives one heart back.', price: 45, rarity: 'common' },
  energy: { name: 'Fizzy Drink', desc: 'Swim faster for 15 s.', price: 90, rarity: 'uncommon' },
  medkit: { name: 'Medkit', desc: 'Gives all hearts back.', price: 140, rarity: 'uncommon' },
  oxygen: { name: 'Air Tank', desc: 'One more minute under water.', price: 180, rarity: 'rare' },
  lifebuoy: { name: 'Lifebuoy', desc: 'Get back up once.', price: 380, rarity: 'epic' },
}
export const MEDIC_MAX = 99

// Kept forever. slot: 'hand' is carried, 'wear' is worn; one of each at a time.
// No price = found in crates only.
export const EQUIPMENT = {
  flashlight: { name: 'Flashlight', desc: 'Lights the way.', slot: 'hand', price: 250, rarity: 'common' },
  goggles: { name: 'Goggles', desc: 'See clearly under water.', slot: 'wear', price: 320, rarity: 'common' },
  flare: { name: 'Flare', desc: 'Scares the monster off.', slot: 'hand', price: 480, rarity: 'uncommon' },
  floatie: { name: 'Pool Ring', desc: 'Float without tiring.', slot: 'wear', price: 650, rarity: 'uncommon' },
  snorkel: { name: 'Snorkel', desc: 'Breathe near the surface.', slot: 'wear', price: 900, rarity: 'rare' },
  noodle: { name: 'Pool Noodle', desc: 'Bonk!', slot: 'hand', price: 1100, rarity: 'rare' },
  duck: { name: 'Duck Hat', desc: 'It quacks. Sometimes.', slot: 'wear', rarity: 'rare' },
  finhat: { name: 'Shark Fin', desc: 'Blend in.', slot: 'wear', rarity: 'epic' },
  launcher: { name: 'Bubble Launcher', desc: 'Traps things in bubbles.', slot: 'hand', rarity: 'epic' },
  trident: { name: 'Golden Trident', desc: 'Ruler of the deep end.', slot: 'hand', rarity: 'legendary' },
}

// The worm you are when you play the monster. boost = extra Coins from everything, always.
export const SKINS = {
  classic: { name: 'Classic', boost: 0.1, price: 800, rarity: 'common', color: '#f3b6bd' },
  toxic: { name: 'Toxic', boost: 0.25, price: 2600, rarity: 'uncommon', color: '#7be04a' },
  gold: { name: 'Gold', boost: 0.5, price: 7500, rarity: 'epic', color: '#ffc928' },
  lava: { name: 'Lava', boost: 0.75, rarity: 'epic', color: '#ff5a26' },
  cosmic: { name: 'Cosmic', boost: 1, price: 24000, rarity: 'legendary', color: '#3b2bff' },
}

// `chance` values are percentages and add up to 100 in each crate; the shop shows them as they are.
// A duplicate pays `dupe` Coins instead.
export const CRATES = {
  wooden: {
    name: 'Wooden Crate', price: 220, rarity: 'common',
    drops: [
      { kind: 'medic', id: 'bandage', qty: 3, chance: 30 },
      { kind: 'medic', id: 'energy', qty: 2, chance: 22 },
      { kind: 'equipment', id: 'flashlight', chance: 16, dupe: 90 },
      { kind: 'equipment', id: 'goggles', chance: 14, dupe: 110 },
      { kind: 'equipment', id: 'duck', chance: 10, dupe: 200 },
      { kind: 'skin', id: 'toxic', chance: 5, dupe: 700 },
      { kind: 'equipment', id: 'launcher', chance: 3, dupe: 600 },
    ],
  },
  limited: {
    name: 'Limited Crate', price: 950, rarity: 'legendary',
    stock: 2500, // shared by every player on every server
    seasonDays: 7, // restocks when the countdown ends
    seasonEpoch: Date.UTC(2026, 11, 28), // a Monday
    drops: [
      { kind: 'medic', id: 'lifebuoy', qty: 2, chance: 36 },
      { kind: 'equipment', id: 'snorkel', chance: 24, dupe: 350 },
      { kind: 'equipment', id: 'finhat', chance: 18, dupe: 600 },
      { kind: 'skin', id: 'gold', chance: 9, dupe: 2200 },
      { kind: 'skin', id: 'lava', chance: 8, dupe: 2600 },
      { kind: 'equipment', id: 'trident', chance: 4, dupe: 3000 },
      { kind: 'skin', id: 'cosmic', chance: 1, dupe: 7000 },
    ],
  },
}

export const FREE_GIFT = {
  cooldownMs: 4 * 60 * 60 * 1000,
  adSkipMs: 2 * 60 * 60 * 1000, // time a rewarded video takes off the wait
  first: 250, // Coins in a player's very first gift
  drops: [
    { kind: 'coins', min: 60, max: 120, chance: 80 },
    { kind: 'coins', min: 200, max: 300, chance: 12 },
    { kind: 'skin', id: 'classic', chance: 6, dupe: 250 },
    { kind: 'skin', id: 'gold', chance: 1.7, dupe: 1500 },
    { kind: 'skin', id: 'cosmic', chance: 0.3, dupe: 5000 },
  ],
  showcase: ['classic', 'gold', 'cosmic'], // the worms turning above the chest
}

// Items paid for by watching videos (Boxity videoRewards). Admins can retune `videos` live.
export const VIDEO_ITEMS = [
  { id: 'medic-pack', name: 'Medic Pack', description: '2 Medkits and 1 Air Tank', videos: 1, kind: 'repeatable', best: false, give: [{ kind: 'medic', id: 'medkit', qty: 2 }, { kind: 'medic', id: 'oxygen', qty: 1 }] },
  { id: 'toxic-worm', name: 'Toxic Worm', description: 'Worm skin, +25% Coins', videos: 5, kind: 'permanent', best: true, give: [{ kind: 'skin', id: 'toxic' }] },
  { id: 'extra-flare', name: 'Extra Flare', description: 'One more flare for the dark', videos: 1, kind: 'repeatable', best: false, give: [{ kind: 'gear', id: 'extraFlare', qty: 1 }] },
]

// Boxity game ribbons. `when` is read by the server against the saved profile.
export const BADGES = [
  { key: 'welcome', name: 'First Dip', description: 'Finish your first run.', icon: '/badges/welcome.png', rarity: 'common', when: { stat: 'runs', min: 1 } },
  { key: 'survivor', name: 'Survivor', description: 'Win 10 times.', icon: '/badges/survivor.png', rarity: 'rare', when: { stat: 'wins', min: 10 } },
  { key: 'lights_out', name: 'Not Afraid', description: 'Win 30 times.', icon: '/badges/lights_out.png', rarity: 'epic', when: { stat: 'wins', min: 30 } },
  { key: 'deeper', name: 'Deeper', description: 'Finish Stage 5.', icon: '/badges/deeper.png', rarity: 'uncommon', when: { stat: 'stage', min: 5 } },
  { key: 'two_of_them', name: 'Two of Them', description: 'Finish Stage 10.', icon: '/badges/two_of_them.png', rarity: 'rare', when: { stat: 'stage', min: 10 } },
  { key: 'way_out', name: 'The Way Out', description: 'Finish all 20 stages.', icon: '/badges/way_out.png', rarity: 'legendary', when: { stat: 'stage', min: 20 } },
  { key: 'stargazer', name: 'Stargazer', description: 'Earn 60 stars.', icon: '/badges/stargazer.png', rarity: 'epic', when: { stat: 'stars', min: 60 } },
  { key: 'collector', name: 'What Was Left', description: 'Find everything that was left down here.', icon: '/badges/collector.png', rarity: 'epic', when: { stat: 'found', min: 20 } },
  { key: 'endless', name: 'No End in Sight', description: 'Cross 10 Endless halls in a row.', icon: '/badges/endless.png', rarity: 'epic', when: { stat: 'endless', min: 10 } },
]

// ===== The game behind the doors =====
// Everything below is for the campaign (shared/game). Coins only, like everything else.

// What a door does to a run. The worm's own numbers are in game/worm.js (LEVELS).
export const DOOR_PAY = {
  normal: { easy: 1, medium: 1.25, hard: 1.5 },
  lightsOut: { easy: 1.3, medium: 1.6, hard: 2 },
}
// Coins a minute an average player should earn: `start` in Stage 1, `growth` more every stage.
export const INCOME = { start: 20, growth: 1.15 }
export const STAGE_PAY = {
  minutes: 1.15, // of income for each hall of a stage that is cleared
  coin: 0.02, // the same, for every floating Coin on the brave ways across
  star: 1.2, // times that, once, for every new way across
  feat: 0.8, // and for every other new star (no catches, fast, in the dark)
  risky: 1.35, // the risky and hidden routes pay more every time
  streak: 0.05, // more for every stage cleared in a row without losing all hearts...
  streakMost: 0.5, // ...up to this
}
// Coins that open the door from this stage to the next. Part payments are kept. Tuned with
// scripts/pace.mjs: an average player should need 18 to 24 hours for the campaign, mostly by doing
// new things (ways across, stars), not by repeating one.
export const GATES = { 4: 400, 5: 700, 6: 1150, 7: 1750, 8: 2550, 9: 3600, 10: 4950, 11: 6400, 12: 7900, 13: 9800, 14: 12100, 15: 14900, 16: 18350, 17: 22300, 18: 27150, 19: 32900 }

// Bought at the keeper's counter or the wall shop. use: 'stack' is counted, 'own' is kept for ever.
export const GEAR = {
  powerPush: { name: 'Power Push x5', desc: 'Five strong shoves.', price: 90, use: 'stack', give: 5, most: 50, rarity: 'common' },
  pebbles: { name: 'Pebbles x20', desc: 'A splash far away draws the worm off.', price: 40, use: 'stack', give: 20, most: 99, rarity: 'common' },
  extraFlare: { name: 'Extra Flare', desc: 'One more flare for the dark.', price: 60, use: 'stack', give: 1, most: 20, rarity: 'uncommon' },
  hook: { name: 'Grappling Hook', desc: 'Pulls you to a ring on the ceiling. Three times a stage.', price: 1400, use: 'own', rarity: 'epic' },
  jetpack: { name: 'Jetpack', desc: 'Short bursts. Refills on solid ground.', price: 3200, use: 'own', rarity: 'legendary' },
  doubleJump: { name: 'Double Jump', desc: 'Once more, in the air.', price: 2200, use: 'own', rarity: 'epic' },
}
export const DOUBLE_COINS = { minutes: 30, least: 450, income: 20 } // costs about 20 minutes of normal income

// Ten levels each; every level costs about 1.5 times the last.
export const UPGRADE_LEVELS = 10
export const UPGRADE_GROWTH = 1.5
export const UPGRADES = {
  swim: { name: 'Stronger Strokes', desc: 'Swim faster.', price: 120, per: 0.035, unit: '% speed' },
  stamina: { name: 'Second Wind', desc: 'Sprint-swim for longer.', price: 80, per: 0.12, unit: '% stamina' },
  air: { name: 'Deep Breath', desc: 'Stay under for longer.', price: 80, per: 0.12, unit: '% air' },
  quiet: { name: 'Soft Hands', desc: 'The worm hears you less.', price: 140, per: 0.035, unit: '% quieter' },
  coins: { name: 'Keen Eye', desc: 'More Coins from every stage.', price: 160, per: 0.04, unit: '% Coins' },
  pump: { name: 'Bigger Pump', desc: 'The Drain Pump earns more while you are away.', price: 110, per: 0.1, unit: '% pump' },
}

// One chest for every visit to a stage. Chances add up to 100 and are shown as they are.
export const CHEST_LOOT = [
  { id: 'coins', name: 'Coins', chance: 30 },
  { id: 'pebbles', name: '5 Pebbles', qty: 5, chance: 25 },
  { id: 'bandage', name: 'Bandage', qty: 1, chance: 18 },
  { id: 'extraFlare', name: 'Extra Flare', qty: 1, chance: 12 },
  { id: 'energy', name: 'Fizzy Drink', qty: 1, chance: 8 },
  { id: 'medkit', name: 'Medkit', qty: 1, chance: 4 },
  { id: 'hookToday', name: 'Grappling Hook for this stage', chance: 2 },
  { id: 'jetToday', name: 'Jetpack for this stage', chance: 1 },
]
