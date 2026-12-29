// The simulation layer. Runs once per game hour, between crisis cards:
//   tension     relaxes slowly towards a baseline set by everyone's posture
//   economy     drained by mobilisation (rung 5+), recovers when forces stand down
//   support     your home-front metric (public support, elite loyalty…): drifts towards a
//               target set by the economy, fear, and looking outmatched
//   allies      each ally's trust drifts back towards where it started; cohesion follows
//   rivals      raise or lower their posture according to their doctrine
//   endings     prolonged collapse at home or of the economy, or a lasting détente
//
// It also owns the player's posture actions. Each side plays by its own rules, from
// powers.json → rules: consensus needs, how fast forces move, what standing down costs.

import { applyEffects, recomputeCohesion } from './effects.js'
import { hotspotPressure, initWorld, stepWorld } from './world.js'
import { initThreat, stepThreat } from './threat.js'
import { initPatron, patronTick } from './patron.js'
import { initAlignment, stepAlignment } from './alignment.js'
import { initReputation, stepReputation } from './reputation.js'
import { initLeaders, stepLeaders, characterOf } from './leaders.js'
import { initArms, stepArms, deterrence } from './arms.js'
import { initRealign, stepRealign } from './realign.js'

// Nuclear rungs (8+) come only through crisis decisions
export const MANUAL_MAX_RUNG = 7

const MOOD = { strained: 45, breaking: 25, recovered: 55 }
const SUPPORT_FLOOR = 20
const SUPPORT_FLOOR_HOURS = 72
const ECONOMY_FLOOR = 20
// Lasting détente: for this many days, tension below this, nobody above rung 2, and a
// peace you can sustain at home and with your allies
const DETENTE_TENSION = 20
const DETENTE_DAYS = 30
const DETENTE_MIN_SUPPORT = 40
const DETENTE_MIN_COHESION = 55

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')

export { rulesFor } from './rules.js'
import { rulesFor } from './rules.js'
export const textsFor = (state, data) => data.reactions.sides[state.side]
// What the player calls another power: to a British Prime Minister, "NATO" is the United States
export const powerName = (state, data, id) =>
  rulesFor(state, data).rivalNames?.[id] ?? data.powers[id].name

// ---------- setup ----------

// Middle powers (powers.json "middle": true) are only ever played, never rivals
export const rivalIds = (data, side) =>
  Object.keys(data.powers).filter(
    (id) => id !== side && !data.powers[id].middle,
  )

export function initSim(state, data) {
  const rules = rulesFor(state, data)
  // A middle power shares its patron's alliance ("alliesBloc"), minus itself
  const bloc = rules.alliesBloc ?? state.side
  state.allies = {}
  for (const a of data.allies) {
    if (a.bloc !== bloc || a.id === rules.selfAlly) continue
    state.allies[a.id] = {
      name: a.name,
      stance: a.stance,
      tie: a.tie,
      weight: a.weight ?? 1,
      trust: a.trust,
      base: a.trust,
      mood:
        a.trust < MOOD.breaking
          ? 'breaking'
          : a.trust < MOOD.strained
            ? 'strained'
            : 'steady',
    }
  }
  recomputeCohesion(state)
  // Standing with your patron: hidden, shown as a word
  if (rules.patron) state.standing = rules.standingStart ?? 60
  if (data.hotspots) initWorld(state, data)
  initThreat(state)
  initPatron(state, data)
  initAlignment(state, data)
  initReputation(state, data)
  initLeaders(state)
  initArms(state, data)
  initRealign(state, data)
  state.posture = { pending: null, raiseReadyAt: 0 }
  state.home = {
    lowSupportHours: 0,
    lowSupportWarned: false,
    economyWarned: false,
    calmHours: 0,
  }
  state.simMinutes = 0
}

// ---------- the hourly step ----------

export function tensionBaseline(state, data) {
  const rivals = Object.values(state.rivals).reduce(
    (sum, rung) => sum + (rung - 1),
    0,
  )
  return clamp(
    10 + 4 * (state.rung - 1) + 3 * rivals + hotspotPressure(state, data),
    0,
    95,
  )
}

