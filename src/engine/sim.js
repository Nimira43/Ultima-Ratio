// The simulation layer. Runs once per game hour, between crisis cards:
//   tension     relaxes slowly towards a baseline set by everyone's posture
//   economy     drained by mobilisation (rung 5+), recovers when forces stand down
//   support     drifts towards a target set by the economy and fear
//   allies      each ally's trust drifts back towards where it started; cohesion follows
//   rivals      raise or lower their posture according to their doctrine
//   endings     prolonged collapse of support or the economy ends the game
//
// It also owns the player's posture actions: raising readiness and standing down.

import { applyEffects, recomputeCohesion } from './effects.js'

export const POSTURE = {
  manualMax: 7, // nuclear rungs come only through crisis decisions
  // Raising to rung 5 or above needs allies' consent: the alliance cohesion each rung requires
  consensus: { 5: 55, 6: 62, 7: 70 },
  standDownHours: 12,
  raiseCooldownHours: 6,
}

const MOOD = { strained: 45, breaking: 25, recovered: 55 }
const SUPPORT_FLOOR = 20
const SUPPORT_FLOOR_HOURS = 72
const ECONOMY_FLOOR = 20

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')

// ---------- setup ----------

export function initSim(state, data) {
  state.allies = {}
  for (const a of data.allies) {
    if (a.bloc !== state.side) continue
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
  state.posture = { pending: null, raiseReadyAt: 0 }
  state.home = {
    lowSupportHours: 0,
    lowSupportWarned: false,
    economyWarned: false,
  }
  state.simMinutes = 0
}

// ---------- the hourly step ----------

export function tensionBaseline(state) {
  const rivals = Object.values(state.rivals).reduce(
    (sum, rung) => sum + (rung - 1),
    0,
  )
  return clamp(10 + 4 * (state.rung - 1) + 3 * rivals, 0, 95)
}

function supportTarget(state, data) {
  const start = data.powers[state.side].start.support
  return clamp(
    start +
      (state.economy - 100) * 0.4 -
      Math.max(0, state.tension - 55) * 0.35,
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
  const texts = data.reactions.allies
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
  for (const [id, rung] of Object.entries(state.rivals)) {
    const power = data.powers[id]
    const d = power.doctrine
    const threatened = state.rung > rung && state.tension >= d.escalateAbove
    const alarmed = state.tension >= d.panicAbove
    if ((threatened || alarmed) && rung < d.maxAiRung) {
      if (rand() < d.escalateChance) {
        state.rivals[id] = rung + 1
        applyEffects(state, { tension: 3 })
        log({
          kind: 'rival',
          text: fill(data.reactions.rivals.escalate, {
            name: power.name,
            rung: data.rungs[rung],
          }),
        })
      }
    } else if (
      state.tension < d.deescalateBelow &&
      rung > 1 &&
      (rung > state.rung || state.tension < d.deescalateBelow - 10)
    ) {
      if (rand() < d.deescalateChance) {
        state.rivals[id] = rung - 1
        applyEffects(state, { tension: -2 })
        log({
          kind: 'rival',
          text: fill(data.reactions.rivals.deescalate, {
            name: power.name,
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
  state.posture.pending = null
  if (pending.cancelled || state.rung <= 1) {
    log({ kind: 'system', text: data.reactions.posture.standDownCancelled })
    return
  }
  const newRung = state.rung - 1
  const outmatched = Math.max(...Object.values(state.rivals)) > newRung
  state.rung = newRung
  applyEffects(state, {
    tension: -4,
    support: outmatched ? -6 : -2,
    alliesByStance: { firm: -3, cautious: 3, independent: 2 },
  })
  log({
    kind: 'posture',
    text: fill(data.reactions.posture.standDownDone, {
      rung: data.rungs[newRung - 1],
    }),
  })
}

// Returns an ending id when the step ends the game, otherwise null
export function stepHour(state, data, log, rand = Math.random) {
  state.simMinutes += 60

  // Tension relaxes towards what everyone's posture implies (about 9% of the gap a day)
  const baseline = tensionBaseline(state)
  state.tension = clamp(
    state.tension + (baseline - state.tension) * 0.004,
    0,
    100,
  )

  // Economy: mobilisation costs money; peace slowly repairs it
  const drain = Math.max(0, state.rung - 4) * 0.05
  if (drain) state.economy = clamp(state.economy - drain, 0, 100)
  else state.economy = clamp(state.economy + 0.02, 0, 100)

  // Public support drifts towards its target (about 21% of the gap a day)
  state.support = clamp(
    state.support + (supportTarget(state, data) - state.support) * 0.01,
    0,
    100,
  )

  // Ally trust drifts back towards where each ally started
  for (const ally of Object.values(state.allies))
    ally.trust += (ally.base - ally.trust) * 0.003
  recomputeCohesion(state)

  rivalsAct(state, data, log, rand)
  finishStandDown(state, data, log)
  reviewAllies(state, data, log)

  // Home front
  const home = state.home
  if (state.support < SUPPORT_FLOOR) {
    home.lowSupportHours += 1
    if (!home.lowSupportWarned) {
      home.lowSupportWarned = true
      log({ kind: 'ally warn', text: data.reactions.home.lowSupport })
    }
  } else {
    home.lowSupportHours = 0
    if (home.lowSupportWarned && state.support > SUPPORT_FLOOR + 10) {
      home.lowSupportWarned = false
      log({ kind: 'ally good', text: data.reactions.home.supportRecovered })
    }
  }
  if (!home.economyWarned && state.economy < 60) {
    home.economyWarned = true
    log({ kind: 'ally warn', text: data.reactions.home.economyStrain })
  }

  state.peakTension = Math.max(state.peakTension, state.tension)
  if (home.lowSupportHours >= SUPPORT_FLOOR_HOURS) return 'removed_from_power'
  if (state.economy < ECONOMY_FLOOR) return 'economic_collapse'
  return null
}

// ---------- posture actions ----------

export function raiseStatus(state) {
  if (state.posture.pending)
    return { ok: false, reason: 'A stand-down is in progress' }
  if (state.rung >= POSTURE.manualMax)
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
  const newRung = state.rung + 1

  const needed = POSTURE.consensus[newRung]
  if (needed && state.cohesion < needed) {
    const opposed = Object.values(state.allies)
      .filter((a) => a.tie === 'member' && a.trust < needed)
      .sort((a, b) => b.weight - a.weight || a.trust - b.trust)
      .slice(0, 3)
      .map((a) => a.name)
    log({
      kind: 'ally warn',
      text: fill(data.reactions.posture.blocked, {
        list: opposed.join(', ') || 'several members',
      }),
    })
    // Lobbying the alliance takes as long as moving forces would have
    state.posture.raiseReadyAt =
      state.simMinutes + POSTURE.raiseCooldownHours * 60
    return false
  }

  state.rung = newRung
  state.posture.raiseReadyAt =
    state.simMinutes + POSTURE.raiseCooldownHours * 60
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
    text: fill(data.reactions.posture.raise, { rung: data.rungs[newRung - 1] }),
  })
  reviewAllies(state, data, log)
  return true
}

export function standDown(state, data, log) {
  if (!standDownStatus(state).ok) return false
  state.posture.pending = {
    doneAt: state.simMinutes + POSTURE.standDownHours * 60,
  }
  log({
    kind: 'posture',
    text: fill(data.reactions.posture.standDownStart, {
      hours: POSTURE.standDownHours,
    }),
  })
  return true
}
