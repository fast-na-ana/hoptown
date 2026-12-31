# Hoptown

A fast-movement multiplayer arena shooter that runs in the browser, built with Three.js. Play it at **https://fast-na-ana.github.io/hoptown/**

![Three.js](https://img.shields.io/badge/Three.js-000000?style=flat-square&logo=threedotjs&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=flat-square&logo=javascript&logoColor=black)
![WebRTC](https://img.shields.io/badge/WebRTC-P2P-333333?style=flat-square&logo=webrtc&logoColor=white)
![No server](https://img.shields.io/badge/backend-none-2ea043?style=flat-square)

- **Movement:** bunny hopping, air strafing, double jump, slides, **wall-running and wall jumps** (a wall jump refreshes your double jump), jump pads, and a short grace period to jump after running off a ledge
- **Weapons:** 12 guns and three melee weapons:
  - Rifles: VX-9 (auto, spray pattern), Triad BR (3-round burst), Brute AR (slow, hard-hitting).
  - Hornet SMG, Mauler LMG (75 rounds), Breacher-8 pump shotgun, Hailstorm auto shotgun.
  - LR-7 Longbolt sniper (bolt action, scoped), Warden DMR (semi-auto marksman).
  - Sidearms: K-12, Hammer .50, Stinger machine pistol.
  - Melee (all one hit): the Arc Knife, the fast but short Kali Sticks and the slower, heavier Moonedge Katana.
  - Includes bullet holes, wallbangs through thin walls, headshots, and animated reloads, bolt cycling and slashes.
- **Attachments:** every gun has its own themed set, 169 parts in all: the SMG gets a beehive drum, the shotgun a crowbar, the DMR a brick wall for a stock. The jobs are familiar (silencer, long barrel, laser, light stock, scope and so on) and each gun also has one signature part that changes how it plays, like slugs for the shotgun or four-round bursts for the Triad. There are seven slots, you can fit five parts, and they unlock with kills on that gun.
- **Looks other players see:** your character skin, weapon finish, attachments and melee weapon. A laser is visible to everyone too.
- **Progression:** you level up from XP for kills, objectives and wins. Levels unlock guns, melee weapons, character skins and weapon finishes, and 21 achievements unlock special skins. Level 5 takes about 40 minutes, level 25 about 20 hours. Bots give less XP than people: 40% on Easy up to 100% on Legendary. There is an end-of-match XP breakdown and award shout-outs (MVP, best streak and so on).
- **Menus:** a Locker (try skins and finishes on your character or any of your weapons, even locked ones), an Armory (every weapon with live stats, attachments and a 3D preview) and a Profile (career stats and achievements). Play as a guest, or sign in with Google to get a username of your own and keep your progress on every device (see [Accounts](#accounts)).
- **Look:** blocky pixel art, all of it drawn in code. Every wall, tree, car, gun and character uses the same pixel grid, and sunlight and shadows follow that grid too (see [How it is drawn](#how-it-is-drawn)).
- **Sound:** everything is synthesised in the browser, there are no audio files: a different voice for each gun and each silencer, attachments you can hear, footsteps that change with the surface, reload stages, bullets cracking past, a background for each map, and quiet beats when a round ends.
- **Settings:** four tabs (General, Graphics, Audio, Controls) on the home page and in the pause menu. Every change applies straight away, and every key can be rebound.
- **Killcam:** after you die, a replay from your killer's view with slow motion at the moment of the kill. A grenade kill is replayed from behind the grenade, all the way to the blast. A final killcam plays at the end of the match.
- **Utility:** two frag grenades per life (with knockback; you only get more by respawning) and a blink disc you throw and then teleport to. Plant & Defuse adds smoke and flash grenades
- **Maps** (original layouts, built from classic arena-design principles):
  - **Maple Court:** two houses facing each other across a cul-de-sac, with staggered trucks, side yards and backyards for flanking, and trampolines up to the roofs.
  - **Sunstone:** a desert market town with three lanes (a long road, a mid street with an arch choke, and a covered bazaar) crossing at a central plaza, plus rooftops and walled team bases.
  - **Saltworks:** a 5v5 plant & defuse map in a coastal salt works, with two sites (a boiling-house yard and a sunken boat slip) linked by a terraced mid courtyard.
  - **Drill Hall:** a compact, mirrored indoor warehouse for 1v1 and 2v2. Plywood and drywall can be shot through; concrete and steel stop bullets.
  - **Frostline:** a snowed-in shoot house for long-range duels, the same size as Drill Hall. Two open platforms face each other over 39 m: crouch behind the rail to hide, stand to shoot. Training rooms on one side and containers on the other are the ways to sneak across. Bots with scoped rifles use the platforms too.
  - **Hollow Pines** (Infection only): a large (100 × 80 m) research station in the woods at dusk. A fenced station core (generator room, greenhouse, lab wing, garage, workshop with a radio room upstairs, lobby, courtyard) sits inside an outer ring with a watchtower, a chapel and graveyard, a fuel depot, the main gate and a helipad. Boarded windows can be broken (a melee weapon works too) and the depot's red barrels explode.
- **Modes:**
  - **Free For All:** first to 20 kills.
  - **Team Deathmatch:** first team to 40 kills.
  - **Snipers FFA** and **Snipers TDM:** the same two modes with a scoped rifle (the bolt-action Longbolt or the semi-automatic Warden DMR) and a melee weapon only: no other guns, no grenades. First to 15 kills, or 30 for a team, on any map except Hollow Pines.
  - **Capture the Flag:** 3 captures wins. Dropped flags return after 15 seconds, and you can't blink while carrying the flag.
  - **Plant & Defuse:** attackers carry a charge to one of two sites and defenders stop or defuse it. One life per round, money and a buy menu between rounds, and sides swap at half time. Everybody plays with the same standard guns and knife, whatever they have unlocked. The Hornet comes with a silencer, and anyone can screw one on or off the Hornet, Stinger MP and K-12. Every player model is all red (Ember) or all blue (Tide), whichever skin they wear.
    - **Grenades from the buy menu:** two frags, one smoke and two flashes at most. Nobody sees through smoke: not players, not bots, not the minimap, not the aim assist on phones. Standing in it you only make out somebody right in front of you. A flash blinds the thrower and any enemy who looks at it, never teammates. The blink disc works once per round.
    - **Guns on the floor:** the dead leave their gun behind, lying flat on the ground. With no primary you pick one up by walking over it, otherwise F swaps.
    - **Bodies:** whoever dies stays lying there until the next round, in their own skin. Bodies stop bullets and explosions throw them, but you can walk through them.
    - **Requests:** ask your team for a gun in the buy menu (the Request button on it, or right-click). Any teammate with enough money can press "Buy for ..." next to the name and pays for it. Bots ask and answer too.
    - **Big moments:** a "1 v 3" call when somebody is the last one standing, a card for the player of the round, a replay of the kill that ended it, and a ticking last ten seconds.
  - **Gun Game:** each kill moves you up a 13-gun ladder. The last rung is your melee weapon, and a kill with it wins. Getting killed up close or killing yourself knocks you down a rung.
  - **Infection** (Call of Duty style, played on Hollow Pines): a 5-round match. Each round, 30% of the lobby (rounded, at least one) starts infected and spawns in the corners; everyone else is a survivor. Infected players are fast, fight with claws (two hits turn a survivor) and respawn every time they die, and each survivor they kill joins them. They get a little tougher every round, while survivors heal more slowly.
    - **Rounds 1–2, Survival (2 min):** survivors win if anyone is still human at the buzzer.
    - **Rounds 3–4, Generator (3 min):** carry 3 parts from the outer ring to the generator room (a carrier who gets turned drops the part), then hold the room while it powers up. Progress pauses while any infected player is inside.
    - **Round 5, Extraction (3 min, worth 2 points):** the landing zone is announced with 60 seconds left and the helicopter lands at 0:30. Only survivors inside the zone at 0:00 get out.
    - The infected win a round by turning everyone, or when the objective fails. Points go to the side you **started** the round on: a survivor who gets turned scores nothing that round, and earns half XP for kills and infections. Sides are reshuffled every round, and the most points after round 5 wins. An objective card on the left and on-screen markers show what to do.
- **Between rounds:** the scoreboard shows awards and XP, a button to leave the game, and a **map vote**: real players pick the next map, bots don't. The host can turn voting off.
- **HUD:** a big round clock at the top of the screen (it turns red in the last 30 seconds), respawns, score, kill streaks, kill feed and scoreboard, plus a **minimap**:
  - Teammates are always shown.
  - Enemies appear only while you can see them.
  - Teammates' death spots are marked.
  - Press **M** for the full-screen map.
- **Text chat** (online rooms): press **Y**, or the speech bubble on a phone. In team modes, **Tab** or the button next to the text switches between everybody and your team
- **Bots:** 0–9 bots at Easy, Medium, Hard or Legendary. They pathfind, strafe, jump, throw grenades and knife you up close (see [Bot AI](#bot-ai))
- **Phones and tablets:** on-screen controls in landscape, in the same rooms as PC players (see [On a phone](#on-a-phone))
- **Multiplayer:** peer-to-peer, with no game server. Create a room and share the link (see [How multiplayer works](#how-multiplayer-works))

## How multiplayer works

There is no game server. The whole game is a static site, and players connect directly to each other.

```mermaid
flowchart LR
    A[Player A] <-- WebRTC data channel --> B[Player B]
    A <-. relay fallback: MQTT over WSS .-> R[(Public MQTT brokers)] <-. relay .-> C[Player C]
    A -. signalling .-> S[Nostr · MQTT · BitTorrent trackers]
    B -. signalling .-> S
```

- **Redundant signalling.** Peers find each other through several independent public signalling networks at once (Nostr relays, MQTT brokers, BitTorrent trackers) using [Trystero](https://github.com/dmotz/trystero). Whichever introduces two players first wins, and links fail over between networks.
- **Relay fallback.** On restrictive networks the direct WebRTC connection can fail (UDP blocked, client isolation, no NAT hairpinning). Every player also joins a room topic on public MQTT brokers over secure WebSockets, and any peer without a working direct link has its traffic relayed through them. Latency is slightly higher, but the match still connects.
- **One identity per peer.** Each player has an app-level id, learnt in a small handshake on every link, so the game sees one peer however many links it has to them.
- **Everybody is the referee.** Nobody sends "I hit you for 90" or "I have 500 health", only which buttons they press and where they aim. Every computer works out the rest by itself. See [Match checks](#match-checks).
- **The host keeps the clock.** One player's browser is the host. It starts rounds, moves the bots, and announces money, flags, the charge and the end of a match; the others check those announcements against what they saw themselves.
- **Host election without synchronised clocks.** The player who has been hosting longest wins (ties go to the lower id). Hosts broadcast their hosting *age* rather than a timestamp, so clocks on different machines never need to agree. A newcomer never takes over an existing room, and two rooms that formed separately merge automatically once their players can see each other.
- **Phones make poor hosts.** Switching apps freezes a phone's browser, so a hosting phone hands the match over the moment it goes to the background, passes it to a PC between rounds if one is there, and never grabs it back. PCs are also preferred when a new host is picked.
- **Host migration.** If the host leaves or goes silent, the lowest remaining id takes over, rebuilds the bots and re-syncs everyone. The match keeps going.

## Match checks

There is no server to ask who is telling the truth, so every player's computer checks everybody else (`src/ref.js`, `src/online.js`).

- **Buttons, not results.** Players send their buttons and aim, 120 steps a second, bundled and signed. Every computer runs the same movement, shots, spread, damage, health, ammo and reload times for every player. Changing your damage, health, speed, perks or position in the browser only changes your own picture.
- **No votes, so a gang can't outvote you.** A signed message is either there or it isn't, and nobody can write one for somebody else. This works however many cheaters there are: with one honest player among them, that player's game still follows the rules.
- **Everybody gets the same news.** Players pass on each other's messages and sign that they arrived in time. This is the signed-message solution to the Byzantine Generals problem: a message counts for everybody or for nobody. Telling two players different things is proof of lying, and all the others see it.
- **Late is late.** A message has about 0.75 s to arrive (1.25 s if somebody plays through a relay). Holding messages back, or pulling the plug to dodge a bullet, costs that life and counts as a kill. A short hang of your own connection or computer is recognised and forgiven.
- **The host's word is checked too.** Money, flags, charge, teams, rounds and the final whistle have to match what the others saw. A false announcement earns nobody anything, and a host who keeps making them is replaced.
- **What it can't stop:** a program that aims for somebody but presses only allowed buttons, small delays within the limit above, a liar who now and then sends you back to spawn when nobody else is there to back you up (that life then counts for nobody), and a host who is a nuisance (kicking people, restarting, changing the map). Right after a cheating host is replaced, an honest player can lose a life, or the score sheets can differ by a kill or two.

`node test/gang.mjs <mode> <map> <roles>` plays a match against cheaters and compares what the honest players see, for example `node test/gang.mjs tdm maple speed,fly,heal`. `node test/match.mjs <mode> <map> [players] [bots]` does the same with honest players on good and bad connections (`BAD=1`, `BAD=2`, `RELAY=1`).

## Accounts

Signing in is optional. Guests never download the Firebase code. The only thing their browser asks the database for is the username of an account player in their match.

- **Still no server:** login is Firebase Authentication and the database is Cloud Firestore, both on the free plan. [`firestore.rules`](firestore.rules) decide who can read and write what. [`ACCOUNTS.md`](ACCOUNTS.md) explains the one-time setup.
- **Usernames are unique.** Upper and lower case don't matter, and names that look the same (`O` and `0`, `I`, `l` and `1`, `rn` and `m`, `vv` and `w`) count as one name.
- **Player key:** every device makes its own key pair, and the private half can't be copied out of the browser. `proof(text)` in `src/account.js` signs a text with it, and `check(proof, text)` tells other players which account signed it.
- **Progress** is saved online after a match. Two devices are combined so that neither loses anything. Like a guest's save, it is not protected against its own player editing it.
- **Privacy:** other players only see the username and a random account number. See [`privacy.html`](privacy.html).

## Bot AI

Bots navigate with **A\*** over a waypoint graph for each map, then acquire targets, strafe, jump, throw grenades and switch to the knife up close. Each difficulty is a set of tuned parameters rather than a different code path:

| | Reaction time | Aim error | View range | Headshot bias | Grenade use |
|---|---|---|---|---|---|
| **Easy** | slow | high | narrow | rare | rare |
| **Legendary** | fast | low | wide | frequent | frequent |

Medium and Hard sit in between. Other parameters cover turn speed, spray control, burst length and how quickly a bot forgets a target it lost sight of.

In Plant & Defuse a team of bots also has a plan (`src/tactics.js`). Attackers each take their own way (the short one, through the middle, the long way round), and most rounds one of them goes to the other site to keep it busy and come in from behind. They wait out of sight, go in at the same moment behind smoke and a flash, then guard the planted charge from spots around it. Defenders split over both sites and each watches a different way in, from high up or far off where they can. They only leave a site when the other one is really being hit, and take a planted charge back from several sides: one defuses while the rest cover. They only know what one of them has seen.

## Controls
| Key | Action |
|---|---|
| WASD | Move |
| Space | Jump. Press again in the air to double jump. Hold it to bunny hop. Next to a wall, wall jump |
| Shift / C | Crouch. Slides if you're running |
| LMB / RMB | Fire / aim down sights (hold, or tap on and off: Settings → Controls) |
| 1, 2, 3, wheel | Primary / sidearm / melee |
| B | Loadout (or the buy menu in Plant & Defuse) |
| V | Quick melee, with a gun still in your hand |
| F | Inspect your weapon, plant, defuse, swap with a gun on the floor, use switches |
| T | Silencer on or off (Plant & Defuse) |
| Y | Text chat. Enter sends, Tab switches between all and team, Esc cancels |
| H | Show or hide the in-game help |
| R | Reload |
| G | Frag grenade |
| 4, 5 | Smoke / flash grenade (Plant & Defuse) |
| Q (or E) | Throw the blink disc. Press again to teleport to it |
| Tab | Scoreboard |

## On a phone
Open the same link, press Play and hold the phone sideways. On an iPhone, use Share → Add to Home Screen for full screen.

- **Layout:** follows Call of Duty: Mobile's default. Left thumb: a stick that appears where you touch (pull it far up to lock running), with a hip-fire button above it. Right thumb: drag to look, Fire (aims while you hold it), Aim, Jump, Slide, Reload and Frag. Blink sits under the map. Melee and Use pop up when there is something to hit or use, Smoke and Flash while you have one. Tap the weapon bar to swap, the map for the big map and the score for the scoreboard.
- **Settings → Controls:** look and aiming sensitivity, tap or hold for the Aim button, what the right Fire button does, button opacity, and an editor to move and resize every button.
- **Aim assist and auto-fire** exist only on phones. Aim assist is light: it slows your aim near an enemy you can see and follows a small part of their movement, and does nothing while your thumb is still. Auto-fire is off by default. Both need a device that passes every phone check (`src/device.js`) and real fingers on the screen, and stop for the rest of the match if a mouse or keyboard is used. Tablets get the controls without the assists.
- **Tags:** the scoreboard and player list show **Mobile** or **PC** next to each player.

Touch only fills in the same input the keyboard and mouse use (`src/touch.js`), so movement and guns behave exactly the same on every device.

## Development
```
npm install
npm run build   # bundles src/ -> dist/ and stamps index.html so browsers fetch the new files
npm run serve   # http://localhost:8123
```
Add `?local=1` to the URL to test multiplayer between tabs of the same browser without WebRTC. It swaps the network layer for a `BroadcastChannel` transport behind the same interface.

### Tests

`test/` has about 80 headless-browser scripts (Puppeteer). They open several game clients in one browser over the local transport and check real behaviour: joining, mode rules, rounds and the plant economy, host migration (close the host and check the match continues), map integrity, combat, movement and frame-time performance. Start the dev server, then run any script:

```
npm run serve &
node test/migrate.mjs
node test/rounds.mjs     # Plant & Defuse: every round ends and the next one begins
```

The account tests also need Java 21 and the Firebase emulators:

```
npx firebase-tools@15 emulators:start --project demo-hoptown &
node test/account.mjs
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node test/rules-db.mjs
```

The scripts expect Chrome at `/usr/bin/google-chrome`.

Font: Rubik (SIL Open Font License), self-hosted in `fonts/`.

## Rooms
- **Countdown:** nobody, bots included, can move or shoot until it ends. Everyone starts on their own spot, away from the others.
- **Map vote:** on by default. The host can switch it off in the match rules, in the pause menu or on the round-end screen, and then the map stays. The vote closes early once everyone has picked. A tie is decided by a coin toss.
- **Host tools:** pause with Esc and the player list appears. The host can send a player to the **AFK box**, a sealed glass room above the map where nobody can shoot or be shot, or **kick** them.
- **AFK:** in an online room, a player who sends no input for 60 seconds is moved to the AFK box automatically. Press **Enter** to rejoin.

## How it is drawn
Almost everything goes through one small shader (`src/gfx.js`).

- **Tiles:** small pixel-art textures painted in code (`src/textures.js`), 16 pixels per metre on every surface, with sharp but anti-aliased pixel edges.
- **Light:** worked out once per pixel of the art rather than per screen pixel. Corners, open sky and lamps are baked when a map loads. The sun never moves, so the whole map's shadows are drawn once, and only moving things are redrawn after that.
- **Characters** (`src/avatar.js`): one mesh and 15 body parts, posed in code. Feet are placed on the ground with inverse kinematics so they don't slide, and both hands are solved onto whichever gun is held.
- **Bodies** (`src/bodies.js`): 13 points held at fixed distances that fall and collide with the map's boxes, with the character's parts laid over them. Each player's browser works out its own, so online the shooter says how far a bullet got before a body stopped it. That can only make a shot shorter, so there is nothing to gain by lying.
- **Guns** (`src/guns.js`): one set of models is used in first person, in other players' hands, in the Armory and for the Locker pictures. A fitted attachment (`src/attparts.js`) replaces the piece it stands in for and is merged into the gun, so a gun with five parts costs no more to draw than a plain one.
- **Melee moves** (`src/melee.js`): each swing is a short list of key poses joined by a smooth curve, with the arms solved to follow and a trail built from the same curve.

## Performance
- **Settings → Graphics** has a quality preset, render resolution, dynamic resolution, shadows, anti-aliasing and an FPS counter. It also shows **which graphics card the browser is using**.
- **Laptop with two graphics cards?** Windows often gives the browser the weak one. If the Graphics tab shows an Intel or integrated AMD card, open Windows **Settings → System → Display → Graphics**, add your browser, choose **High performance**, then restart the browser.
- A frame with 9 bots takes about 0.7 ms of JavaScript and 80 to 100 draw calls on the test machine.

## Credits

Built by Abdullah Saeed with [Claude](https://claude.ai) (Anthropic) as an AI pair programmer. Commits written together carry a `Co-Authored-By: Claude` trailer. The online robustness work (seniority-based host election, multi-network signalling and the MQTT relay fallback) is my own.
