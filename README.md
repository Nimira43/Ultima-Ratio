# Ultima Ratio — prototype

A serious real-time simulation of a Third World War crisis, set in an alternate present: real countries, alliances and fault lines, invented people and events. You lead one of six sides:

- **Great powers:** NATO (the US President), Russia or China.
- **Middle powers:** the United Kingdom, Belarus or Pakistan, whose fate is decided as much in their patron's capital as in their own.

The clock ticks, faster in quiet spells and slower in a crisis; it can be paused. A game can end in nuclear war, in peace, or somewhere in between. Underneath, a living world moves on its own: flashpoints between other countries, strongmen's bargains, countries changing camp, reputations rising and falling, new leaders, an arms race, and middle powers that may change patron. All content lives in JSON data files read by a small engine.

## Run it

```bash
npm install
npm run dev
```

- `npm run build` builds to `dist/`.
- `npm run format` runs Prettier (single quotes, no semicolons).

Designed for a desktop browser, and laid out to fit smaller screens too (the
responsive rules are at the end of `src/style.css`):

- **Laptops, including Windows display scaling:** the top bar and side panels tighten, and
  short screens get less vertical space between elements.
- **Small laptops (under 1100 px):** the top bar wraps, and Incoming moves under the
  Situation panel so the map and card keep the full height.
- **Tablets in portrait (under 820 px):** one scrolling column (map, Situation, Incoming),
  with the crisis card as a sheet along the bottom of the screen.

## Project layout

```
src/
  main.js          game state, loop, cards, panels, final report
  clock.js         elastic clock and pause
  map.js           world map (d3-geo, Natural Earth via world-atlas)
  save.js          save slots, autosave, export and import
  audio.js         sound cues
  style.css
  engine/
    loader.js      finds and loads every data file
    validate.js    checks the data at startup (dev only)
    conditions.js  "when" conditions and chances
    effects.js     applies effects and outcomes to the state
    director.js    picks crises and bulletins; scenario start, follow-ups
    sim.js         the hourly simulation and your posture actions
    rules.js       a side's rules, with any change of patron laid over them
    calendar.js    the US electoral calendar
    world.js       flashpoints between other countries, and strongmen's bargains
    variants.js    shared events: each side's version of one crisis
    threat.js      hidden strike preparation, warning signs, false alarms
    patron.js      a middle power's patron meeting its own crises in the background
    alignment.js   countries' leanings, courting, changes of camp
    reputation.js  how the world judges each power
    leaders.js     new leaders in the other great powers
    arms.js        the arms race
    realign.js     a middle power changing patron
  data/
    events/        one JSON file per crisis, grouped by folder
      baltic/        submarine, cable sabotage, Kaliningrad transit, GPS jamming, bombers over Gotland
      arctic/        bombers off Alaska, Svalbard trawler, Northern Fleet surge
      indo-pacific/  Taiwan Strait transit, drill or blockade, reef resupply
      homeland/      grid cyberattack, early-warning satellite
      global/        launch warning, a single missile
      russia/        the Russian campaign (11 crises)
      china/         the Chinese campaign (14 crises)
      uk/ belarus/ pakistan/   the middle powers' campaigns (15, 16 and 12 crises)
      world/         flashpoints, wildcard states and strongmen, shared by the sides (20 crises)
      deeper/        more crises for every side, shared world crises, life after changing patron
      alignment/     courting and drift cards (generated)
      reputation/ leaders/ arms/ realign/   cards for the changing world (generated)
    feeds/         timed background reports
    scenarios/     one starting setup per side
    schema/        JSON Schema for event files
    endings.json
    powers.json    the six sides: starting values, AI doctrine, and the rules you play by
    allies.json    every ally: ISO code, bloc, member or partner, groups
    rungs.json     the escalation ladder
    regions.json   map regions events can point at
    bulletins.json short feed reports the director drops between crises
    reactions.json feed texts: rivals, plus per side allies, posture, home front, calendar
    hotspots.json  flashpoints: Kashmir, the Gulf, Red Sea shipping, Korea, the Caribbean, the Taiwan Strait
    strongmen.json fictional rulers tied to a patron by a bargain
    wildcards.json states outside every bloc (Iran, Venezuela, Cuba, Yemen, Eritrea, Somalia, CAR)
    warnings.json  each side's adversary, warning signs and launch-warning card
```

