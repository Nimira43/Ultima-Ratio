# Ultima Ratio — Game Design Document

## by Nick Rabone

13th December 2026

## Overview

Ultima Ratio is a serious, real-time crisis simulation in which you lead one of three nuclear powers through a slide towards World War III, and the outcome runs from lasting peace to total destruction.

The title comes from *ultima ratio regum*, "the last argument of kings", which Louis XIV had cast on his cannons. The game's point is that when force becomes the last argument, everyone loses.

**Pitch:** You are the leader of NATO's leading power, Russia or China. A crisis is building. Intelligence is incomplete, the clock is running, your allies and your own cabinet are pulling in different directions, and the other two powers are as frightened as you are.

**Design pillars**

- **Three-way tension.** Three powers, not two. If two of them bleed each other, the third gains, so restraint can be strategic and escalation can be a trap.
- **Decisions under uncertainty.** You rarely know whether a warning is real. Information costs time, and time is the scarcest resource.
- **No villains.** Every side has a rational worldview, real fears and real grievances. Playing all three should leave the player understanding each one.
- **Consequences, not scores.** There is no victory screen. There is only the world you leave behind.

**Tone:** sober, tense and quietly provoking, in the spirit of *DEFCON*, *Threads* and *Fail Safe*, without preaching. The systems make the argument: peace is slow and hard to build, while escalation is quick and easy.

**Platform:** browser game, single player, built in vanilla JavaScript with Canvas 2D and Vite.

## The three powers

Each side plays differently: NATO is a coalition to hold together, Russia is a centralised command with few brakes, and China is a giant that may win by not fighting at all.

Real countries and real alliances are used. Every leader, minister and general is fictional. The player is never a named real person.

| Side | You play | Strengths | Weaknesses | Unique pressure |
| --- | --- | --- | --- | --- |
| NATO | President of the United States, leading the alliance | Largest combined economy and military; deep alliance network | Decisions need allied consent; open press and leaks; elections | Alliance cohesion: allies can refuse, delay, leak or act alone |
| Russia | President of the Russian Federation | Fast, centralised decisions; large nuclear arsenal; willingness to take risks | Smaller economy; few formal allies (CSTO, Belarus); sanctions | Credibility and elite loyalty: weakness invites a coup |
| China | President of the People's Republic of China | Huge economy and industry; long planning horizon; trade leverage | Smaller arsenal; stated no-first-use policy limits options; reliance on trade routes | Growth and Politburo confidence: war hurts China's economy most |

**Design notes**

- **NATO plays as a coalition.** Major orders, such as moving forces into an ally's territory or raising alliance readiness, need consensus. Every ally is modelled individually, with its own stance that shifts with events, and is tagged with the groups it belongs to (NATO, EU and so on). One ally may provoke a crisis you didn't want.
- **Russia plays fast.** Fewer people need to agree, so orders take effect sooner. The cost is that mistakes are also faster, and the inner circle watches for weakness.
- **China plays long.** Its strongest moves are often economic or diplomatic: trade pressure, mediation, and waiting while the other two exhaust themselves. Flashpoints are Taiwan, the South China Sea and the Korean peninsula.
- **Partners, not just allies.** Loose partnerships (SCO, BRICS) and neutral states (India, Gulf states, Brazil) can be courted, and they react to how reckless each power looks.
- **Present-day start.** The game opens in the present day with alliance membership as it stands now, held in data so it can be updated as the real world changes.

## Time and the clock

The game runs in real time on an elastic clock that slows down as danger rises. A pause button is always available, but real leaders don't get one.

**Clock speeds**

| Tension band | Default speed | Feel |
| --- | --- | --- |
| Calm | 1 real second = about 1 game day | Months pass quickly; slow-burn politics |
| Rising | 1 real second = about 1 game hour | Incidents and provocations; time to plan |
| Crisis | 1 real second = about 1 game minute | Ultimatums, mobilisation, tight deadlines |
| Critical | Close to real time | Launch warnings; seconds matter |

- The game shifts bands automatically. The change of pace is itself a warning sign.
- The player can choose a slower speed within a band, but can never go faster than the band allows during a crisis.
- After a crisis passes, the clock speeds up again, so the player feels the false calm.

**Decision deadlines**

- Every crisis card has a countdown in game time, such as "Unidentified submarine contact: 40 minutes to respond".
- Pausing stops the countdown but adds no information.
- **Doing nothing is a decision.** If a timer runs out, your cabinet or military acts on its default doctrine, which may not be what you would have chosen.
- **Information costs time.** Requesting satellite confirmation, a second intelligence source or a call on the hotline uses up minutes from the countdown.

**The pause button**

