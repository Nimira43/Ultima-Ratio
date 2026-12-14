// Conditions and chances written in the data files.
//
// A `when` object:   { "tension": [min, max], "flags": [...], "notFlags": [...] }
//   tension range:   min inclusive, max exclusive; null means open-ended
//
// A chance is one of:
//   0.65                                              a fixed probability
//   [{ "when": {...}, "chance": 0.3 }, { "chance": 0.04 }]   the first match wins
//   { "scaleTension": [30, 60], "min": 0.15, "max": 0.9 }    0 at 30, 1 at 60, clamped

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export function matches(when, state) {
  if (!when) return true
  if (when.tension) {
    const [min, max] = when.tension
    if (min != null && state.tension < min) return false
    if (max != null && state.tension >= max) return false
  }
  if (when.flags?.some((f) => !state.flags.has(f))) return false
  if (when.notFlags?.some((f) => state.flags.has(f))) return false
  return true
}

// First entry whose `when` matches; an entry without `when` always matches
export function pick(entries, state) {
  return entries.find((e) => matches(e.when, state)) ?? null
}

export function resolveChance(chance, state) {
  if (typeof chance === 'number') return chance
  if (Array.isArray(chance)) return pick(chance, state)?.chance ?? 0
  if (chance?.scaleTension) {
    const [from, to] = chance.scaleTension
    const raw = (state.tension - from) / (to - from)
    return clamp(raw, chance.min ?? 0, chance.max ?? 1)
  }
  return 0
}