The generated folders are written by Python scripts kept outside the project (the
`gen_*.py` files named in each section below); edit the script, not the JSON, when
changing generated cards.

```

```

## Adding an event

1. Create a JSON file in `src/data/events/<region>/`. It is picked up automatically, so there's no list to update.
2. VS Code gives autocomplete and underlines mistakes as you type, using the schema mapped in `.vscode/settings.json`.
3. The director can pick it once its `conditions` match. Give it a `weight` (default 1). Set `"followUpOnly": true` if it should only come from a scenario's `schedule` or another event's `after.followUps`.
4. Run `npm run dev`. Any data errors appear on the title screen and in the console.
5. To try it straight away, open `http://localhost:5173/?event=<id>` (dev only). The event arrives one game hour after you take office.

### Event file at a glance

```jsonc
{
  "id": "baltic_sub_contact", // unique, snake_case
  "band": "crisis", // calm | rising | crisis | critical
  "deadlineMinutes": 40, // game minutes
  "truthChance": 0.65, // is the report real?
  "infoActions": [
    // cost game minutes
    { "type": "sensor", "accuracy": 0.85, "positive": "…", "negative": "…" },
    {
      "type": "statement",
      "outcome": { "text": "…", "effects": { "tension": -3 } },
    },
  ],
  "options": [
    {
      "id": "surface",
      "ifTrue": {
        "effects": { "tension": 14, "rung": 4 },
        "setFlags": ["baltic_standoff"],
        "text": "…",
      },
      "ifFalse": { "effects": { "cohesion": -4 }, "text": "…" },
    },
  ],
  "defaultOption": "track", // fires when the timer runs out
  "after": {
    "followUps": [
      {
        "event": "launch_warning",
        "afterHours": 6,
        "chance": { "scaleTension": [30, 60], "min": 0.15, "max": 0.9 },
      },
    ],
    "otherwise": {
      "feed": "quiet-baltic",
      "endAfterHours": 18,
      "endings": [
        { "when": { "tension": [null, 35] }, "ending": "uneasy_calm" },
        { "ending": "cold_peace_baltic" },
      ],
    },
  },
}
```

- **Outcomes:** use `outcome` when the result is the same either way, or `ifTrue` and `ifFalse` when it depends on whether the report was real.
- **Effects:** `tension`, `support` and `economy` are changes, clamped to 0–100. `cohesion` changes every ally's trust; `allies` (`{ "sweden": 8 }`) and `alliesByStance` (`{ "cautious": -4 }`) target some of them. `rung` and `rivals` raise a rung to at least the value given.
- **Endings:** an outcome with `"ending": "<id>"` ends the game, using the text in `endings.json`.
- **Chances:** a number, a list of `{ "when", "chance" }` where the first match wins, or `{ "scaleTension": [from, to], "min", "max" }`.
- **Conditions:** `{ "tension": [min, max], "flags": [...], "notFlags": [...] }`. The minimum is inclusive, the maximum exclusive, and `null` leaves a range open-ended.

## The map

- **Equal Earth projection**, an equal-area map, so every country appears at its true relative size. It's centred on 11°E so the edge falls in the Bering Strait, and cropped from the North Pole to 45°S.
- Countries come from Natural Earth (`world-atlas`, 1:50m), loaded as a separate chunk after the first frame.
- Colours come from the data: each power's home country (`powers.json`) and every entry in `allies.json`, matched by ISO 3166 numeric code. Members get a full tint and partners a lighter one; anything unlisted is neutral.
- Hover over a country to see its name and groups.
- **Zoom and pan:** scroll to zoom at the cursor, drag to pan, double-click or ⟲ to reset, or use the + and − buttons. Minor capitals are labelled once you zoom in.
- **Zoom to crisis:** an event's `mapView` (`{ "center": [lon, lat], "zoom": 1–10 }`) makes the map glide there when the card opens, framed beside the docked card. When the card closes, the map glides back, unless you moved it yourself in the meantime.
- The static layer is rendered once per view and stretched while the view is moving, then redrawn sharp when it settles.

