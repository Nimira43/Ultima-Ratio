# Ultima Ratio

## by Nick Rabone

Milestone 1 from the design document: the elastic clock, pause tracking, and full crisis cards on a schematic war-room screen. You play the President of the United States.

## Run it

```bash
npm install
npm run dev
```

Build with `npm run build`; the output goes to `dist/`.

## What's in it

- **Elastic clock** (`src/clock.js`): four bands (Calm, Rising, Crisis, Critical) that slow time as tension rises. An open card can force a slower band. You can slow time within a band (1×, ½×, ¼×) but never speed it up.
- **Pause tracking**: Space or the button pauses. Pauses and total time paused are counted and shown on the ending screen. Iron Clock mode removes the pause button.
- **Crisis cards** (`src/events.js`): countdowns in game time, information actions that cost time, adviser comments, and a default action when the timer runs out. Each card has a hidden truth that your intel can get wrong.
- **Two cards**: *Unidentified submarine contact* (Crisis band, 40 game minutes) and *Launch warning* (Critical band, 4 game minutes, close to real time). The launch warning only comes if tension is high enough after the first card, so it won't appear every game.
- **Analysts' estimate**: the tension gauge shows the true value plus noise, refreshed every 6 game hours and after each decision.
- **Endings**: Détente, Cold peace, An uneasy calm, Limited nuclear war or Annihilation, with time in office, peak tension, your key decisions and your pause record.
- **Map** (`src/map.js`): a schematic grid with capitals, flashpoints, an uncertainty ellipse for the sub contact and animated launch tracks. Real coastlines come in milestone 2.
- **Sound** (`src/audio.js`): Web Audio teleprinter clicks, alerts and the launch alarm.

## Files

```
index.html
src/
  main.js     game state, loop, director, UI rendering
  clock.js    elastic clock and pause
  events.js   feed script, crisis cards, endings
  map.js      Canvas 2D war-room display
  audio.js    sound cues
  style.css
```

## Next (milestone 2)

Natural Earth coastlines on the map, the event feed driven by JSON, and the first real event director.
