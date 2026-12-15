// Checks every data file when the game starts in dev mode, so a typo shows up
// as a clear message instead of a broken card halfway through a game.

import { BANDS } from '../clock.js'
import { EFFECT_KEYS, STANCES } from './effects.js'

const EVENT_KEYS = [
  'id',
  'title',
  'region',
  'regionLabel',
  'audience',
  'band',
  'deadlineMinutes',
  'briefing',
  'source',
  'confidence',
  'truthChance',
  'mapOverlay',
  'mapView',
  'infoActions',
  'options',
  'defaultOption',
  'defaultNote',
  'timeoutNote',
  'after',
  'conditions',
  'weight',
  '$schema',
]
const OUTCOME_KEYS = ['text', 'effects', 'setFlags', 'ending']
const MAP_OVERLAYS = ['submarine-contact', 'launch-tracks']

export function validate(data) {
  const errors = [...data.duplicates]
  const warnings = []
  const setFlags = new Set()
  const usedFlags = []

  const powerIds = Object.keys(data.powers)
  const allyIds = new Set(data.allies.map((a) => a.id))
  const rungCount = data.rungs.length

  const isText = (v) => typeof v === 'string' && v.trim() !== ''
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

  function checkWhen(when, where) {
    if (!when) return
    if (when.tension) {
      const ok =
        Array.isArray(when.tension) &&
        when.tension.length === 2 &&
        when.tension.every((v) => v === null || isNum(v))
      if (!ok)
        errors.push(
          `${where}: "tension" must be [min, max], using null for open ends`,
        )
    }
    for (const key of ['flags', 'notFlags']) {
      for (const f of when[key] ?? []) usedFlags.push({ flag: f, where })
    }
  }

  function checkChance(chance, where) {
    if (isNum(chance)) {
      if (chance < 0 || chance > 1)
        errors.push(`${where}: chance ${chance} is outside 0–1`)
      return
    }
    if (Array.isArray(chance)) {
      chance.forEach((c, i) => {
        if (!isNum(c.chance))
          errors.push(`${where}[${i}]: missing a numeric "chance"`)
        checkWhen(c.when, `${where}[${i}]`)
      })
      if (chance.length && chance.at(-1).when) {
        warnings.push(
          `${where}: the last entry has a "when"; add a fallback entry without one`,
        )
      }
      return
    }
    if (chance?.scaleTension) return
    errors.push(
      `${where}: chance must be a number, a list of { when, chance }, or { scaleTension }`,
    )
  }

  function checkEffects(effects, where) {
    if (!effects) return
    for (const [key, value] of Object.entries(effects)) {
      if (!EFFECT_KEYS.includes(key)) {
        errors.push(
          `${where}: unknown effect "${key}" (expected one of ${EFFECT_KEYS.join(', ')})`,
        )
      } else if (key === 'rivals') {
        for (const [who, rung] of Object.entries(value)) {
          if (!powerIds.includes(who))
            errors.push(`${where}: unknown rival "${who}"`)
          if (!isNum(rung) || rung < 1 || rung > rungCount)
            errors.push(`${where}: rival rung must be 1–${rungCount}`)
        }
      } else if (key === 'allies') {
        for (const [id, delta] of Object.entries(value)) {
          if (!allyIds.has(id))
            errors.push(`${where}: unknown ally "${id}" (see allies.json)`)
          if (!isNum(delta))
            errors.push(`${where}: ally "${id}" change must be a number`)
        }
      } else if (key === 'alliesByStance') {
        for (const [stance, delta] of Object.entries(value)) {
          if (!STANCES.includes(stance))
            errors.push(
              `${where}: stance "${stance}" must be one of ${STANCES.join(', ')}`,
            )
          if (!isNum(delta))
            errors.push(`${where}: stance "${stance}" change must be a number`)
        }
      } else if (key === 'rung') {
        if (!isNum(value) || value < 1 || value > rungCount)
          errors.push(`${where}: rung must be 1–${rungCount}`)
      } else if (!isNum(value)) {
        errors.push(`${where}: effect "${key}" must be a number`)
      }
    }
  }

  function checkOutcome(outcome, where, { endingAllowed }) {
    if (!outcome) {
      errors.push(`${where}: missing`)
      return
    }
    for (const key of Object.keys(outcome)) {
      if (!OUTCOME_KEYS.includes(key))
        errors.push(`${where}: unknown key "${key}"`)
    }
    if (!isText(outcome.text)) errors.push(`${where}: missing "text"`)
    checkEffects(outcome.effects, where)
    for (const f of outcome.setFlags ?? []) setFlags.add(f)
    if (outcome.ending) {
      if (!endingAllowed)
        errors.push(`${where}: an information action cannot end the game`)
      else if (!data.endings[outcome.ending])
        errors.push(
          `${where}: ending "${outcome.ending}" not found in endings.json`,
        )
    }
  }

  // Either one "outcome" or both "ifTrue" and "ifFalse"
  function checkBranches(item, where, opts) {
    if (item.outcome) {
      if (item.ifTrue || item.ifFalse)
        errors.push(`${where}: use "outcome" or "ifTrue"/"ifFalse", not both`)
      checkOutcome(item.outcome, `${where}.outcome`, opts)
    } else {
      checkOutcome(item.ifTrue, `${where}.ifTrue`, opts)
      checkOutcome(item.ifFalse, `${where}.ifFalse`, opts)
    }
  }

  function uniqueIds(list, where) {
    const seen = new Set()
    for (const item of list) {
      if (!isText(item.id)) errors.push(`${where}: an entry has no "id"`)
      else if (seen.has(item.id))
        errors.push(`${where}: duplicate id "${item.id}"`)
      seen.add(item.id)
    }
  }

  // ---------- events ----------

  for (const [id, e] of Object.entries(data.events)) {
    const file = data.files.events[id]

    for (const key of Object.keys(e)) {
      if (!EVENT_KEYS.includes(key))
        errors.push(`${file}: unknown key "${key}"`)
    }
    for (const key of [
      'title',
      'region',
      'regionLabel',
      'briefing',
      'source',
      'defaultNote',
      'timeoutNote',
    ]) {
      if (!isText(e[key])) errors.push(`${file}: missing "${key}"`)
    }
    if (!BANDS[e.band])
      errors.push(
        `${file}: band "${e.band}" must be one of ${Object.keys(BANDS).join(', ')}`,
      )
    if (!isNum(e.deadlineMinutes) || e.deadlineMinutes <= 0)
      errors.push(`${file}: "deadlineMinutes" must be above 0`)
    if (!isNum(e.confidence) || e.confidence < 0 || e.confidence > 100)
      errors.push(`${file}: "confidence" must be 0–100`)
    for (const who of e.audience ?? []) {
      if (!powerIds.includes(who))
        errors.push(`${file}: unknown audience "${who}"`)
    }
    if (e.mapOverlay && !MAP_OVERLAYS.includes(e.mapOverlay)) {
      errors.push(
        `${file}: mapOverlay "${e.mapOverlay}" must be one of ${MAP_OVERLAYS.join(', ')}`,
      )
    }
    if (e.mapView) {
      const [lon, lat] = e.mapView.center ?? []
      if (
        !isNum(lon) ||
        !isNum(lat) ||
        Math.abs(lon) > 180 ||
        Math.abs(lat) > 90
      ) {
        errors.push(`${file}: mapView.center must be [longitude, latitude]`)
      }
      if (!isNum(e.mapView.zoom) || e.mapView.zoom < 1 || e.mapView.zoom > 10) {
        errors.push(`${file}: mapView.zoom must be 1–10`)
      }
    }
    checkChance(e.truthChance, `${file}: truthChance`)
    checkWhen(e.conditions, `${file}: conditions`)

    const actions = e.infoActions ?? []
    uniqueIds(actions, `${file}: infoActions`)
    for (const a of actions) {
      const where = `${file}: infoAction "${a.id}"`
      if (!isText(a.label)) errors.push(`${where}: missing "label"`)
      if (!isNum(a.cost) || a.cost <= 0)
        errors.push(`${where}: "cost" must be above 0`)
      if (a.type === 'sensor') {
        if (!isNum(a.accuracy) || a.accuracy < 0 || a.accuracy > 1)
          errors.push(`${where}: "accuracy" must be 0–1`)
        if (!isNum(a.confidence)) errors.push(`${where}: missing "confidence"`)
        if (!isText(a.positive) || !isText(a.negative))
          errors.push(`${where}: needs "positive" and "negative" texts`)
      } else if (a.type === 'statement') {
        checkBranches(a, where, { endingAllowed: false })
      } else {
        errors.push(
          `${where}: type "${a.type}" must be "sensor" or "statement"`,
        )
      }
    }

    const options = e.options ?? []
    if (!options.length) errors.push(`${file}: needs at least one option`)
    uniqueIds(options, `${file}: options`)
    for (const o of options) {
      const where = `${file}: option "${o.id}"`
      if (!isText(o.label)) errors.push(`${where}: missing "label"`)
      if (!isText(o.advice)) errors.push(`${where}: missing "advice"`)
      checkBranches(o, where, { endingAllowed: true })
    }
    if (!options.some((o) => o.id === e.defaultOption)) {
      errors.push(
        `${file}: defaultOption "${e.defaultOption}" not found among the options`,
      )
    }

    const after = e.after
    if (after) {
      for (const [i, f] of (after.followUps ?? []).entries()) {
        const where = `${file}: after.followUps[${i}]`
        if (!data.events[f.event])
          errors.push(`${where}: event "${f.event}" not found`)
        if (!isNum(f.afterHours)) errors.push(`${where}: missing "afterHours"`)
        if (f.chance != null) checkChance(f.chance, `${where}.chance`)
      }
      const o = after.otherwise
      if (o?.feed && !data.feeds[o.feed])
        errors.push(`${file}: after.otherwise feed "${o.feed}" not found`)
      for (const [i, choice] of (o?.endings ?? []).entries()) {
        const where = `${file}: after.otherwise.endings[${i}]`
        if (!data.endings[choice.ending])
          errors.push(
            `${where}: ending "${choice.ending}" not found in endings.json`,
          )
        checkWhen(choice.when, where)
      }
      if (o?.endAfterHours != null && !o.endings?.length) {
        errors.push(
          `${file}: after.otherwise has "endAfterHours" but no "endings"`,
        )
      }
    }
  }

  // ---------- feeds ----------

  for (const [id, feed] of Object.entries(data.feeds)) {
    const file = data.files.feeds[id]
    if (!Array.isArray(feed.items)) {
      errors.push(`${file}: missing "items"`)
      continue
    }
    feed.items.forEach((item, i) => {
      const where = `${file}: items[${i}]`
      if (!isNum(item.atHours)) errors.push(`${where}: missing "atHours"`)
      if (!isText(item.text)) errors.push(`${where}: missing "text"`)
      checkEffects(item.effects, where)
    })
  }

  // ---------- scenarios ----------

  for (const [id, s] of Object.entries(data.scenarios)) {
    const file = data.files.scenarios[id]
    if (!powerIds.includes(s.side))
      errors.push(`${file}: side "${s.side}" not found in powers.json`)
    for (const f of s.feeds ?? [])
      if (!data.feeds[f]) errors.push(`${file}: feed "${f}" not found`)
    for (const item of s.schedule ?? []) {
      if (!data.events[item.event])
        errors.push(`${file}: scheduled event "${item.event}" not found`)
    }
  }

  // ---------- endings and allies ----------

  for (const [id, ending] of Object.entries(data.endings)) {
    if (!isText(ending.title) || !isText(ending.text))
      errors.push(`endings.json: "${id}" needs "title" and "text"`)
  }
  uniqueIds(data.allies, 'allies.json')
  const isoSeen = new Map(
    Object.entries(data.powers).map(([id, p]) => [
      p.iso,
      `powers.json "${id}"`,
    ]),
  )
  for (const [id, p] of Object.entries(data.powers)) {
    if (!/^\d{3}$/.test(p.iso ?? ''))
      errors.push(`powers.json: "${id}" needs a 3-digit "iso" code`)
  }
  for (const a of data.allies) {
    if (!/^\d{3}$/.test(a.iso ?? ''))
      errors.push(`allies.json: "${a.id}" needs a 3-digit "iso" code`)
    else if (isoSeen.has(a.iso))
      errors.push(
        `allies.json: "${a.id}" iso ${a.iso} already used by ${isoSeen.get(a.iso)}`,
      )
    else isoSeen.set(a.iso, `allies.json "${a.id}"`)
    if (!['member', 'partner'].includes(a.tie))
      errors.push(`allies.json: "${a.id}" tie must be "member" or "partner"`)
    if (a.bloc !== 'neutral' && !powerIds.includes(a.bloc))
      errors.push(`allies.json: "${a.id}" has unknown bloc "${a.bloc}"`)
  }

  for (const a of data.allies) {
    if (!STANCES.includes(a.stance))
      errors.push(
        `allies.json: "${a.id}" stance must be one of ${STANCES.join(', ')}`,
      )
    if (!isNum(a.trust) || a.trust < 0 || a.trust > 100)
      errors.push(`allies.json: "${a.id}" trust must be 0–100`)
    if (a.weight != null && (!isNum(a.weight) || a.weight <= 0))
      errors.push(`allies.json: "${a.id}" weight must be above 0`)
  }
  const DOCTRINE_KEYS = [
    'escalateAbove',
    'deescalateBelow',
    'escalateChance',
    'deescalateChance',
    'panicAbove',
    'maxAiRung',
  ]
  for (const [id, p] of Object.entries(data.powers)) {
    for (const key of DOCTRINE_KEYS) {
      if (!isNum(p.doctrine?.[key]))
        errors.push(`powers.json: "${id}" doctrine needs a numeric "${key}"`)
    }
  }

  // ---------- reaction texts ----------

  const r = data.reactions ?? {}
  for (const mood of ['strained', 'breaking']) {
    for (const stance of STANCES) {
      if (!isText(r.allies?.[mood]?.[stance]))
        errors.push(`reactions.json: missing allies.${mood}.${stance}`)
    }
  }
  const needed = [
    ['allies', 'recovered'],
    ['rivals', 'escalate'],
    ['rivals', 'deescalate'],
    ['posture', 'raise'],
    ['posture', 'blocked'],
    ['posture', 'standDownStart'],
    ['posture', 'standDownDone'],
    ['posture', 'standDownCancelled'],
    ['home', 'lowSupport'],
    ['home', 'supportRecovered'],
    ['home', 'economyStrain'],
  ]
  for (const [group, key] of needed) {
    if (!isText(r[group]?.[key]))
      errors.push(`reactions.json: missing ${group}.${key}`)
  }
  for (const id of ['removed_from_power', 'economic_collapse']) {
    if (!data.endings[id])
      errors.push(`endings.json: missing "${id}", used by the simulation`)
  }

  // ---------- flags ----------

  for (const { flag, where } of usedFlags) {
    if (!setFlags.has(flag))
      warnings.push(`${where}: flag "${flag}" is never set by any outcome`)
  }

  return { errors, warnings }
}