- Pauses are counted, along with total time spent paused, and shown on the ending screen, e.g. "Real presidents get no pause button. You used it 23 times."
- **Iron Clock mode** removes the pause button entirely.
- **The rivals keep the same clock.** The AI powers reason on the same game timeline, so they also make rushed decisions when time is short. Accidental escalation emerges from this rather than being scripted.

## Core systems

Five connected systems drive the game: global tension, the escalation ladder, fog of war, domestic pressure and alliance cohesion. Every decision moves at least two of them.

### Global tension

A hidden value from 0 to 100 summarises how close the world is to war. It sets the clock band, feeds the event director, and colours how every AI leader reads ambiguous events. The player sees only an approximation, through analysts' assessments, which can be wrong.

### Escalation ladder

Each power sits on its own rung. Climbing is quick and cheap. Descending is slow and costs credibility at home.

1. Diplomatic protest
2. Sanctions and expulsions
3. Cyber operations and covert action
4. Military exercises and posturing near borders
5. Raised readiness and partial mobilisation
6. Blockade or limited conventional clash
7. Open conventional war in one theatre
8. Nuclear alert: forces dispersed, bombers airborne
9. Limited nuclear use (demonstration or tactical)
10. Strategic nuclear exchange

- Rungs 8 to 10 are the **firebreak**. Crossing into them changes every AI's reasoning permanently.
- Weapons are abstracted: ranges, flight times, interception chances and damage are game values, not engineering detail.

### Fog of war

- Every report has a **source** (satellite, signals, human, ally) and a **confidence level**.
- Some reports are wrong: false alarms, misread exercises, deliberate deception and sensor faults.
- Confirming a report costs time, as described in the clock section.
- Each AI power has its own fog, so the rivals can also misread the player.

### Domestic pressure

- **Cabinet:** advisers sit on a hawk to dove scale. They push options, leak, threaten to resign and, under default doctrine, act when a timer expires.
- **Public mood:** support rises and falls with events, casualties, economic pain and how strong or weak the leader looks.
- **Regime risk** differs by side: elections and impeachment for the US, an elite coup for Russia, and loss of Politburo confidence for China.

### Alliance cohesion

- Each ally or partner has trust and alignment values for each power.
- Allies can support, hesitate, refuse, leak to the press or act alone.
- For NATO, low cohesion blocks consensus actions. For Russia and China, partners drift towards neutrality or towards the other powers.

### Economy

A simple economic strength value per power is reduced by sanctions, blockades, mobilisation and war. Economic collapse is an ending in its own right, and economic pain feeds public mood.

## Event director and crisis cards

There is no fixed script: an event director watches global tension and the state of the world and picks what happens next, so no two games run alike.

&#91;embedded content: core loop · 5 steps\]

The loop never stops: each decision changes the world, the rivals respond to what they think you did, and the new tension decides what the director sends next and how fast the clock runs.

### How the director chooses

- Every event has **trigger conditions** (tension range, rungs, regions, flags set by earlier events) and a **weight**.
- The director draws from eligible events, weighted by tension, with some randomness, and spaces them out so the player gets breathing room after a peak.
- **Low tension** brings trade disputes, elections in allied countries, spy scandals and arms-control talks.
- **Rising tension** brings incidents, provocations, misread exercises and ultimatums.
- **Critical tension** brings launch warnings, ambiguous detections and allies acting on their own.
- Events can **chain**: a choice sets flags that unlock follow-up events days or months later.

### Crisis cards

Each card shows:

- a title, location on the map and an intelligence summary with source and confidence
- a countdown in game time
- three to five options, each with a short adviser comment from a hawk, a dove or a specialist
- information actions (confirm, ask an ally, use the hotline), each with a time cost
- the default action that happens if the timer runs out

Options show their likely effects only as advisers' opinions, never as exact numbers. The true effects are hidden and partly random.

### AI powers

The two rival powers run on the same card system. Each has a doctrine profile (risk tolerance, red lines, how it reads ambiguity) and its own fog of war. They respond to what they believe the player did, which may not be what the player actually did.

## Endings and term of office

A game can end in ten minutes or run for years. It ends when the world reaches an end state, or when the player's time in power runs out.

### End states

| Ending | How it happens |
| --- | --- |
| Détente | Low tension held for a long period, backed by treaties or agreed de-escalation |
| Cold peace | War avoided, but rivalry and arms build-up continue |
| Frozen conflict | Fighting stops without a settlement; lines harden |
| Economic collapse | One or more powers' economies break under sanctions, blockade or war |
| Limited nuclear war | Nuclear weapons used, then a halt; the game carries on in a damaged world and can still slide to annihilation |
| Annihilation | Full strategic exchange |
| Removed from power | Lost an election, impeached, overthrown or forced out by the Politburo |

