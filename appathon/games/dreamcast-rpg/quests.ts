/** Mad-Libs procedural questline engine (pure — no DOM, no network).
 *
 * 30 × 30 × 30 × 30 × 30 × 30 = 729,000,000 locked-in goofy/epic storylines per World!
 * Every World rolls one absurd overarching Saga plus 8 dungeon chapter quests that
 * tie directly to the 8 Vaults in that World.
 */

export const MADLIB_VILLAINS: readonly string[] = [
  'Lord Picklebeard', 'Baroness Soggytoast', 'The Tax-Evading Lich', 'Count Waffles',
  'Grandmaster Forklift', 'Duchess Kaboom', 'Sir Buffington III', 'Captain Microwave',
  'The Unsubscribed Wizard', 'Archduke Turnip', 'Emperor WiFi-Drop', 'Lady Spork',
  'Professor Pantsless', 'Dr. Noodle', 'Queen Overclock', 'King Flat-Battery',
  'The HOA Necromancer', 'Mayor Slimeball', 'Admiral Rubberduck', 'Darth Bagel',
  'General Sleepdeprived', 'Madame Glitch', 'The Coupon Goblin', 'Sultan Taco',
  'Warden Beefcake', 'Prince Unreadable', 'Sheriff Soup', 'Oracle Spamcall',
  'Phantom Landlord', 'The Infinite Intern',
]

export const MADLIB_CRIMES: readonly string[] = [
  'stole everyone’s left boot', 'replaced the village well with lukewarm soup',
  'copyright-struck the town rooster', 'locked the sun in a Tupperware container',
  'turned all swords into pool noodles', 'set the dungeon thermostat to 99 degrees',
  'forgot to save before restarting the realm', 'hid the Wi-Fi password behind 8 bosses',
  'challenged the elder to a dance-off and cheated', 'ate the last slice of sacred pizza',
  'taxed every pixel in the kingdom', 'rewrote the map upside down',
  'released 400 caffeinated slimes into the plaza', 'unplugged the ancient healing shrine',
  'declared Mondays legally mandatory', 'swapped every treasure chest with a mimic',
  'painted fake doors on all the cottages', 'hoarded every health potion for resale',
  'muted the village bard in mid-solo', 'put pineapple on the crystal relic',
  'borrowed the legendary spoon and never returned it', 'installed pop-up ads in the sky',
  'froze the fishing pond into Jell-O', 'lost the keys to the Rift Citadel in a couch',
  'turned the blacksmith’s anvil into cheddar', 'started a pyramid scheme in the catacombs',
  'summoned a storm of angry shopping carts', 'gave all the goblins tiny sports cars',
  'replaced magic runes with captcha tests', 'convinced the moon to call in sick',
]

export const MADLIB_RELICS: readonly string[] = [
  'Golden Spatula of Reckoning', 'Cursed USB Drive', 'Sacred Left-Handed Spoon',
  'Orb of Mild Inconvenience', 'Crown of Endless Snacks', 'Tome of Actually Working Code',
  'Chalice of Iced Coffee', 'Amulet of Good Posture', 'Floppy Disk of Destiny',
  'Scepter of Fast Wi-Fi', 'Ring of Finding Your Keys', 'Horn of Unsolicited Advice',
  'Boots of Skipping Leg Day', 'Lantern of Spoilers', 'Crystal Pizza Cutter',
  'Scroll of Free Shipping', 'Relic of Zero Bugs', 'Helm of Dramatic Lighting',
  'Map of Probably-Here', 'Staff of Uncomfortably Loud Beeps', 'Pendant of Extra Fries',
  'Dagger of Mild Sarcasm', 'Battery of Eternal 1%', 'Goblet of Liquid Confidence',
  'Key to the Backrooms Pantry', 'Compass of Cool Stuff', 'Shield of Ignoring Emails',
  'Dice of Questionable Ethics', 'Whistle of Instant Vibes', 'Shard of the Old Internet',
]