## The simulation

Runs once per game hour (`src/engine/sim.js`):

| System         | What drives it                                                                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tension        | Relaxes slowly (about 9% of the gap a day) towards a baseline set by your rung and the rivals' rungs                                                                                                                                              |
| Economy        | Drained by your posture from rung 5 up; recovers slowly at rung 4 or below. Below 20 ends the game                                                                                                                                                |
| Public support | Drifts towards a target lowered by economic damage and by tension above 55. Below 20 for three days ends the game                                                                                                                                 |
| Allies         | Each ally has its own trust, stance (`firm`, `cautious`, `independent`) and weight. Trust drifts back towards its starting value; members speak up in the feed as they become strained (<45) or breaking (<25), and again when they recover (55+) |
| Cohesion       | The weighted average trust of your member allies                                                                                                                                                                                                  |
| Rivals         | Each power's `doctrine` in `powers.json` sets when it escalates (you are above it and tension is high, or tension is extreme) and when it steps back                                                                                              |

**Your posture** (Situation panel):

- **Raise:** one rung at a time, with 6 hours between moves, up to rung 7. Nuclear rungs come only through crisis decisions. Rungs 5, 6 and 7 need alliance cohesion of 55%, 62% and 70%; if allies refuse, they are named in the feed. Raising lifts tension; firm allies approve while cautious and independent allies object, more strongly the higher you go.
- **Stand down:** takes 12 hours. It lowers tension, costs support (more if rivals are above you), and annoys firm allies while reassuring the others.

Clock speeds between crises: Calm runs at 8 game hours a second, and Rising (tension 30 and above) at 2 game hours a second. Crisis cards set the slower Crisis and Critical speeds. **» Skip ahead** in the top bar runs the clock at Calm speed until the next crisis card opens.

On the map, allies you lead fade as their trust in you falls, and their tooltip shows trust and mood.

## The director

`src/engine/director.js` runs once per game hour, after the simulation step.

- **Crises** are spaced out, not rolled for every hour (which bunched them into flurries followed by droughts). After each card, the next crisis is due after a quiet 18 game hours plus a spread around a mean that shrinks with tension and with pressure: about 35–69 game hours at tension 20, 29–51 at 60, 25–38 at 90. It also waits for 8–16 seconds of real play since the last card, so crises never arrive back to back. If nothing is eligible when one is due, the director looks again 12 game hours later.
- **Eligible** means: not `followUpOnly`; `conditions` match (`tension` range, `flags`, `notFlags` and more); the `audience` includes your side (or the event has a variant for it); the event is unused, or `repeatable` and rested for `repeatAfterDays` (default 10); and it was not written for a patron you have since left.
- **Familiar cards fade.** Each earlier showing in a game divides a card's weight by a further 0.7, so the pool spreads out over a long game.
- **Chains.** Outcomes set flags (`baltic_standoff`, `suwalki_alert`, `strait_tension`, `strait_blockade`, `warning_gap`…). Events and bulletins that need those flags become eligible, and `after.followUps` schedules a specific event with a chance.
- **Bulletins** arrive about once a day from `bulletins.json`, under the same rules (conditions, weight, repeatable). They nudge tension, the economy, support or individual allies.
- **Endings.** A run now ends only through a decision (launch warning outcomes), the simulation (economic collapse, removal from power), or lasting détente: tension below 20, with nobody above rung 2, for 30 days.

## Sides

Pick a side on the title screen. Each playable side has a scenario (`scenarios/`, matched by `side`), its own events (`"audience": ["russia"]`) and its own rules in `powers.json → rules`. The three great powers compare like this (the middle powers have sections of their own below):

