// Is this one real? Most launch warnings in history were faults: a training tape
// (1979), sunlight on cloud (1983), a research rocket (1995). But a warning is only
// a test of judgement if it could be real, and a real attack does not come out of
// a clear sky.
//
// Each side has one adversary whose missiles it watches for (warnings.json). That
// adversary's hidden "strike preparation" (0–100) builds while its forces stand at
// a blockade or worse, quickly once they are at war or on nuclear alert, and fades
// when they step back.
//
// Preparation leaves traces: the feed reports warning signs (leaders out of sight,
// submarines sailing together). They are not proof. Now and then the same signs
// turn up in a tense but innocent world, because real intelligence is like that.
//
// A launch warning's truth chance can be { "threat": { "base": 0.02, "perPoint": 0.006 } }:
// almost always a fault out of a calm sky, often real after days of preparation.
// If preparation stays near its peak, the attack comes whether or not the director
// was about to pick a warning.
import { worldArmed } from './arms.js'
import { warningsFor } from './realign.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const BUILD_PER_HOUR = { 6: 0.4, 7: 1.2, 8: 3, 9: 3, 10: 3 }
const FADE_PER_HOUR = 1
const SIGN_ABOVE = 30
const SIGN_CHANCE = 0.05
const HERRING_BELOW = 25
const HERRING_TENSION = 65
const HERRING_CHANCE = 0.002
const HERRING_GAP_HOURS = 24 * 10
const STRIKE_AT = 85
const STRIKE_AFTER_HOURS = 6

export function initThreat(state) {
  state.threat = { prep: 0, peakHours: 0, signs: 0, herrings: 0 }
}

export function strikePrep(state) {
  return state.threat?.prep ?? 0
}

function adversaryRung(state, data) {
  const w = warningsFor(state, data)
  // An adversary that is not a great power (India, for Pakistan) is read from a
  // flashpoint: a war there is like an adversary at war, a volatile one like a blockade
  if (w?.hotspot) {
    const h = state.hotspots?.[w.hotspot]
    if (!h) return 1
    return h.war ? 8 : h.level >= 80 ? 7 : h.level >= 65 ? 6 : 1
  }
  return w?.from ? (state.rivals[w.from] ?? 1) : 1
}

function sign(state, data, log, rand, real) {
  const w = warningsFor(state, data)
  const unused = w.signs.filter((_, i) => !state.threat.used?.has(i))
  const pool = unused.length ? unused : w.signs
  const text = pool[Math.floor(rand() * pool.length)]
  state.threat.used ??= new Set()
  state.threat.used.add(w.signs.indexOf(text))
  if (state.threat.used.size >= w.signs.length) state.threat.used.clear()
  if (real) state.threat.signs += 1
  else state.threat.herrings += 1
  log({
    kind: 'alert',
    text,
    src: `Warning indicator · confidence ${rand() < 0.5 ? 'medium' : 'low'}`,
  })
}

// Called once per game hour
export function stepThreat(state, data, log, rand = Math.random) {
  if (!state.threat || !data.warnings?.[state.side]) return
  const t = state.threat
  const rung = adversaryRung(state, data)
  const build = BUILD_PER_HOUR[Math.min(rung, 10)] ?? 0
  t.prep = clamp(build ? t.prep + build : t.prep - FADE_PER_HOUR, 0, 100)

  if (t.prep > SIGN_ABOVE && rand() < SIGN_CHANCE)
    sign(state, data, log, rand, true)
  else if (
    t.prep < HERRING_BELOW &&
    state.tension >= HERRING_TENSION &&
    state.clock.minutes - (t.lastHerring ?? -Infinity) >
      HERRING_GAP_HOURS * 60 &&
    // An armed world sees more false alarms (arms.js)
    rand() < HERRING_CHANCE * (1 + 0.3 * worldArmed(state))
  ) {
    t.lastHerring = state.clock.minutes
    sign(state, data, log, rand, false)
  }

  // At the peak of preparation, the attack itself
  t.peakHours = t.prep >= STRIKE_AT ? t.peakHours + 1 : 0
  const warning = warningsFor(state, data).event
  if (
    t.peakHours >= STRIKE_AFTER_HOURS &&
    !state.card &&
    data.events[warning] &&
    !state.schedule.some((s) => s.id === warning)
  ) {
    t.peakHours = 0
    state.schedule.push({ id: warning, atMinutes: state.clock.minutes })
  }
}