Peace takes longer to reach than war, on purpose. Détente needs sustained effort and survives domestic backlash; catastrophe can come from one bad decision.

### Term of office (the natural cap)

- **US/NATO:** a four-year term with an election. A second-term president is a lame duck and hands over at noon on 20 January. The US Constitution has no crisis exception: the term ends on time and elections go ahead, as they did in 1864 and 1944. Rivals may test or wait out a departing president, and a president-elect may undercut current policy.
- **Russia:** no fixed end, but elite confidence can collapse into a coup if the leader looks weak or ruins the economy.
- **China:** no fixed end, but Politburo confidence depends on stability and growth.

### Ending screen

- The world map at the end, with damage shown
- Time in office and peak tension reached
- The key decisions that led there, as a short timeline
- Number of pauses and total time paused
- A short, quiet epilogue about what came after

## UI and presentation

The screen is a war room, with a world map in the centre, an incoming-events feed on one side, and crisis cards that pop up with draining countdown bars.

**Layout**

- **Top bar:** game date and time, clock band indicator, pause and speed controls, your escalation rung, and an approximate tension gauge (as your analysts see it).
- **Centre:** the world map. It shows alliance colours, flashpoints, fleet and force positions (where known), contested zones, and, at the worst, launch tracks.
- **Left panel:** the event feed, a scrolling log of reports, each tagged with source and confidence.
- **Right panel:** your state, covering public support, cabinet mood, alliance cohesion, economy, and each rival's rung as you believe it to be.
- **Crisis cards:** appear centre-front, with the timer, options, adviser comments and information actions.

**Look and sound**

- Dark, restrained palette: deep navy and charcoal, with alliance colours muted until something goes wrong. Red is reserved for real danger.
- Map lines are clean vectors with a faint glow, inspired by war-room displays and *DEFCON*.
- Sound is sparse: a low hum, teleprinter clicks for new reports, and a distinct alarm tone for launch warnings. Silence when you pause.
- No graphic violence. Destruction is shown through map overlays, numbers and quiet text, which is more chilling.

## Content guidelines

The game treats a real and frightening subject seriously and even-handedly. These rules keep it credible and responsible.

- **Fictional people only.** No real heads of state, ministers or generals appear or are quoted. Leaders are referred to by role or invented names.
- **Real countries and alliances, fairly drawn.** Each power's motives, fears and grievances are presented as its own government would argue them. No side is written as the villain.
- **No hatred of peoples.** Nations are rivals; their populations are never dehumanised.
- **Abstracted weapons.** Ranges, flight times, interception and damage are game values. The game contains no real-world technical detail on how weapons work or are built.
- **Restraint in depiction.** No gore. Casualties are shown as numbers and map overlays, and the epilogues are quiet rather than graphic.
- **No preaching.** The systems carry the message. The game never tells the player what to think.
- **Opening disclaimer.** A short note at launch states that the game is a work of fiction and that its scenarios are not predictions.

## Technical architecture and data model

The game is a data-driven simulation: a fixed-step simulation loop runs the world, and nearly all content (powers, allies, events, endings) lives in JSON, so new scenarios need no code changes.

**Stack:** vanilla JavaScript (ES modules), Canvas 2D for the map, HTML/CSS for panels and cards, and Vite for the build. The world map uses public-domain Natural Earth outlines, simplified and pre-projected to screen coordinates at build time.

**Modules**

- `clock` — game time, clock bands, speed, pause and pause statistics
- `sim` — fixed-step world update: tension, rungs, economy, cohesion, public mood
- `director` — picks eligible events by conditions and weight; handles chains and spacing
- `cards` — crisis card lifecycle: countdown, information actions, default action on timeout
- `ai` — rival doctrine profiles, beliefs about others, decision-making on cards
- `intel` — report generation, confidence, false reports, per-power fog
- `map` — Canvas rendering of the world, overlays and tracks
- `ui` — panels, feed, cards, ending screen
- `save` — save anywhere; game state snapshots to localStorage

**Game state (simplified)**

```json
{
  "time": { "t": 0, "band": "calm", "paused": false, "pauseCount": 0, "pausedMs": 0 },
  "tension": 18,
  "powers": {
    "nato":   { "rung": 1, "economy": 100, "support": 52, "cohesion": 70, "regimeRisk": 0 },
    "russia": { "rung": 1, "economy": 100, "support": 60, "eliteLoyalty": 75 },
    "china":  { "rung": 1, "economy": 100, "support": 65, "politburo": 80 }
  },
  "allies": { "poland": { "bloc": "nato", "trust": 80, "stance": "hawk" } },
  "flags": ["baltic_exercise_2027"],
  "activeCards": [],
  "log": []
}
```