export const MADLIB_GIVERS: readonly string[] = [
  'Retired Goblin Dentist', 'Suspiciously Buff Baker', 'Time-Traveling Intern',
  'Overcaffeinated Wizard', 'Part-Time Prophet', 'Talking Turnip',
  'Slightly Haunted Blacksmith', 'Unlicensed Potion Guy', 'Grumpy Slime Wrangler',
  'Retired Speedrunner', 'Sleepy Cartographer', 'Extremely Literal Guard',
  'Mystic Janitor', 'Ex-Boss in Disguise', 'Sentient Microwave',
  'Dramatic Bard', 'Tax-Audit Paladin', 'Local Conspiracy Farmer',
  'Pocket-Sized Dragon', 'Tired Dungeon Architect', 'Self-Proclaimed Hero',
  'Runaway Mimic', 'Astral Delivery Driver', 'Village Goose',
  'Forgotten Tutorial NPC', 'Sassy Crystal', 'Elderly Ninja',
  'Interdimensional Barista', 'Suspicious Merchant', 'Chief Vibes Officer',
]

export const MADLIB_TWISTS: readonly string[] = [
  'while wearing roller skates', 'because Mercury is in Gatorade',
  'on a dare from a slime', 'after failing a parallel parking test',
  'just to prove a point on a forum', 'with zero documentation',
  'during a surprise karaoke night', 'in the middle of a boss rush',
  'because the prophesied manual was in Comic Sans', 'while speedrunning breakfast',
  'after reading half a Wikipedia page', 'with their eyes closed',
  'to impress a passing seagull', 'before their coffee kicked in',
  'on hard mode by accident', 'with three hearts left',
  'while juggling flaming pots', 'because someone pressed the red button',
  'inside a legally distinct dungeon', 'after losing a coin flip',
  'using only a rusty soup spoon', 'while everyone watched awkwardly',
  'to unlock a secret achievement', 'in exchange for store credit',
  'because the previous hero rage-quit', 'with dramatic anime wind',
  'despite four warning signs', 'at 3 AM on a Tuesday',
  'powered entirely by spite', 'without reading the fine print',
]

export const MADLIB_REWARDS: readonly string[] = [
  'a slightly damp high-five and real Legendary loot',
  'exposure (just kidding — shiny gear and gold)',
  'my grandmother’s nuclear toaster',
  'bragging rights and a fat stack of XP',
  'free refills at the village well forever',
  'a questionable certificate and epic treasure',
  'my finest stash of bombs and rare drops',
  'a coupon for one (1) heroic rescue',
  'ancient glory plus ridiculous stat rolls',
  'a mysterious box that definitely isn’t a mimic',
  'enough gold to buy three castles (no castles in stock)',
  'my secret recipe for instant level-ups',
  'a shiny vault shard and zero regrets',
  'legendary street cred across the multiverse',
  'my lucky boots (washed twice)',
  'a pile of glowing loot beams',
  'permanent VIP access to the campfire',
  'a hand-drawn medal and serious power',
  'the respect of every pot in town',
  'a big chest of Borderlands-grade nonsense',
  'the right to roast the villain in chat',
  'triple bragging rights on your web10 save',
  'a rare artifact forged in pure chaos',
  'two thumbs up and a mythic shot at greatness',
  'an un-shadow-banned trophy',
  'all the XP I hid under the floorboards',
  'my last spare key and a hero’s paycheck',
  'a crispy pixel crown (spiritual only)',
  'cosmic clout and a sack of coins',
  'the thrill of opening World N+1',
]

/** Total theoretical story permutations: 30^6 = 729,000,000! */
export const MADLIB_PERMUTATION_COUNT =
  MADLIB_VILLAINS.length *
  MADLIB_CRIMES.length *
  MADLIB_RELICS.length *
  MADLIB_GIVERS.length *
  MADLIB_TWISTS.length *
  MADLIB_REWARDS.length

export type QuestKind = 'clear_dungeons' | 'slay_foes' | 'smash_pots' | 'open_chests' | 'dungeon_boss'

export interface QuestItem {
  id: string
  title: string
  story: string
  giver: string
  kind: QuestKind
  target: number
  dungeonIndex?: number
  rewardXp: number
  rewardGold: number
  rewardRarity: 'rare' | 'epic' | 'legendary' | 'mythic'
}

