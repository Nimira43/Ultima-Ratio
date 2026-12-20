// The wider world: flashpoints between other countries, and the strongmen whose
// loyalty one of the big three has bought.
//
// Hotspots (hotspots.json) each have a level, 0–100. It drifts towards the hotspot's
// usual temperature, wanders a little, and creeps up when the whole world is tense.
// A hot flashpoint raises global tension; at "warAt" it boils over into a regional
// war that nobody in the big three started. A war burns down slowly towards
// "peaceAt", faster if events push it, and ends with a ceasefire when it gets there.
//
// Strongmen (strongmen.json) are fictional rulers tied to a patron by a bargain:
// money, protection or their personal survival in return for loyalty. Their loyalty is
// hidden. It drifts back to where it was, events move it, and a succession can knock
// it down at any time. Below "breakBelow" the bargain may snap: the strongman goes
// adrift, and the patron pays for it. An adrift strongman whose loyalty is rebuilt
// to "returnAbove" comes back.

import { applyEffects } from './effects.js'

export { BREAK_BELOW, RETURN_ABOVE }

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')

const HOTSPOT_DRIFT = 0.004 // share of the gap to the usual level, per hour
const WAR_DRIFT = 0.003
const BREAK_BELOW = 15
const BREAK_CHANCE_PER_HOUR = 0.02
const RETURN_ABOVE = 50
const STRONGMAN_DRIFT = 0.002
const SUCCESSION_HIT = 45

export function initWorld(state, data) {
  state.hotspots = {}
  for (const [id, h] of Object.entries(data.hotspots)) {
    state.hotspots[id] = { level: h.start, war: false }
  }
  state.strongmen = {}
  for (const s of data.strongmen) {
    state.strongmen[s.id] = {
      patron: s.patron,
      loyalty: s.loyalty,
      adrift: false,
    }
  }
}

// How much the world's flashpoints add to the tension everyone's posture implies
export function hotspotPressure(state, data) {
  let extra = 0
  for (const [id, h] of Object.entries(state.hotspots ?? {})) {
    const weight = data?.hotspots[id]?.pressure ?? 1
    extra += Math.max(0, h.level - 60) * 0.12 * weight
    if (h.war) extra += 5
  }
  return extra
}

export function hotspotWord(h) {
  if (h.war) return 'At war'
  if (h.level >= 70) return 'Volatile'
  if (h.level >= 45) return 'Tense'
  return 'Quiet'
}

export function loyaltyWord(s) {
  if (s.adrift) return 'Adrift'
  if (s.loyalty >= 60) return 'Solid'
  if (s.loyalty >= 35) return 'Uneasy'
  return 'Wavering'
}

// Weight multiplier for an event tied to a hotspot: hot places make more news
export function hotspotWeight(state, id) {
  const h = state.hotspots?.[id]
  if (!h) return 1
  return h.war ? 2.6 : 0.4 + h.level / 50
}

function boilOver(state, data, id, log) {
  const def = data.hotspots[id]
  const h = state.hotspots[id]
  // Some flashpoints (Taiwan) never become someone else's war: they stay
  // a crisis between the big powers themselves
  if (def.noWar) return
  if (!h.war && h.level >= def.warAt) {
    h.war = true
    state.flags.add(`war_${id}`)
    applyEffects(state, def.warEffects)
    log({ kind: 'alert critical', text: def.warText, src: def.name })
    if (def.warEvent && data.events[def.warEvent] && !state.card)
      state.schedule.push({ id: def.warEvent, atMinutes: state.clock.minutes })
  } else if (h.war && h.level < def.peaceAt) {
    h.war = false
    state.flags.delete(`war_${id}`)
    state.flags.add(`ceasefire_${id}`)
    applyEffects(state, { tension: -4 })
    log({ kind: 'ally good', text: def.peaceText, src: def.name })
  }
}

function strongmanTurns(state, data, def, log, rand) {
  const s = state.strongmen[def.id]
  const mine = s.patron === state.side || def.patron === state.side
  const texts = def.texts

  // A succession: illness, a coup, an assassination. The deal was with one man.
  if (!s.adrift && rand() < def.successionPerYear / 8760) {
    s.loyalty = clamp(s.loyalty - SUCCESSION_HIT, 0, 100)
    state.flags.add(`succession_${def.id}`)
    log({
      kind: mine ? 'ally warn' : 'rival',
      text: texts.succession,
      src: def.label,
    })
  }

  // Once the new man has settled in, the succession is over
  if (state.flags.has(`succession_${def.id}`) && s.loyalty >= def.loyalty - 5)
    state.flags.delete(`succession_${def.id}`)

  if (!s.adrift && s.loyalty < BREAK_BELOW && rand() < BREAK_CHANCE_PER_HOUR) {
    s.adrift = true
    s.patron = null
    state.flags.add(`adrift_${def.id}`)
    const patronName = data.powers[def.patron].name
    if (def.patron === state.side) {
      applyEffects(state, def.onLost)
      log({ kind: 'ally warn', text: texts.lost, src: def.label })
    } else {
      applyEffects(state, def.onRivalLost)
      log({
        kind: 'rival',
        text: fill(texts.rivalLost, { patron: patronName }),
        src: def.label,
      })
    }
  } else if (s.adrift && s.loyalty >= RETURN_ABOVE) {
    s.adrift = false
    s.patron = def.patron
    state.flags.delete(`adrift_${def.id}`)
    log({
      kind: def.patron === state.side ? 'ally good' : 'rival',
      text: fill(texts.returned, { patron: data.powers[def.patron].name }),
      src: def.label,
    })
  }
}

// Called once per game hour from the simulation
export function stepWorld(state, data, log, rand = Math.random) {
  const worldHeat = Math.max(0, state.tension - 50) * 0.002
  for (const [id, def] of Object.entries(data.hotspots)) {
    const h = state.hotspots[id]
    const target = h.war ? def.peaceAt - 8 : def.base
    const drift = h.war ? WAR_DRIFT : HOTSPOT_DRIFT
    h.level = clamp(
      h.level +
        (target - h.level) * drift +
        (rand() - 0.5) * def.noise +
        worldHeat,
      0,
      100,
    )
    boilOver(state, data, id, log)
  }

  for (const def of data.strongmen) {
    const s = state.strongmen[def.id]
    // A strongman cut loose settles at low loyalty until someone rebuilds the deal
    const target = s.adrift ? 20 : def.loyalty
    s.loyalty = clamp(
      s.loyalty + (target - s.loyalty) * STRONGMAN_DRIFT,
      0,
      100,
    )
    strongmanTurns(state, data, def, log, rand)
  }
}

// After effects are applied, a hotspot may have crossed a line
export function reviewWorld(state, data, log) {
  for (const id of Object.keys(data.hotspots ?? {}))
    boilOver(state, data, id, log)
}