function supportTarget(state, data) {
  const start = data.powers[state.side].start.support
  // Looking outmatched: every rung a rival stands above you, beyond the first
  // (a middle power is not outmatched by its own patron)
  const patron = rulesFor(state, data).patron
  const others = Object.entries(state.rivals)
    .filter(([id]) => id !== patron)
    .map(([, rung]) => rung)
  const gap = Math.max(0, Math.max(...others) - state.rung - 1)
  return clamp(
    start +
      (state.economy - 100) * 0.4 -
      Math.max(0, state.tension - 55) * 0.35 -
      gap * rulesFor(state, data).weaknessPenalty +
      // For some middle powers, power at home rests on the patron's favour
      // (rules.homeFromStanding): Moscow's displeasure loosens the security services
      ((state.standing ?? 50) - 50) *
        (rulesFor(state, data).homeFromStanding ?? 0),
    0,
    100,
  )
}

// Messages when an ally's mood changes. Moods have some hysteresis so an ally
// hovering around a threshold does not flicker. Only member allies speak up.
const MOOD_RANK = { steady: 0, strained: 1, breaking: 2 }

function moodFor(ally) {
  if (ally.trust < MOOD.breaking) return 'breaking'
  if (ally.trust < MOOD.strained) {
    return ally.mood === 'breaking' && ally.trust < MOOD.breaking + 5
      ? 'breaking'
      : 'strained'
  }
  if (ally.trust >= MOOD.recovered) return 'steady'
  return ally.mood === 'steady' ? 'steady' : 'strained'
}

export function reviewAllies(state, data, log) {
  const texts = textsFor(state, data).allies
  for (const ally of Object.values(state.allies)) {
    const mood = moodFor(ally)
    if (mood === ally.mood) continue
    if (ally.tie === 'member') {
      if (MOOD_RANK[mood] > MOOD_RANK[ally.mood]) {
        log({
          kind: 'ally warn',
          text: fill(texts[mood][ally.stance], ally),
          src: ally.name,
        })
      } else if (mood === 'steady') {
        log({
          kind: 'ally good',
          text: fill(texts.recovered, ally),
          src: ally.name,
        })
      }
    }
    ally.mood = mood
  }
}

function rivalsAct(state, data, log, rand) {
  // A defeated incumbent is a lame duck: rivals test them more readily
  const boldness = state.calendar?.lameDuck ? 1.6 : 1
  for (const [id, rung] of Object.entries(state.rivals)) {
    const power = data.powers[id]
    const d = power.doctrine
    // A middle power's patron answers its adversaries, not its own ally
    const patron = id === rulesFor(state, data).patron
    const facing = patron
      ? Math.max(
          ...Object.entries(state.rivals)
            .filter(([o]) => o !== id)
            .map(([, r]) => r),
        )
      : // ...and in a middle-power game, the adversaries answer the patron too
        Math.max(state.rung, state.rivals[rulesFor(state, data).patron] ?? 0)
    const threatened = facing > rung && state.tension >= d.escalateAbove
    const alarmed = state.tension >= d.panicAbove
    if ((threatened || alarmed) && rung < d.maxAiRung) {
      if (
        rand() <
        d.escalateChance *
          boldness *
          characterOf(state, id).escalate *
          // ...and hesitates against a side that has out-built it (arms.js)
          (patron ? 1 : deterrence(state, id, state.arms?.mine))
      ) {
        state.rivals[id] = rung + 1
        applyEffects(state, { tension: 3 })
        log({
          kind: 'rival',
          text: fill(data.reactions.rivals.escalate, {
            name: powerName(state, data, id),
            rung: data.rungs[rung],
          }),
        })
      }
    } else if (
      state.tension < d.deescalateBelow &&
      rung > 1 &&
      (rung > facing || state.tension < d.deescalateBelow - 10)
    ) {
      if (rand() < d.deescalateChance * characterOf(state, id).deescalate) {
        state.rivals[id] = rung - 1
        applyEffects(state, { tension: -2 })
        log({
          kind: 'rival',
          text: fill(data.reactions.rivals.deescalate, {
            name: powerName(state, data, id),
            rung: data.rungs[rung - 2],
          }),
        })
      }
    }
  }
}