|                         | NATO (United States)                   | Russia               | China                                   |
| ----------------------- | -------------------------------------- | -------------------- | --------------------------------------- |
| Home front              | Public support                         | Elite loyalty        | Politburo confidence                    |
| Collapse ending         | Removed from power                     | Palace coup          | Retired for health reasons              |
| Raising to rungs 5–7    | Needs alliance cohesion of 55, 62, 70% | No consent needed    | No consent needed                       |
| Forces move again after | 6 h                                    | 4 h                  | 8 h                                     |
| Standing down takes     | 12 h                                   | 8 h                  | 10 h                                    |
| Standing down costs     | 2 (6 if outmatched)                    | 4 (10 if outmatched) | 2 (5 if outmatched)                     |
| Looking outmatched      | −1 a rung, beyond the first            | −4 a rung            | −3 a rung                               |
| Trade exposure          | —                                      | —                    | economy drains while tension is over 35 |
| Elections               | Yes                                    | No                   | No                                      |

The Russian campaign opens with the mirror image of the American one: a huge NATO exercise that the General Staff fears is cover for a real attack, as Soviet officers did in 1983. Its crises include US bases on the Finnish border, a tanker detained by Estonia, Kaliningrad cut off, a US submarine off the Kola Peninsula, Kazakhstan siding with the sanctions, Beijing's offer for the Northern Sea Route, a rogue cyber unit, and a Petrov-style launch warning.

The Chinese campaign opens with an American carrier group sailing through the Taiwan Strait. Its crises include encircling Taiwan with exercises, an American arms package for Taipei, a cut undersea cable, resupply of a grounded ship on a disputed shoal, a fishing captain arrested near the Diaoyu/Senkaku islands, a ban on chip-making machines, a property developer's collapse, Moscow asking for weapon parts, a submarine collision, riots in a Pacific partner's capital, rebels near the Myanmar pipeline, and a launch warning against a force whose warheads are normally stored apart from its missiles. China also has its own version of 14 of the world crises: Pakistan is its partner in Kashmir, North Korea its treaty ally, and Gulf oil its lifeline.

The **Taiwan Strait** is a flashpoint for every side, but it never becomes someone else's war (`"noWar": true`): it stays a crisis between the big powers, and it weighs 2.5 times as heavily on world tension as the others. Beijing's hawkish choices now draw an American answer (`rivals`), and a lasting détente is impossible while any flashpoint is at war or volatile (70+).

## Is it real?

Most launch warnings in history were faults, and so are most of the game's. But a warning only tests judgement if it could be real (`src/engine/threat.js`, `data/warnings.json`).

- **Context decides.** Each side watches one adversary: NATO and the UK watch Russia; Russia, China and Belarus watch the US; Pakistan watches India, read from the Kashmir flashpoint. A Belarus that has turned west watches Russia. That adversary's hidden _strike preparation_ (0–100) builds while its forces stand at a blockade or worse, fast at war or on nuclear alert, and fades when they step back. A launch warning's truth chance is `{ "threat": { "base": 0.02, "perPoint": 0.006 } }`: about 2% out of a calm sky, over 50% after days of preparation. If preparation stays at its peak, the attack comes regardless.
- **Warning signs.** Preparation shows in the feed as warning indicators: leaders out of sight, submarines sailing together, embassies sending staff home. They are evidence, not proof: in a tense but innocent world the same signs occasionally appear (at most one every ten days).
- **One missile.** A new crisis for each side: a single missile, which could be a fault or a real launch nobody ordered (about 15% real). The hotline matters here: the other side will tell you. Holding back at a real one is survivable (the _One warhead_ ending); answering it with everything is not.
- **The truth comes out.** The final report says what each warning really was.
- **An armed world** sees more false alarms: each step of the arms race raises their rate.

## US electoral calendar

`src/engine/calendar.js`. Your president is in a first term. The election falls on the first Tuesday after the first Monday in November of the next presidential year: 7 November 2028 for a game started today. The top bar counts down, and the feed reminds you at 180, 90, 30, 7 and 1 days.

- Your vote share is 50 + (support − 48) × 0.6, ±3 points of luck. 50% or more wins.
- **Win:** support +5, and a second term to 20 January 2033, ending in _Two terms served_.
- **Lose:** you are a lame duck until noon on 20 January, when the game ends in _Handover_. In the meantime rivals escalate 60% more readily.

