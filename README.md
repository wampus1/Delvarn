# Delvarn

A top-down, physics-based exploration and survival game. Everything is weighty, slow and dangerous. Light is scarce, darkness hides everything, and the game shows you what it means instead of telling you.

You live in **Burgenweist**, a half-abandoned town built around **The Abyss**. Gear up, talk to the few who stayed, then step through the gap in the railing and fall. Below are procedurally generated caves and ruins full of things that crawl, squirm and reach. The only way home is to wake a **runic circle** and survive while it charges. Everything that lives down there hears it.

## Running

```bash
npm install
```

```bash
npm run dev
```

Open the printed local URL and click the title. `npm run build` type-checks and produces a static build in `dist/`.

On the title screen, **Delete** wipes your saved profile.

## Controls

| Input | Action |
|---|---|
| WASD | move (heavy; you accelerate and turn slowly) |
| Mouse | face / aim |
| Left mouse | attack (wind-up, swing, recover); hold to gather a heavier blow |
| Right mouse | raise your guard: block with your weapon (half the blow gets through) or a shield (none does); raise it just before a hit lands to parry and stun the attacker |
| R | throw your held light |
| Shift | sprint (loud, tiring) |
| Ctrl / C | creep (silent, slow) |
| Space | dodge while moving (brief invulnerability); shove when standing still |
| E | interact (a faint diamond marks what you can touch) |
| F | throw an oil flask |
| G | strike and drop a flare (a bright red light that burns out) |
| Q | use a bandage |
| Tab / I | inventory (the world does not pause): drag items onto the figure to wear them, between pockets to reorder, out of the satchel to drop them; double-click to use |
| N | notebook: write your own notes, kept with your save |
| Esc | pause: volume (all, music), soft shadows, controls |

## Design pillars

- **Show, don't tell.** There's no health bar: pain shows as a red pulse at the screen edges and a heartbeat, exhaustion as breathing and a narrowing view, and a dying torch as a shrinking, guttering light. Scrolls are unidentified gibberish until you read them. There is no quest log: you keep your own notebook.
- **Light is the resource.** All lighting is raycast: every light builds a visibility polygon against the wall geometry and against movable occluders like crates, so shadows shift as you push things. What you can't see from where you stand is black. Creatures are silhouettes, and in the dark you may see only their eyes.
- **Weight.** The player, monsters and props are physics bodies. Swings commit your body forward, blunt weapons stop on impact, and crates slide and keep sliding.
- **Emergence.** Fire spreads by heat between flammable things (crates, barrels, webs, shelves, fungus, straw dummies, oil). Oil barrels explode. Water puts things out. Anything that slides into a chasm falls, monsters included.

## What's in this first slice

**Town (Burgenweist)**
- Streets and worn lanes around a central plaza with The Abyss (fenced, with one gap). Buildings come in different shapes and sizes: a long archive with a pillared porch, a smithy with an open forge yard, an L-shaped shop with a striped market stall, a shut tavern, a roofless chapel, a graveyard, and houses that burned, collapsed or were boarded up. Hanging signs mark each trade; dead trees, a well, a broken cart and sparse lamp posts (some dead) fill the rest.
- NPCs: **Hedda** (general goods), **Brann** (smith), **Ilse** (archivist and scrolls), the one who sits at the edge, and Pim.
- Your **home**: a stash chest (persistent storage) and a bed (rest and save).
- A **training yard** with straw dummies whose arms can be cut off, plus crates, barrels and a brazier to experiment with.
- Quests: crawler legs for Brann, pale moss for Hedda, Ilse's signet and hollow arms, the drowned bell for the one at the edge, and gloam dust for Pim.

**The Abyss**
- Levels are generated per descent: cellular-automata caves mixed with built rooms, joined by MST corridors and winding tunnels.
- 22 room kinds: landing, runic, crypt, storage, pillared hall, flooded, fungal grotto, web nest, chasm with bridge, shrine, library, collapsed, forge, worm burrow, barracks, statue gallery, cavern, stream, trapped vault, gloam den, ossuary and bloom.
- Cave walls are chamfered on diagonals, for both collision and light.
- Chasms take you deeper. Deeper levels are darker, with larger and more numerous creatures and better loot.
- Monsters, all procedurally animated:
  - **Crawler**: eight IK legs with gait stepping. Slashing weapons sever legs, and severed legs twitch and can be collected; fewer legs means slower. Crawlers are afraid of fire: they circle at the edge of your torchlight until courage or your fuel runs out.
  - **Worm**: a segmented chain that squirms. It's blind and hunts by sound. Cut it in the middle and the tail becomes a new worm.
  - **Hollow**: a lurching husk drawn to moving light, including torches you throw to distract it. Its arms can be severed, which leaves it nearly harmless. Hollows push open doors when they hunt.
  - **Gloam** (deeper levels): it moves only in darkness. In light it freezes and smoulders away. It feeds on your light, and fire hurts it most.
  - **Dropper**: a rain of dust from the ceiling, then a growing shadow. Creep to pass beneath unnoticed.
- Hazards and set pieces:
  - **Doors**: they block light and sight, open with E, and can be smashed or burned.
  - **Pressure plates**: anything heavy enough triggers spikes, crates and monsters included.
  - **Weak floors**: they creak and shed dust under load, then collapse into a chasm.
  - **Bloat pods**: they burst into a poisonous miasma that lingers. Fire turns the pod or the cloud into an explosion.
- Statues that turn to face you, but only when you aren't looking.
- Loot categories: weapons (slash, blunt, pierce, crossbow), armor, lights with fuel, ammo, currency, artifacts with passive effects, unidentified scrolls, consumables, quest items and trophies. Examples include a sickle (fast, severs well), a warhammer (slow, crushing), pale thread (lighter dodges), a moth wing (wider light), flares, and a scroll that turns to ash.
- Runic circle: press E to wake it. It charges only while you stay near, calls every creature toward it, and returns you to town when it completes with you inside it.
- Death: you wake at home. Everything you carried stays below, and half your marks go with it.

**Audio** is fully procedural (Web Audio): drones that deepen with depth, wind, drips, distant stone, bells over the town, positional fire crackle, skittering, moans, rune tones, heartbeat and breathing.

## Code map

```
src/
  main.ts               boot, title, main loop
  core/                 math & RNG, input, physics (circles + AABBs), procedural audio
  world/                tile map + merged wall segments, A* pathing, town & dungeon generators
  render/               raycast visibility polygons, map pre-render, particles
  entities/             player, monsters (crawler / worm / hollow / gloam), props, hazards (doors, traps, floors, pods, droppers), NPCs
  game/                 Game (scene, update, lighting pipeline, fire, transitions), items, profile/save, dialogue & quests
  ui/                   DOM panels: inventory, dialogue, shop, stash
```

## Roadmap ideas

- More creature families (swarms drawn to light, mimics)
- Barring doors, more trap types (swinging blades, dart walls)
- Throwable/pushable interactions: rolling boulders into creatures, collapsing bridges
- Wall-height shading
- Gamepad support, settings, accessibility options