function finishStandDown(state, data, log) {
  const pending = state.posture.pending
  if (!pending || state.simMinutes < pending.doneAt) return
  const texts = textsFor(state, data).posture
  state.posture.pending = null
  if (pending.cancelled || state.rung <= 1) {
    log({ kind: 'system', text: texts.standDownCancelled })
    return
  }
  const rules = rulesFor(state, data).posture
  const newRung = state.rung - 1
  const outmatched = Math.max(...Object.values(state.rivals)) > newRung
  state.rung = newRung
  applyEffects(state, {
    tension: -4,
    support: -(outmatched ? rules.outmatchedCost : rules.standDownCost),
    alliesByStance: { firm: -3, cautious: 3, independent: 2 },
  })
  log({
    kind: 'posture',
    text: fill(texts.standDownDone, { rung: data.rungs[newRung - 1] }),
  })
}

// Returns an ending id when the step ends the game, otherwise null
export function stepHour(state, data, log, rand = Math.random) {
  state.simMinutes += 60
  const texts = textsFor(state, data).home

  // Tension relaxes towards what everyone's posture implies (about 9% of the gap a day)
  const baseline = tensionBaseline(state, data)
  state.tension = clamp(
    state.tension + (baseline - state.tension) * 0.004,
    0,
    100,
  )

  // Economy: mobilisation costs money; peace slowly repairs it
  // A trading superpower also bleeds when the world is merely tense: orders,
  // investment and shipping dry up (rules.tradeExposure, China only for now)
  const exposure = rulesFor(state, data).tradeExposure ?? 0
  const drain =
    Math.max(0, state.rung - 4) * 0.05 +
    Math.max(0, state.tension - 35) * exposure
  if (drain) state.economy = clamp(state.economy - drain, 0, 100)
  else state.economy = clamp(state.economy + 0.02, 0, 100)

  // The home front drifts towards its target (about 21% of the gap a day)
  state.support = clamp(
    state.support + (supportTarget(state, data) - state.support) * 0.01,
    0,
    100,
  )

  // Standing with a patron follows whether you stand with it: lagging far behind
  // its posture in a crisis costs you; matching it earns you a hearing
  const rules = rulesFor(state, data)
  if (rules.patron) {
    const gap = state.rung - (state.rivals[rules.patron] ?? 1)
    const target = clamp(
      55 + 6 * Math.min(gap, 1) + 4 * Math.min(0, gap + 1),
      15,
      75,
    )
    state.standing = clamp(
      state.standing + (target - state.standing) * 0.006,
      0,
      100,
    )
  }

  // Ally trust drifts back towards where each ally started
  for (const ally of Object.values(state.allies))
    ally.trust += (ally.base - ally.trust) * 0.003
  recomputeCohesion(state)

  rivalsAct(state, data, log, rand)
  stepThreat(state, data, log, rand)
  patronTick(state, data, log, rand)
  stepAlignment(state, data, log, rand)
  stepReputation(state, data, log)
  stepLeaders(state, data, log, rand)
  stepArms(state, data, log, rand)
  stepRealign(state, data, log, rand)
  if (state.hotspots) stepWorld(state, data, log, rand)
  finishStandDown(state, data, log)
  reviewAllies(state, data, log)

  // Home front
  const home = state.home
  if (state.support < SUPPORT_FLOOR) {
    home.lowSupportHours += 1
    if (!home.lowSupportWarned) {
      home.lowSupportWarned = true
      log({ kind: 'ally warn', text: texts.lowSupport })
    }
  } else {
    home.lowSupportHours = 0
    if (home.lowSupportWarned && state.support > SUPPORT_FLOOR + 10) {
      home.lowSupportWarned = false
      log({ kind: 'ally good', text: texts.supportRecovered })
    }
  }
  if (!home.economyWarned && state.economy < 60) {
    home.economyWarned = true
    log({ kind: 'ally warn', text: texts.economyStrain })
  }

  const calm =
    state.tension < DETENTE_TENSION &&
    state.rung <= 2 &&
    Object.values(state.rivals).every((r) => r <= 2) &&
    state.support >= DETENTE_MIN_SUPPORT &&
    state.cohesion >= DETENTE_MIN_COHESION &&
    // No lasting peace while a flashpoint burns or is about to
    Object.values(state.hotspots ?? {}).every((h) => !h.war && h.level < 70)
  home.calmHours = calm ? home.calmHours + 1 : 0

  state.peakTension = Math.max(state.peakTension, state.tension)
  if (home.calmHours >= DETENTE_DAYS * 24) return 'detente_lasting'
  if (home.lowSupportHours >= SUPPORT_FLOOR_HOURS)
    return rulesFor(state, data).collapseEnding
  if (state.economy < ECONOMY_FLOOR) return 'economic_collapse'
  return null
}