## Indecision

Letting a card's timer run out applies the side's `rules.indecision` effects (NATO: support −4, tension +4, firm allies −4, cautious −2) and adds one point of director **pressure**. Each point makes crises 50% more likely and fades over about four days. On a slow, low-stakes card (the Calm or Rising bands) the indecision effects are halved. Lasting détente needs support of at least 40 and cohesion of at least 55, so a peace you can't sustain doesn't count.

**Pacing**, measured over 60 simulated 90-day campaigns per side (real seconds of waiting between one card closing and the next opening): NATO median 20 s, 90% under 29 s; Russia median 25 s, 90% under 57 s. Before the change, 28% of NATO gaps were under 15 s and the longest drought was over half an hour.

## The wider world

The game is set in an **alternate present**: real countries, alliances and fault lines, but invented people and events. It is not today's news, so it does not date, and no real, ongoing war is played as a mission.

**Shared events.** An event can carry `"variants": { "nato": {...}, "russia": {...} }`. Each variant replaces the title, briefing, source, options and so on for that side; the id, region, hotspot and map view are shared. Only the sides with a variant play it. A clash in Kashmir is one file: Washington asks whether to restrain India, Moscow whether to keep selling it arms.

**Flashpoints** (`hotspots.json`). Each has a hidden level, 0–100, shown in the situation panel as Quiet, Tense, Volatile or At war, and as a glow on the map. It drifts back to its usual level, wanders, and creeps up when the whole world is tense. Events and bulletins move it (`"hotspots": { "kashmir": 12 }`), and can test it (`"conditions": { "hotspots": { "kashmir": [60, null] } }`). Events tied to a flashpoint (`"hotspot": "kashmir"`) come up more often while it runs hot. Above 60 a flashpoint adds to global tension. At `warAt` it boils over into a regional war that none of the big three started: the `war_<id>` flag is set, its `warEvent` arrives, and the war adds +5 to the tension baseline until it burns down to `peaceAt` and a ceasefire is announced.

**Bargains** (`strongmen.json`). Fictional rulers tied to a patron by a personal deal: money, protection or their own survival in return for loyalty. Their loyalty is hidden; your own bargains show only as Solid, Uneasy, Wavering or Adrift. A succession (illness, a coup) can knock 45 off at any moment, because the deal was with one man. Below 15 the bargain may snap: the strongman goes adrift and his patron pays (`onLost`). Rebuild his loyalty to 50 and he comes back. Belarus is a bargain ally too: its tooltip shows "Loyalty: a bargain" instead of a trust number.

**Wildcard states** (`wildcards.json`) appear on the map with whom they lean towards and a one-line note.

## Middle powers: the United Kingdom

A middle power can influence a war it cannot control. Its survival is decided in someone else's capital. The UK, Belarus and Pakistan share one framework (`powers.json` `"middle": true`), and each can change patron (see _Changing patron_).

