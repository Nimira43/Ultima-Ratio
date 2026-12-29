import { changeLean, trustMoved } from './alignment.js'
import { changeReputation } from './reputation.js'
import { playerArms, armsTalks } from './arms.js'
import { realignEffect } from './realign.js'

// Applies effect objects from the data files to the game state.
//
// effects: {
//   "tension": 5, "support": -3, "economy": -10        deltas, clamped to 0–100
//   "cohesion": 2                                      every ally on your side gains (or loses) trust
//   "allies": { "sweden": 6 }                          one ally's trust
//   "alliesByStance": { "firm": 3, "cautious": -3 }    every ally on your side with that stance
//   "rung": 4                                          raise your escalation rung to at least 4
//   "rivals": { "russia": 4 }                          raise a rival's rung to at least 4
//   "hotspots": { "kashmir": 12 }                      a flashpoint's level (hotspots.json)
//   "strongmen": { "caucasus_head": -20 }              a strongman's loyalty to his patron
// }
//
// Alliance cohesion itself is never set directly: it is the weighted average trust
// of your side's member allies, recomputed whenever trust changes.
//
// An outcome is { "text", "effects"?, "setFlags"?, "ending"? }. Items that depend on the
// hidden truth carry "ifTrue" and "ifFalse" outcomes instead of a single "outcome".

export const DELTA_KEYS = ['tension', 'support', 'economy']
export const STANCES = ['firm', 'cautious', 'independent']
export const EFFECT_KEYS = [
  ...DELTA_KEYS,
  'cohesion',
  'allies',
  'alliesByStance',
  'rung',
  'rivals',
  'hotspots',
  'strongmen',
  'standing',
  'lean',
  'reputation',
  'reputationOf',
  'arms',
  'armsTalks',
  'realign',
]

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function recomputeCohesion(state) {
  let total = 0
  let weight = 0
  for (const ally of Object.values(state.allies)) {
    if (ally.tie !== 'member') continue
    total += ally.trust * ally.weight
    weight += ally.weight
  }
  state.cohesion = weight ? total / weight : 0
}

export function changeTrust(state, id, delta) {
  const ally = state.allies[id]
  if (!ally) return
  ally.trust = clamp(ally.trust + delta, 0, 100)
  trustMoved(state, id, delta)
}

export function applyEffects(state, effects) {
  if (!effects) return
  for (const key of DELTA_KEYS) {
    if (key in effects) state[key] = clamp(state[key] + effects[key], 0, 100)
  }
  state.peakTension = Math.max(state.peakTension, state.tension)

  if (effects.cohesion) {
    for (const id of Object.keys(state.allies))
      changeTrust(state, id, effects.cohesion)
  }
  for (const [id, delta] of Object.entries(effects.allies ?? {}))
    changeTrust(state, id, delta)
  for (const [stance, delta] of Object.entries(effects.alliesByStance ?? {})) {
    for (const [id, ally] of Object.entries(state.allies)) {
      if (ally.stance === stance) changeTrust(state, id, delta)
    }
  }
  recomputeCohesion(state)

  if (effects.rung && effects.rung > state.rung) {
    state.rung = effects.rung
    // Events have overtaken any stand-down in progress
    if (state.posture?.pending)
      state.posture.pending = { ...state.posture.pending, cancelled: true }
  }
  // { "arms": "start" | "halt" }: your own programme; { "armsTalks": "russia" }: a freeze
  if (effects.arms) playerArms(state, effects.arms)
  // { "realign": "nato" }: the next step towards a new patron; "abort" abandons it
  if (effects.realign) realignEffect(state, effects.realign)
  if (effects.armsTalks) armsTalks(state, effects.armsTalks)
  // { "reputation": -4 }: yours; { "reputationOf": { "russia": -6 } }: another power's
  if (effects.reputation)
    changeReputation(state, state.side, effects.reputation)
  for (const [power, delta] of Object.entries(effects.reputationOf ?? {}))
    changeReputation(state, power, delta)
  // { "lean": { "kazakhstan": { "china": 8 } } }: push a country's leaning
  for (const [id, pulls] of Object.entries(effects.lean ?? {})) {
    for (const [power, delta] of Object.entries(pulls))
      changeLean(state, id, power, delta)
  }
  if (effects.standing && state.standing != null)
    state.standing = clamp(state.standing + effects.standing, 0, 100)
  for (const [id, delta] of Object.entries(effects.hotspots ?? {})) {
    const h = state.hotspots?.[id]
    if (h) h.level = clamp(h.level + delta, 0, 100)
  }
  for (const [id, delta] of Object.entries(effects.strongmen ?? {})) {
    const s = state.strongmen?.[id]
    if (s) s.loyalty = clamp(s.loyalty + delta, 0, 100)
  }
  for (const [who, rung] of Object.entries(effects.rivals ?? {})) {
    if (who in state.rivals)
      state.rivals[who] = Math.max(state.rivals[who], rung)
  }
}

export function outcomeFor(item, truth) {
  return item.outcome ?? (truth ? item.ifTrue : item.ifFalse)
}

export function applyOutcome(state, outcome) {
  applyEffects(state, outcome.effects)
  for (const flag of outcome.setFlags ?? []) state.flags.add(flag)
}
