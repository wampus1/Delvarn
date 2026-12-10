/** People who stayed in Burgenweist, and what they want. */

export interface QuestDef {
  id: string;
  giver: string;
  /** what they say when they ask */
  ask: string;
  /** remembered line, shown among your remembered words */
  remember: string;
  need: { id: string; qty: number };
  reward: { marks?: number; items?: [string, number][] };
  thanks: string;
  after?: string; // quest that must be done first
}

export interface NpcDef {
  id: string;
  name: string;
  /** greetings, by how often you've spoken */
  lines: string[];
  /** lines once you have been below many times */
  late: string[];
  shop?: { sells: string[]; buys: string[] };
}

export const NPCS: Record<string, NpcDef> = {
  hedda: {
    id: 'hedda',
    name: 'Hedda',
    lines: [
      'Torches. Bandages. Oil. Whatever else you need, you won\'t find it here.',
      'My husband bought a lantern from me once. Paid in full. Went down the next morning.',
      'Keep your torch away from my barrels, please.',
      'They say the fires burn differently down there. Slower. As if they were listening.',
    ],
    late: [
      'You keep coming back. That\'s more than most.',
      'Your eyes have gone a little dark at the edges. It happens.',
    ],
    shop: { sells: ['torch', 'bandage', 'ration', 'oil', 'flare', 'salts', 'bolts', 'lantern'], buys: ['consumable', 'light', 'trophy', 'ammo', 'quest'] },
  },
  brann: {
    id: 'brann',
    name: 'Brann',
    lines: [
      'An edge for what has legs. Weight for what has shells. Reach for what you\'d rather not touch.',
      'The yard is there to learn on. The straw men don\'t mind.',
      'I forged the railing round the pit. Then I forged it again. Something keeps bending it outward.',
      'Heavy iron makes you slow. Slow is fine. Slow is how old men get old.',
    ],
    late: [
      'Steel comes back from down there colder than it went.',
    ],
    shop: { sells: ['dagger', 'sickle', 'shortsword', 'hatchet', 'cudgel', 'spear', 'mace', 'crossbow', 'jerkin', 'chain'], buys: ['weapon', 'armor', 'trophy'] },
  },
  ilse: {
    id: 'ilse',
    name: 'Ilse',
    lines: [
      'Every scroll down there was written by someone who meant for it to be read. Not by you, perhaps.',
      'Read them in the dark if you must. The words don\'t care.',
      'The circles were not built to bring people back. That they do is a kindness we have not earned.',
      'I catalogue what returns. The list is short.',
    ],
    late: [
      'You have been deeper than my brother. He wrote very small, near the end.',
    ],
    shop: { sells: ['scroll_mend', 'scroll_sight', 'scroll_kindle', 'scroll_ash'], buys: ['scroll', 'artifact', 'trophy'] },
  },
  wanderer: {
    id: 'wanderer',
    name: '—',
    lines: [
      '…',
      'It breathes out in the evening. Have you noticed?',
      'There is a gap in the railing. There has always been a gap.',
      'Light is a thing you carry. Dark is a thing that carries you.',
    ],
    late: [
      'You smell of the deep. Good.',
      'Further down, they stop pretending to be animals.',
    ],
  },
  pim: {
    id: 'pim',
    name: 'Pim',
    lines: [
      'Mum says not to look at the hole. I don\'t look. I listen.',
      'The statues downstairs play a game. You can only win it by looking.',
      'Spiders hate the fire. Worms don\'t care. The tall ones love it.',
      'If you cut a worm it doesn\'t die. It just gets more.',
      'Some floors downstairs are tired. You can hear them complain.',
      'The dark things only move when nobody is shining at them.',
    ],
    late: [
      'Did you see my dad down there? He has a lantern.',
    ],
  },
};

export const QUESTS: QuestDef[] = [
  {
    id: 'legs', giver: 'brann',
    ask: 'I need crawler legs. Four. The joints are better than anything I can make. Cut them clean.',
    remember: '“Four crawler legs. Cut them clean.” — Brann',
    need: { id: 'crawler_leg', qty: 4 }, reward: { marks: 40, items: [['mace', 1]] },
    thanks: 'Good joints. Here. You\'ll need something heavier.',
  },
  {
    id: 'moss', giver: 'hedda',
    ask: 'There\'s a moss that glows, down there in the wet places. Three handfuls and the old lantern\'s yours.',
    remember: '“Three handfuls of the glowing moss.” — Hedda',
    need: { id: 'pale_moss', qty: 3 }, reward: { items: [['lantern', 1], ['oil', 2]] },
    thanks: 'It still glows a little. Here, it was his. Mind the crack.',
  },
  {
    id: 'signet', giver: 'ilse',
    ask: 'My brother wore a signet. A heron, cut in black stone. He would have kept it somewhere safe. A chest, I think.',
    remember: '“A heron, cut in black stone.” — Ilse',
    need: { id: 'signet', qty: 1 }, reward: { marks: 60, items: [['wick_stone', 1]] },
    thanks: '…Thank you. Take this. He found it. It made his candles last.',
  },
  {
    id: 'arms', giver: 'ilse', after: 'signet',
    ask: 'The tall ones. The hollow ones. I would like to study their arms. Two, if you can bear it.',
    remember: '“Two arms of the hollow ones.” — Ilse',
    need: { id: 'hollow_arm', qty: 2 }, reward: { marks: 50, items: [['scroll_return', 1], ['chain', 1]] },
    thanks: 'Lighter than they should be. As I thought. Here.',
  },
  {
    id: 'bell', giver: 'wanderer',
    ask: 'Below the second dark there is a bell that rang underwater. Bring it to me.',
    remember: '“A bell that rang underwater.” — the one at the edge',
    need: { id: 'drowned_bell', qty: 1 }, reward: { items: [['eye_ossen', 1], ['scroll_return', 2]] },
    thanks: 'Ah. Listen. …No, you can\'t hear it yet.',
  },
  {
    id: 'dust', giver: 'pim',
    ask: 'There are dark things that hate the light. If you catch some of them in your hand, can I have it? Two handfuls. I\'ll give you my thread.',
    remember: '“Two handfuls of the dark that hates the light.” — Pim',
    need: { id: 'gloam_dust', qty: 2 }, reward: { items: [['pale_thread', 1], ['flare', 2]] },
    thanks: 'It\'s so cold! Here. Tie it round your wrist and you\'ll be quick.',
  },
];