**Event definition (example)**

```json
{
  "id": "baltic_sub_contact",
  "title": "Unidentified submarine contact",
  "region": "baltic",
  "audience": ["nato"],
  "conditions": { "tension": [30, 70], "notFlags": ["baltic_ceasefire"] },
  "weight": 3,
  "deadline": { "minutes": 40 },
  "intel": { "source": "ally", "confidence": 0.6, "falseChance": 0.3 },
  "infoActions": [
    { "id": "confirm_sat", "label": "Request satellite confirmation", "cost": { "minutes": 15 }, "reveals": "truth" },
    { "id": "hotline", "label": "Call Moscow", "cost": { "minutes": 10 }, "effects": { "tension": -2 } }
  ],
  "options": [
    { "id": "track", "label": "Track and shadow", "advice": { "dove": "Measured." }, "effects": { "tension": 1 } },
    { "id": "force_surface", "label": "Force it to surface", "advice": { "hawk": "Show resolve." }, "effects": { "tension": 8, "rung": 1 }, "setFlags": ["baltic_standoff"] },
    { "id": "ignore", "label": "Log and ignore", "effects": { "cohesion": -5 } }
  ],
  "default": "track"
}
```

Effects are applied with hidden randomness (e.g. ±30%), so advisers' opinions are a guide, not a guarantee.

## Starter crisis events

Twelve starter events cover all three powers and every tension band. Several draw on real Cold War near-misses, fictionalised.

| Event | Band | Seen by | The dilemma | Historical echo |
| --- | --- | --- | --- | --- |
| Arms-control summit offer | Calm | All | Talks could lower tension, but conceding looks weak at home | SALT and New START talks |
| Spy ring exposed | Calm | Any | Expel diplomats and escalate, or trade quietly | Cold War spy swaps |
| Gas pipeline sabotage | Rising | NATO, Russia | Attribution is unclear; who do you blame? | Nord Stream damage, 2022 |
| Unidentified submarine contact | Rising | NATO | Shadow it, force it up, or ignore it and upset an ally | Baltic and Swedish sub hunts |
| Snap exercise on a border | Rising | NATO, Russia | Exercise or cover for an attack? Reinforce or wait | Able Archer 83 (in reverse) |
| Taiwan Strait collision | Rising | China, NATO | A warship and a fishing fleet collide; crew missing | 2001 Hainan Island incident |
| Ally acts alone | Crisis | NATO | An ally shoots down a drone over its territory without consulting you | 2015 Su-24 shoot-down |
| Shipping lanes blockaded | Crisis | China, NATO | Run the blockade, negotiate, or retaliate economically | Cuban Missile Crisis quarantine |
| Grid cyberattack | Crisis | Any | A city goes dark; the attacker is uncertain | 2015 Ukraine grid attack |
| Satellite blinded | Crisis | Any | Your early-warning satellite fails. Attack or fault? | Many anti-satellite fears |
| Launch warning | Critical | Any | Sensors report a small number of launches. Retaliate, wait or call? | Petrov incident, 1983 |
| Bombers airborne | Critical | Any | A rival disperses its bombers. Match the posture or signal restraint? | 1973 DEFCON 3 alert |

Each event should have at least one true and one false version, so the player can never be sure which they're facing.

## Roadmap and design decisions

Build the clock and one crisis card first. If deciding against a draining timer feels tense with a blank map, the rest of the game will work.

**Milestones**

1. **Prototype:** elastic clock, pause tracking, one crisis card with information actions and a default on timeout.
2. **World:** Canvas world map, alliance colours, flashpoints, event feed.
3. **Simulation:** tension, escalation ladder, economy, public mood, alliance cohesion.
4. **Director:** JSON event loading, conditions, weights, chains, true and false versions; the twelve starter events.
5. **Rivals:** AI doctrine profiles, per-power fog, rivals acting on cards.
6. **One full side:** NATO/US playable from start to every ending, including elections and the lame-duck handover.
7. **Russia and China:** their unique pressures (coup risk, Politburo confidence) and event sets.
8. **Endings and polish:** ending screen, epilogues, Iron Clock mode, sound, balancing.

**Design decisions**

- **Scenario start:** present day.
- **Nuclear use:** a limited exchange does not end the game. Play continues in a damaged world and can go all the way to total destruction.
- **Rival leaders' stats:** not shown. The ending screen covers only the player.
- **Allies:** every ally is modelled individually, and each is tagged with the groups it belongs to (NATO, EU, CSTO, SCO and so on).
- **Tutorial:** none.
- **Saving:** save anywhere.
