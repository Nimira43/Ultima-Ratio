// Shared events: one crisis, seen differently from each capital.
//
// An event may carry "variants": { "nato": {...}, "russia": {...} }. Each variant
// replaces any of the keys below for that side; everything else (id, region,
// hotspot, map view…) is shared. An event with variants is only played by the sides
// it has a variant for. Events without variants are used as they are.

export const VARIANT_KEYS = [
  'title',
  'regionLabel',
  'band',
  'deadlineMinutes',
  'briefing',
  'source',
  'confidence',
  'truthChance',
  'mapView',
  'mapOverlay',
  'infoActions',
  'options',
  'defaultOption',
  'defaultNote',
  'timeoutNote',
  'after',
  'conditions',
  'weight',
]

// The event as one side sees it, or null if that side never sees it
export function resolveEvent(def, side) {
  if (!def.variants) {
    if (def.audience && !def.audience.includes(side)) return null
    return def
  }
  const variant = def.variants[side]
  if (!variant) return null
  const { variants, ...shared } = def
  return { ...shared, ...variant, audience: [side] }
}

export function eventsForSide(events, side) {
  const out = {}
  for (const [id, def] of Object.entries(events)) {
    const resolved = resolveEvent(def, side)
    if (resolved) out[id] = resolved
  }
  return out
}