export interface WorldQuestline {
  worldTier: number
  title: string
  saga: string
  villain: string
  relic: string
  giver: string
  rewardLine: string
  combinationId: string
  quests: QuestItem[]
}

function hashSeed(seed: number, salt: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x1b873593, 0xc2b2ae35)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

function pick<T>(arr: readonly T[], seed: number, salt: number): [T, number] {
  const idx = hashSeed(seed, salt) % arr.length
  return [arr[idx]!, idx]
}

export function generateWorldQuestline(seed: number, worldTier: number, dungeonNames: readonly string[]): WorldQuestline {
  const s = (seed ^ Math.imul(worldTier, 2654435761)) >>> 0
  const [villain, iv] = pick(MADLIB_VILLAINS, s, 11)
  const [crime, ic] = pick(MADLIB_CRIMES, s, 23)
  const [relic, ir] = pick(MADLIB_RELICS, s, 37)
  const [giver, ig] = pick(MADLIB_GIVERS, s, 53)
  const [twist, it] = pick(MADLIB_TWISTS, s, 71)
  const [rewardLine, iw] = pick(MADLIB_REWARDS, s, 97)

  const shortRelic = relic.replace(/\s+(of|to|for|in|with)\s+.+$/i, '').trim()
  const title = `World ${worldTier}: The ${shortRelic} Incident`
  const saga = `A ${giver} begs for help: ${villain} ${crime} and fled with the ${relic} — all ${twist}! Conquer all 8 Vaults to unlock the Rift Gate for ${rewardLine}.`
  const combinationId = `${iv}-${ic}-${ir}-${ig}-${it}-${iw}`

  const quests: QuestItem[] = [
    {
      id: `w${worldTier}-pots`,
      title: 'Pottery Menace',
      story: `${giver} swears ${villain} hid clues inside breakable pots and bushes ${twist}.`,
      giver,
      kind: 'smash_pots',
      target: 6 + worldTier * 2,
      rewardXp: 45 + worldTier * 15,
      rewardGold: 35 + worldTier * 15,
      rewardRarity: 'rare',
    },
    {
      id: `w${worldTier}-slay`,
      title: 'Clear the Road',
      story: `Thin out ${villain}'s goons before they ruin another village well.`,
      giver,
      kind: 'slay_foes',
      target: 8 + worldTier * 3,
      rewardXp: 70 + worldTier * 22,
      rewardGold: 55 + worldTier * 20,
      rewardRarity: 'epic',
    },
    {
      id: `w${worldTier}-chests`,
      title: 'Loot Gremlin',
      story: `Crack open chests for gear worthy of reclaiming the ${relic}.`,
      giver,
      kind: 'open_chests',
      target: 3 + Math.min(4, worldTier),
      rewardXp: 60 + worldTier * 20,
      rewardGold: 50 + worldTier * 20,
      rewardRarity: 'rare',
    },
    {
      id: `w${worldTier}-first-vault`,
      title: `Raid ${dungeonNames[0] ?? 'Vault I'}`,
      story: `Breach the first Vault, grab its Small Key, and topple its boss to prove you're not a tutorial NPC.`,
      giver,
      kind: 'dungeon_boss',
      target: 1,
      dungeonIndex: 0,
      rewardXp: 110 + worldTier * 30,
      rewardGold: 90 + worldTier * 25,
      rewardRarity: 'legendary',
    },
    {
      id: `w${worldTier}-all-vaults`,
      title: `Shatter All 8 Vaults`,
      story: `Conquer all 8 dungeons in World ${worldTier} to smash ${villain}'s lock on the Rift Gate.`,
      giver,
      kind: 'clear_dungeons',
      target: 8,
      rewardXp: 320 + worldTier * 90,
      rewardGold: 260 + worldTier * 80,
      rewardRarity: 'mythic',
    },
  ]

  return { worldTier, title, saga, villain, relic, giver, rewardLine, combinationId, quests }
}
