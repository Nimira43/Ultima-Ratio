// Applies effect objects from the data files to the game state.
//
// effects: {
//   "tension": 5, "support": -3, "cohesion": 2, "economy": -10,   deltas, clamped to 0–100
//   "rung": 4,                                                    raise the player's rung to at least 4
//   "rivals": { "russia": 4 }                                     raise a rival's assessed rung
// }
//
// An outcome is { "text", "effects"?, "setFlags"?, "ending"? }. Items that depend on the
// hidden truth carry "ifTrue" and "ifFalse" outcomes instead of a single "outcome".

export const DELTA_KEYS = ['tension', 'support', 'cohesion', 'economy']
export const EFFECT_KEYS = [...DELTA_KEYS, 'rung', 'rivals']

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function applyEffects(state, effects) {
  if (!effects) return
  for (const key of DELTA_KEYS) {
    if (key in effects) state[key] = clamp(state[key] + effects[key], 0, 100)
  }
  state.peakTension = Math.max(state.peakTension, state.tension)
  if (effects.rung) state.rung = Math.max(state.rung, effects.rung)
  for (const [who, rung] of Object.entries(effects.rivals ?? {})) {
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
