# Ultima Ratio — prototype

A serious real-time crisis simulation. You play the President of the United States. Milestone 1 (the elastic clock, pause tracking and crisis cards) is done, and the content now lives in JSON data files read by a small engine.

## Run it

```bash
npm install
npm run dev
```

- `npm run build` builds to `dist/`.
- `npm run format` runs Prettier (single quotes, no semicolons).

## Project layout

```
src/
  main.js          game state, loop, cards, rendering
  clock.js         elastic clock and pause
  map.js           world map (d3-geo, Natural Earth via world-atlas)
  audio.js         sound cues
  style.css
  engine/
    loader.js      finds and loads every data file
    validate.js    checks the data at startup (dev only)
    conditions.js  "when" conditions and chances
    effects.js     applies effects and outcomes to the state
    director.js    scenario start, follow-ups, scheduled endings
    sim.js         the hourly simulation and your posture actions
  data/
    events/        one JSON file per crisis, grouped by region
      baltic/sub-contact.json
      global/launch-warning.json
    feeds/         timed background reports
    scenarios/     starting setup: side, tension, feeds, scheduled events
    schema/        JSON Schema for event files
    endings.json
    powers.json    NATO, Russia, China starting values
    allies.json    every ally: ISO code, bloc, member or partner, groups
    rungs.json     the escalation ladder
    reactions.json feed texts for allies, rivals, posture and the home front
```

## Adding an event

1. Create a JSON file in `src/data/events/<region>/`. It is picked up automatically, so there's no list to update.
2. VS Code gives autocomplete and underlines mistakes as you type, using the schema mapped in `.vscode/settings.json`.
3. Reference it from a scenario's `schedule` or another event's `after.followUps`.
4. Run `npm run dev`. Any data errors appear on the title screen and in the console.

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

Background tension slows the clock only to Rising, or to Crisis above 85, so a tense stand-off between crises doesn't crawl. Crisis cards still set Crisis and Critical speeds.

On the map, allies you lead fade as their trust in you falls, and their tooltip shows trust and mood.

## Next (milestone 4)

The real event director: events chosen by `conditions` and `weight` from a growing pool, so games run on after the first crisis, plus more events across the Baltic, Arctic and Taiwan Strait.