// Letting a card's timer run out is a decision too, and it is seen as one
// It costs you at home and with allies, and rivals probe more (director pressure)
export function applyIndecision(state, data, log, def = state.card?.def) {
  // Leaving a slow, low-stakes card to its default costs half as much
  const base = rulesFor(state, data).indecision
  const scale = def?.band === 'rising' || def?.band === 'calm' ? 0.5 : 1
  const effects = scale === 1 ? base : scaleEffects(base, scale)
  applyEffects(state, effects)
  if (state.director) state.director.pressure += 1
  log({ kind: 'ally warn', text: textsFor(state, data).home.indecision })
  reviewAllies(state, data, log)
}

function scaleEffects(effects, k) {
  const out = {}
  for (const [key, v] of Object.entries(effects ?? {})) {
    if (typeof v === 'number') out[key] = v * k
    else if (v && typeof v === 'object')
      out[key] = Object.fromEntries(
        Object.entries(v).map(([a, b]) => [
          a,
          typeof b === 'number' ? b * k : b,
        ]),
      )
    else out[key] = v
  }
  return out
}

// ---------- posture actions ----------

export function consensusNeeded(state, data, rung) {
  return rulesFor(state, data).posture.consensus?.[rung] ?? null
}

export function raiseStatus(state) {
  if (state.posture.pending)
    return { ok: false, reason: 'A stand-down is in progress' }
  if (state.rung >= MANUAL_MAX_RUNG)
    return {
      ok: false,
      reason: 'Higher rungs come only through crisis decisions',
    }
  if (state.simMinutes < state.posture.raiseReadyAt) {
    const hours = Math.ceil(
      (state.posture.raiseReadyAt - state.simMinutes) / 60,
    )
    return { ok: false, reason: `Forces still moving: ${hours} h` }
  }
  return { ok: true }
}

export function standDownStatus(state) {
  if (state.posture.pending) {
    const hours = Math.ceil(
      (state.posture.pending.doneAt - state.simMinutes) / 60,
    )
    return {
      ok: false,
      reason: `Standing down: ${Math.max(hours, 0)} h left`,
      pending: true,
    }
  }
  if (state.rung <= 1)
    return { ok: false, reason: 'Already at the lowest rung' }
  return { ok: true }
}

export function raisePosture(state, data, log) {
  if (!raiseStatus(state).ok) return false
  const rules = rulesFor(state, data).posture
  const texts = textsFor(state, data).posture
  const newRung = state.rung + 1

  const needed = consensusNeeded(state, data, newRung)
  if (needed && state.cohesion < needed) {
    const opposed = Object.values(state.allies)
      .filter((a) => a.tie === 'member' && a.trust < needed)
      .sort((a, b) => b.weight - a.weight || a.trust - b.trust)
      .slice(0, 3)
      .map((a) => a.name)
    log({
      kind: 'ally warn',
      text: fill(texts.blocked, {
        list: opposed.join(', ') || 'several members',
      }),
    })
    // Lobbying allies takes as long as moving forces would have
    state.posture.raiseReadyAt =
      state.simMinutes + rules.raiseCooldownHours * 60
    return false
  }

  state.rung = newRung
  state.posture.raiseReadyAt = state.simMinutes + rules.raiseCooldownHours * 60
  applyEffects(state, {
    tension: 3 + newRung,
    support: newRung <= 4 ? 2 : -1,
    // The higher you climb, the more cautious and independent allies balk
    alliesByStance: {
      firm: 2,
      cautious: -newRung,
      independent: -(newRung + 2),
    },
  })
  log({
    kind: 'posture',
    text: fill(texts.raise, { rung: data.rungs[newRung - 1] }),
  })
  reviewAllies(state, data, log)
  return true
}

export function standDown(state, data, log) {
  if (!standDownStatus(state).ok) return false
  const hours = rulesFor(state, data).posture.standDownHours
  state.posture.pending = { doneAt: state.simMinutes + hours * 60 }
  log({
    kind: 'posture',
    text: fill(textsFor(state, data).posture.standDownStart, { hours }),
  })
  return true
}

// Standing with a middle power's patron, as the panel shows it
export function standingWord(standing) {
  if (standing >= 75) return 'Close'
  if (standing >= 55) return 'Valued'
  if (standing >= 35) return 'Cooling'
  return 'Sidelined'
}