- **Not a rival.** Middle powers are only ever played. In other sides' games they are allies or neighbours as before.
- **A patron.** The UK's patron is the United States (`rules.patron`). It shares NATO's allies (`alliesBloc`), minus itself (`selfAlly`), and the "Other powers" panel calls the patron "United States" (`rivalNames`). The UK is never outmatched by its own patron.
- **Standing in Washington** is hidden (Close, Valued, Cooling, Sidelined). It rises and falls with your choices (`"standing"` effects) and drifts with whether your posture keeps up with Washington's. Events can test it (`"conditions": { "standing": [min, max] }`), and whether Washington listens to you scales with it: `"truthChance": { "scale": { "of": "standing", "base": 0.1, "perPoint": 0.009 } }`.
- **The patron's own crises** (`src/engine/patron.js`). In a middle-power game the United States meets its crises in the background, about a day apart, and the computer decides them: usually by default, sometimes the hard line. You read them in the feed as "United States decides". They move tension, flashpoints and posture (more gently than a player's decisions would). When London successfully counsels caution, Washington is more careful for a fortnight. Russia and China answer the patron's posture, not only yours.
- **The Commons.** The home front is the Commons' confidence; losing it is a vote of no confidence. Several crises offer a Commons vote first, which you can lose: `{ "scale": { "of": "support", "base": -0.2, "perPoint": 0.014 } }`.
- **The letter of last resort.** On your first day you write the sealed letter to the Trident submarine commanders: retaliate, do not, put the boat under an ally's command, or leave it to the captain. It is opened only if Britain is destroyed, and the ending is then what you wrote (an ending's `"byFlag"`). In any other ending, the report notes that it was destroyed unread.
- **Being a target.** American bombers at Fairford, the deterrent boat at sea, cables west of Shetland, a run on the pound, a base in Cyprus, troops in Estonia: 15 crises of its own, five more in `deeper/` (a failed missile test, the Scottish vote on Faslane, rivals' money in London, a dock strike, a stand-off in the South Atlantic), and British versions of 8 world crises. A UK launch warning is different: the submarine is hidden and will still be there, so there is no need to fire before missiles land.

## Middle powers: Belarus

Belarus is the mirror of the UK. Its patron is Russia, and its twist is that it hosts Russian nuclear weapons and missiles it does not control.

- **Grip on power** is the home front; losing it means being **ousted** by your own security services, with Moscow's blessing. For Belarus, power at home rests on Moscow's favour (`rules.homeFromStanding`): when your standing in Moscow falls, the security services' loyalty loosens with it.
- **Standing in Moscow** works like the UK's standing in Washington. Moscow's background crises are decided by a more hawkish patron than Washington's (`rules.patronHawk` 0.3 against the default 0.2), and weigh fully on world tension (`rules.backgroundScale`).
- **The opening:** a Russian general tells you that a new missile system is on combat duty on Belarusian soil, under Moscow's command. Your only choice is what to ask for in return.
- **16 crises of its own:** migrants at the Polish border, closer Union State integration, Moscow asking for Belarusian troops, potash sanctions, an American offer of sanctions relief for political prisoners, a drone of unknown origin, the gas bill, a Russian division that does not go home, railway sabotage, a Chinese investment offer, protests in Minsk, a general who reports to Moscow, athletes without a flag, NATO naming the launchers as targets. Five more in `deeper/` (lorries stranded at the Polish border, a failed harvest, programmers leaving, a fault at the reactor, a government in exile). Plus Belarus's own version of the Minsk bargain that the other sides fight over.
- **A launch warning without missiles.** Belarus has no nuclear weapons of its own. What it controls is Minsk and what it says: demand the truth from Moscow, evacuate the capital, or declare neutrality on air, which Moscow will not forgive even if the warning is false.

## Middle powers: Pakistan

Pakistan's patron is China, and its twist is a nuclear rival of its own: India, which is not one of the big three. In Pakistan's game, the warning system reads India's preparation from the Kashmir flashpoint (`warnings.json` `"hotspot": "kashmir"`): a war there counts like an adversary at war.

- **The army's confidence** is the home front; losing it means being **removed**, as has happened before in Pakistan. Standing in Beijing matters a little to it too.
- **The opening:** the National Command Authority. Will you let corps commanders use battlefield nuclear weapons if communications with Islamabad are cut and the front is collapsing? If the front later breaks in a war with India, that decision changes the ending (`byFlag`).
- **12 crises of its own:** Chinese engineers killed in Balochistan, an IMF bailout or Beijing's money, shelling on the Line of Control, attacks from across the Afghan border, an American request for a drone base, India withholding river data, a Chinese navy at Gwadar, catastrophic floods, marchers on Islamabad, a Gulf friend asking for troops. Five more in `deeper/` (the river data stopping, a heatwave, a journalist disappearing, a cricket series with India, a Gulf bailout with strings). Plus Pakistan's own versions of the three Kashmir crises and of Iran's hidden site: Pakistan is in the Kashmir crisis, not watching it.
- **A launch warning with minutes, not hours.** India's missiles would reach Pakistan's cities in about five minutes. No satellite can confirm, and the generals expect an order.
- **The army acts if you do not.** In simulated games, a Prime Minister who lets every deadline pass finds the army mobilising and retaliating, and the crisis with India escalating towards a nuclear alert. Pakistan's fragile economy collapses in about one game in ten.

## Saving

**Save** in the top bar opens three save slots; the world waits while the panel is open. The game also autosaves to one slot after every decision and once a game day, and **Continue** on the title screen lists every save. A loaded game arrives paused so you can get your bearings (that wait does not count as a pause in the final report). Saves can be exported to a JSON file and loaded from one, which also works where the browser will not keep them.

A save holds the whole game (`src/save.js`): the simulation state, with its Sets, Maps and infinities encoded; the open crisis card, stored by event id and rebound to the current data on load; and the last 80 feed items. Events that no longer exist are dropped from a save's schedule. A game saved and reloaded runs on identically: the same 60 further days, to the byte, in seeded tests, including the changing world (camps, reputation, leaders, arsenals, a change of patron). A save is about 12–14 KB. Saves from earlier versions load, and pick up the newer systems from that moment.

An **Iron Clock** game has no Save button: only its autosave, which lets you return to an interrupted game but never go back. A finished game's autosave is removed.

## Alignment

The world's camps can change (`src/engine/alignment.js`). Every country outside the big
three has a hidden leaning towards Washington, Moscow and Beijing. Its camp is the
strongest leaning, if it leads clearly; non-aligned countries such as India, Armenia and
the wildcard states need a much clearer lead before they join anyone.

- **Comfort.** Leanings drift back to where a country is comfortable, but comfort itself
  shifts under months of pressure. A country that changes camp settles in.
- **Inertia.** CSTO members and Belarus move only under great strain, partners more
  easily, neutrals and wildcards most easily. NATO treaty members never leave.
- **Courting.** Each great power courts one country at a time for weeks. When a rival
  starts, a card comes up (`events/alignment/`, written by `gen_alignment.py`): make a
  better offer, warn them off, or let it run its course.
- **Your allies.** Trust with your own allies is leaning towards you.
- **Events** can push leanings directly: `"lean": { "kazakhstan": { "china": 8 } }`.
- **The map** colours a country by its camp. A country that has changed camp is shaded
  in its new colour with a dashed outline; tooltips say "Now in Beijing's camp" or
  "Leaning towards Moscow". The numbers stay hidden.
- **A change of camp** needs three days to hold. A partner that leaves your camp leaves
  your alliance; one that joins becomes a partner.

Tuned for about two changes of camp in a long game.

## Reputation

How the world judges each great power, and you if you play a middle power
(`src/engine/reputation.js`). It starts at Credible and falls fast, recovers slowly:

- **Climbing the ladder costs it**: a little for sanctions, more for war, most of all for
  anything nuclear. Standing down earns a little back.
- **Calm recovers it**: after two weeks at rung 2 or below, slowly, but only back to
  Credible. Respected has to be earned through events.
- **Events** can change it: `"reputation": -4` for yours, `"reputationOf": { "russia": -6 }`.
- **It moves the world**: each day it pulls movable countries a little towards the
  respected and firmly away from the distrusted. While you are distrusted, your more
  independent partners lose trust in you; as a pariah, all of them do.

Shown as a word, never a number: Respected, Credible, Questioned, Distrusted, Pariah. Yours
is under your alliance; each rival's is under its rung.

## New leaders

The great powers you do not play can change leader once in a game (`src/engine/leaders.js`):
a sudden succession in Moscow, a Central Committee plenum in Beijing, a resignation in
Washington. All leaders are fictional. Everyone starts as a pragmatist; the new leader is a
hawk, a pragmatist or a reformer, with hawks likelier in a crisis and reformers likelier when
that power's reputation has collapsed.

- Hawks escalate more readily and stand down less; reformers the reverse. A middle power's
  patron with a hawkish new leader picks hawkish options in its background crises more often.
- A new leader takes their power one rung up (hawk) or down (reformer) at once, and brings a
  fresh start abroad unless they are a hawk.
- A card follows (`events/leaders/`): reach out, test them, or wait and watch. If it is your
  patron that has changed leader, the choice is about your own standing there.

## A louder world

- **Changes of camp that touch you** arrive as Breaking alerts, and the map sends rings out
  from the country in its new colour.
- **Drift warnings**: when a country in your camp has a rival close behind, a card warns you
  (`events/alignment/drift-*`): pay to reassure it, lean on it (costs reputation), or let it
  choose.
- **Courting cards** now reach the middle powers too, on their patron's behalf.
- **Each fall in your reputation** is a Breaking alert, cools your partners at once, flashes
  the reputation row, and brings a card (`events/reputation/`): allies asking for assurances,
  a General Assembly resolution, ambassadors recalled.
- Every change in a rival's reputation is reported in the feed.

All these cards are written by `gen_world_change.py` (and `gen_alignment.py` for courting).

## The arms race

Building up a nuclear arsenal, as politics rather than engineering (`src/engine/arms.js`).
Each great power sits on a ladder: Current, Expanded, Greatly expanded, Vastly expanded.

- **A programme** takes about six weeks per step and drains the economy while it runs.
  Starting one costs reputation at once and raises tension.
- **Others find out**, four to twelve days later. A rival that sees you building, or that
  you have out-built, may answer with a programme of its own; hawks answer readily,
  reformers rarely.
- **What it buys**: a rival is a little less willing to escalate against a side that has
  out-built it.
- **What it costs everyone**: the more the world has armed, the more tension creeps up
  (until 60) and the more false launch alarms come in.
- **China first**: the AI China is the likeliest to build early, and a China player gets the
  Central Military Commission's paper (`arms_question_china`) as a defining early choice.
  The other great powers face `arms_question` when tension is up.
- **When a programme is detected** (`arms_detected_*`): match it, condemn it, or propose
  talks. Talks succeed far more often with a reformer in that capital, rarely with a hawk;
  a freeze stops both programmes for 120 days. Middle powers can press their patron to
  offer talks, back it, or stay out.
- Effects: `"arms": "start" | "halt"` and `"armsTalks": "<power>"`.

Your arsenal is shown under your posture; a rival's, once known, under its rung.

## How the world changed

The final report lists every change of camp, of leader and of arsenal in order, and where each power's
reputation started and ended.

## Changing patron

A middle power can leave its patron for another great power, deliberately, in three steps
(`src/engine/realign.js`, cards in `events/realign/` from `gen_realign.py`):

1. **A quiet channel**, opened when an approach comes (likelier when your standing is
   Cooling or worse). Secret, but each day there is a chance your patron finds out.
2. **Going public**: a visit, an agreement. Standing with your patron falls hard.
3. **The break.** Your new patron's rules are laid over yours (`src/engine/rules.js`): its
   alliance, your standing there, your camp on the map, whose arsenal counts for you. Your
   old patron reacts, and cards written for it are set aside; new ones cover life with the
   new patron (hard-liners at home, the old patron's friends, a request for a base).

Routes: the UK towards Beijing; Belarus towards Washington or Beijing; Pakistan towards
Moscow or Washington. Belarus turned west is the gravest case: Moscow's reaction can end in a
coup, and the attack it watches for comes from the east (its own launch warning and endings).

Effects: `"realign": "<power>"` takes the next step, `"realign": "abort"` abandons the path.
`lean` effects may name `"mine"`: whichever camp you are in at the time.

## Deeper campaigns

- **Familiar cards fade**: each earlier showing in a game makes a card less likely to come up
  again (`director.js`).
- **New crises** (`events/deeper/`, from `gen_deeper.py`): five more each for Belarus,
  Pakistan, the UK and Russia, and four each for NATO (an allied veto, election meddling,
  spending, a stray drone) and China (the Yangtze running low, graduates without work, the
  rare-earth lever, a port in Africa). Plus three shared world crises (a solar storm, a grain
  shock, an emergency UN summit).
- **Leaving a slow, low-stakes card** to its default costs half the usual indecision.

A long game now sees seven or eight more distinct cards on every side, and the most familiar
ones come round about half as often.
