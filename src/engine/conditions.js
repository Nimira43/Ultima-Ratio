// Conditions and chances written in the data files.
//
// A `when` object:   { "tension": [min, max], "flags": [...], "notFlags": [...],
//                      "hotspots": { "kashmir": [min, max] },
//                      "strongmen": { "caucasus_head": [min, max] } }
//   ranges:          min inclusive, max exclusive; null means open-ended
//   strongmen:       his loyalty; an adrift strongman never matches
//
// A chance is one of:
//   0.65                                              a fixed probability
//   [{ "when": {...}, "chance": 0.3 }, { "chance": 0.04 }]   the first match wins
//   { "scaleTension": [30, 60], "min": 0.15, "max": 0.9 }    0 at 30, 1 at 60, clamped

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const inRange = (value, [min, max]) =>
  (min == null || value >= min) && (max == null || value < max)

export function matches(when, state) {
  if (!when) return true
  if (when.tension && !inRange(state.tension, when.tension)) return false
  if (
    when.standing &&
    (state.standing == null || !inRange(state.standing, when.standing))
  )
    return false
  for (const [id, range] of Object.entries(when.rivals ?? {})) {
    if (!inRange(state.rivals?.[id] ?? 0, range)) return false
  }
  for (const [id, range] of Object.entries(when.hotspots ?? {})) {
    const h = state.hotspots?.[id]
    if (!h || !inRange(h.level, range)) return false
  }
  for (const [id, range] of Object.entries(when.strongmen ?? {})) {
    const s = state.strongmen?.[id]
    if (!s || s.adrift || !inRange(s.loyalty, range)) return false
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
  // Scales with one of the player's own measures: will Washington listen
  // (standing), will the Commons vote with you (support)
  if (chance?.scale) {
    const { of, base = 0, perPoint = 0, max = 0.95 } = chance.scale
    return clamp(base + (state[of] ?? 0) * perPoint, 0, max)
  }
  // Rises with the adversary's hidden preparation for a strike (threat.js)
  if (chance?.threat) {
    const { base = 0, perPoint = 0, max = 0.9 } = chance.threat
    return clamp(base + (state.threat?.prep ?? 0) * perPoint, 0, max)
  }
  if (chance?.scaleTension) {
    const [from, to] = chance.scaleTension
    const raw = (state.tension - from) / (to - from)
    return clamp(raw, chance.min ?? 0, chance.max ?? 1)
  }
  return 0
}
