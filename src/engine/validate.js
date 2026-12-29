// Checks every data file when the game starts in dev mode, so a typo shows up
// as a clear message instead of a broken card halfway through a game.

import { BANDS } from '../clock.js'
import { EFFECT_KEYS, STANCES } from './effects.js'
import { VARIANT_KEYS, resolveEvent } from './variants.js'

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
  'reveal',
  'mapOverlay',
  'mapView',
  'tracks',
  'infoActions',
  'options',
  'defaultOption',
  'defaultNote',
  'timeoutNote',
  'after',
  'conditions',
  'weight',
  'repeatable',
  'repeatAfterDays',
  'followUpOnly',
  'afterRealign',
  'hotspot',
  'variants',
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
  const leanIds = new Set([
    ...allyIds,
    ...(data.wildcards ?? []).map((w) => w.id),
  ])
  const hotspots = data.hotspots ?? {}
  const strongmanIds = new Set((data.strongmen ?? []).map((s) => s.id))
  const events = data.allEvents ?? data.events
  // Flags the world sets by itself: wars, ceasefires, successions, broken bargains
  for (const id of Object.keys(hotspots))
    setFlags.add(`war_${id}`).add(`ceasefire_${id}`)
  for (const id of strongmanIds)
    setFlags.add(`succession_${id}`).add(`adrift_${id}`)
  // ...and courting campaigns (alignment.js)
  for (const id of leanIds)
    for (const p of ['nato', 'russia', 'china'])
      setFlags
        .add(`courting_${p}_${id}`)
        .add(`rebuffed_${p}_${id}`)
        .add(`drifting_${id}_${p}`)
  // ...falls in your reputation (reputation.js) and new leaders (leaders.js)
  for (const w of ['questioned', 'distrusted', 'pariah'])
    setFlags.add(`rep_fell_${w}`)
  // ...and the arms race (arms.js)
  setFlags.add('arms_building_you')
  // ...and changes of patron (realign.js)
  setFlags.add('realign_discovered').add('realigned').add('realigning')
  for (const p of ['nato', 'russia', 'china']) {
    setFlags.add(`realigned_${p}`).add(`realign_reaction_${p}`)
    for (const n of [1, 2, 3])
      setFlags.add(`realign_${p}_${n}`).add(`realign_${p}_ready${n}`)
  }
  for (const p of ['nato', 'russia', 'china'])
    setFlags.add(`arms_detected_${p}`)
  for (const p of ['nato', 'russia', 'china'])
    for (const c of ['hawk', 'pragmatist', 'reformer'])
      setFlags.add(`new_leader_${p}_${c}`)
  const rungCount = data.rungs.length

  const isText = (v) => typeof v === 'string' && v.trim() !== ''
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v)

  const isRange = (r) =>
    Array.isArray(r) && r.length === 2 && r.every((v) => v === null || isNum(v))

  function checkWhen(when, where) {
    if (!when) return
    for (const key of Object.keys(when)) {
      if (
        ![
          'tension',
          'flags',
          'notFlags',
          'hotspots',
          'strongmen',
          'standing',
          'rivals',
        ].includes(key)
      )
        errors.push(`${where}: unknown condition "${key}"`)
    }
    if (when.standing && !isRange(when.standing))
      errors.push(`${where}: standing must be [min, max]`)
    for (const [id, range] of Object.entries(when.rivals ?? {})) {
      if (!powerIds.includes(id)) errors.push(`${where}: unknown power "${id}"`)
      if (!isRange(range))
        errors.push(`${where}: rivals "${id}" must be [min, max]`)
    }
    for (const [id, range] of Object.entries(when.hotspots ?? {})) {
      if (!hotspots[id]) errors.push(`${where}: unknown hotspot "${id}"`)
      if (!isRange(range))
        errors.push(`${where}: hotspot "${id}" must be [min, max]`)
    }
    for (const [id, range] of Object.entries(when.strongmen ?? {})) {
      if (!strongmanIds.has(id))
        errors.push(`${where}: unknown strongman "${id}"`)
      if (!isRange(range))
        errors.push(`${where}: strongman "${id}" must be [min, max]`)
    }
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
    if (chance?.scale) {
      const { of, ...rest } = chance.scale
      if (
        !['standing', 'support', 'cohesion', 'economy', 'tension'].includes(of)
      )
        errors.push(
          `${where}: scale.of must be standing, support, cohesion, economy or tension`,
        )
      for (const [k, v] of Object.entries(rest)) {
        if (!['base', 'perPoint', 'max'].includes(k) || !isNum(v))
          errors.push(
            `${where}: scale.${k} must be base, perPoint or max, as a number`,
          )
      }
      return
    }
    if (chance?.threat) {
      for (const [k, v] of Object.entries(chance.threat)) {
        if (!['base', 'perPoint', 'max'].includes(k) || !isNum(v))
          errors.push(
            `${where}: threat.${k} must be base, perPoint or max, as a number`,
          )
      }
      return
    }
    errors.push(
      `${where}: chance must be a number, a list of { when, chance }, { scaleTension }, { scale } or { threat }`,
    )
  }

  function checkEffects(effects, where) {
    if (!effects) return
    for (const [key, value] of Object.entries(effects)) {
      if (!EFFECT_KEYS.includes(key)) {
        errors.push(
          `${where}: unknown effect "${key}" (expected one of ${EFFECT_KEYS.join(', ')})`,
        )
      } else if (key === 'realign') {
        if (!['nato', 'russia', 'china', 'abort'].includes(value))
          errors.push(`${where}: realign must name a great power or "abort"`)
      } else if (key === 'arms') {
        if (!['start', 'halt'].includes(value))
          errors.push(`${where}: arms must be "start" or "halt"`)
      } else if (key === 'armsTalks') {
        if (!['nato', 'russia', 'china'].includes(value))
          errors.push(`${where}: armsTalks with unknown power "${value}"`)
      } else if (key === 'reputation') {
        if (!isNum(value)) errors.push(`${where}: reputation must be a number`)
      } else if (key === 'reputationOf') {
        for (const [power, delta] of Object.entries(value ?? {})) {
          if (!data.powers[power])
            errors.push(`${where}: reputation of unknown power "${power}"`)
          if (!isNum(delta))
            errors.push(`${where}: reputation must be a number`)
        }
      } else if (key === 'lean') {
        for (const [id, pulls] of Object.entries(value)) {
          if (!leanIds.has(id))
            errors.push(`${where}: lean on unknown country "${id}"`)
          for (const [power, delta] of Object.entries(pulls ?? {})) {
            if (!['nato', 'russia', 'china', 'mine'].includes(power))
              errors.push(`${where}: lean towards unknown power "${power}"`)
            if (!isNum(delta)) errors.push(`${where}: lean must be a number`)
          }
        }
      } else if (key === 'standing') {
        if (!isNum(value))
          errors.push(`${where}: standing change must be a number`)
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
      } else if (key === 'hotspots' || key === 'strongmen') {
        const known =
          key === 'hotspots' ? new Set(Object.keys(hotspots)) : strongmanIds
        for (const [id, delta] of Object.entries(value)) {
          if (!known.has(id))
            errors.push(
              `${where}: unknown ${key === 'hotspots' ? 'hotspot' : 'strongman'} "${id}"`,
            )
          if (!isNum(delta))
            errors.push(`${where}: ${key} "${id}" change must be a number`)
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

  // Each event once, or once per side for a shared event with variants
  const eventEntries = []
  for (const [id, raw] of Object.entries(events)) {
    const file = data.files.events[id]
    for (const key of Object.keys(raw)) {
      if (!EVENT_KEYS.includes(key))
        errors.push(`${file}: unknown key "${key}"`)
    }
    if (raw.hotspot && !hotspots[raw.hotspot])
      errors.push(
        `${file}: hotspot "${raw.hotspot}" not found in hotspots.json`,
      )
    if (!raw.variants) {
      eventEntries.push([id, raw, file])
      continue
    }
    if (raw.audience)
      errors.push(
        `${file}: an event with "variants" takes its audience from them`,
      )
    for (const [side, variant] of Object.entries(raw.variants)) {
      if (!powerIds.includes(side)) {
        errors.push(`${file}: variant for unknown side "${side}"`)
        continue
      }
      for (const key of Object.keys(variant)) {
        if (!VARIANT_KEYS.includes(key))
          errors.push(`${file} (${side}): "${key}" cannot vary by side`)
      }
      eventEntries.push([id, resolveEvent(raw, side), `${file} (${side})`])
    }
  }

  for (const [, e, file] of eventEntries) {
    for (const key of [
      'title',
      'region',
      'briefing',
      'source',
      'defaultNote',
      'timeoutNote',
    ]) {
      if (!isText(e[key])) errors.push(`${file}: missing "${key}"`)
    }
    if (e.region && !data.regions[e.region])
      errors.push(`${file}: region "${e.region}" not found in regions.json`)
    if (e.weight != null && (!isNum(e.weight) || e.weight < 0))
      errors.push(`${file}: "weight" must be 0 or more`)
    if (
      e.repeatAfterDays != null &&
      (!isNum(e.repeatAfterDays) || e.repeatAfterDays <= 0)
    )
      errors.push(`${file}: "repeatAfterDays" must be above 0`)
    for (const key of ['repeatable', 'followUpOnly']) {
      if (e[key] != null && typeof e[key] !== 'boolean')
        errors.push(`${file}: "${key}" must be true or false`)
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
    if (e.tracks) {
      const point = (p) => Array.isArray(p) && p.length === 2 && p.every(isNum)
      if (
        !point(e.tracks.from) ||
        !Array.isArray(e.tracks.to) ||
        !e.tracks.to.every(point)
      )
        errors.push(
          `${file}: tracks needs "from": [lon, lat] and "to": [[lon, lat], …]`,
        )
    }
    checkChance(e.truthChance, `${file}: truthChance`)
    if (e.reveal !== undefined) {
      if (!isText(e.reveal?.true) || !isText(e.reveal?.false))
        errors.push(`${file}: "reveal" needs "true" and "false" texts`)
    }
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
        if (!events[f.event])
          errors.push(`${where}: event "${f.event}" not found`)
        // From one side's version, the follow-up must exist for that side too
        else if (
          e.audience?.length === 1 &&
          !resolveEvent(events[f.event], e.audience[0])
        )
          warnings.push(
            `${where}: "${f.event}" has no ${e.audience[0]} version, so this follow-up never happens for that side`,
          )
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
      if (!events[item.event])
        errors.push(`${file}: scheduled event "${item.event}" not found`)
    }
  }

  // ---------- endings and allies ----------

  for (const [id, ending] of Object.entries(data.endings)) {
    if (!isText(ending.title) || !isText(ending.text))
      errors.push(`endings.json: "${id}" needs "title" and "text"`)
    // An ending can turn into another when a flag is set (the letter of last resort)
    for (const [flag, other] of Object.entries(ending.byFlag ?? {})) {
      if (!data.endings[other])
        errors.push(
          `endings.json: "${id}" byFlag "${flag}" names unknown ending "${other}"`,
        )
      if (!setFlags.has(flag))
        warnings.push(`endings.json: "${id}" byFlag "${flag}" is never set`)
    }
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
    // A middle power plays as one of its patron's allies, and shares its iso
    else if (
      isoSeen.has(a.iso) &&
      !Object.values(data.powers).some(
        (p) => p.middle && p.rules?.selfAlly === a.id,
      )
    )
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
    if (p.middle) {
      // Middle powers are only ever played: no doctrine, but a patron
      const r = p.rules ?? {}
      const where = `powers.json: "${id}"`
      if (!powerIds.includes(r.patron) || data.powers[r.patron]?.middle)
        errors.push(`${where}: a middle power needs a great-power "patron"`)
      if (!isText(r.patronLabel))
        errors.push(`${where}: missing rules.patronLabel`)
      if (!data.allies.some((a) => a.bloc === r.alliesBloc))
        errors.push(
          `${where}: rules.alliesBloc "${r.alliesBloc}" has no allies`,
        )
      if (r.selfAlly && !allyIds.has(r.selfAlly))
        errors.push(
          `${where}: rules.selfAlly "${r.selfAlly}" not found in allies.json`,
        )
      if (p.playable && !data.warnings?.[id])
        errors.push(`${where}: needs an entry in warnings.json`)
      continue
    }
    for (const key of DOCTRINE_KEYS) {
      if (!isNum(p.doctrine?.[key]))
        errors.push(`powers.json: "${id}" doctrine needs a numeric "${key}"`)
    }
  }

  // ---------- reaction texts and per-side rules ----------

  const r = data.reactions ?? {}
  for (const key of ['escalate', 'deescalate']) {
    if (!isText(r.rivals?.[key]))
      errors.push(`reactions.json: missing rivals.${key}`)
  }
  const playable = Object.entries(data.powers).filter(([, p]) => p.playable)
  for (const [side, power] of playable) {
    const t = r.sides?.[side]
    const where = `reactions.json: sides.${side}`
    for (const mood of ['strained', 'breaking']) {
      for (const stance of STANCES) {
        if (!isText(t?.allies?.[mood]?.[stance]))
          errors.push(`${where}: missing allies.${mood}.${stance}`)
      }
    }
    const needed = [
      ['allies', 'recovered'],
      ['posture', 'raise'],
      ['posture', 'blocked'],
      ['posture', 'standDownStart'],
      ['posture', 'standDownDone'],
      ['posture', 'standDownCancelled'],
      ['home', 'lowSupport'],
      ['home', 'supportRecovered'],
      ['home', 'economyStrain'],
      ['home', 'indecision'],
    ]
    if (power.rules?.elections)
      needed.push(
        ['calendar', 'reminder'],
        ['calendar', 'won'],
        ['calendar', 'lost'],
      )
    for (const [group, key] of needed) {
      if (!isText(t?.[group]?.[key]))
        errors.push(`${where}: missing ${group}.${key}`)
    }

    const rules = power.rules
    const rw = `powers.json: "${side}" rules`
    if (!rules) {
      errors.push(`${rw}: missing`)
      continue
    }
    for (const key of ['homeLabel', 'allianceLabel', 'collapseEnding']) {
      if (!isText(rules[key])) errors.push(`${rw}: missing "${key}"`)
    }
    if (rules.collapseEnding && !data.endings[rules.collapseEnding])
      errors.push(
        `${rw}: collapseEnding "${rules.collapseEnding}" not found in endings.json`,
      )
    for (const key of [
      'raiseCooldownHours',
      'standDownHours',
      'standDownCost',
      'outmatchedCost',
    ]) {
      if (!isNum(rules.posture?.[key]))
        errors.push(`${rw}: posture needs a numeric "${key}"`)
    }
    checkEffects(rules.indecision, `${rw}.indecision`)
    if (!isText(power.intro))
      errors.push(`powers.json: "${side}" needs an "intro" text`)
    if (!Object.values(data.scenarios).some((sc) => sc.side === side))
      warnings.push(`powers.json: "${side}" is playable but has no scenario`)
  }
  for (const id of [
    'economic_collapse',
    'detente_lasting',
    'election_lost',
    'term_completed',
  ]) {
    if (!data.endings[id])
      errors.push(`endings.json: missing "${id}", used by the simulation`)
  }

  // ---------- bulletins and regions ----------

  uniqueIds(data.bulletinList, 'bulletins.json')
  for (const b of data.bulletinList) {
    const where = `bulletins.json: "${b.id}"`
    if (!isText(b.text)) errors.push(`${where}: missing "text"`)
    if (b.weight != null && (!isNum(b.weight) || b.weight < 0))
      errors.push(`${where}: "weight" must be 0 or more`)
    for (const who of b.audience ?? []) {
      if (!powerIds.includes(who))
        errors.push(`${where}: unknown audience "${who}"`)
    }
    if (b.hotspot && !hotspots[b.hotspot])
      errors.push(`${where}: hotspot "${b.hotspot}" not found in hotspots.json`)
    checkEffects(b.effects, where)
    checkWhen(b.conditions, `${where} conditions`)
  }
  for (const [id, r] of Object.entries(data.regions)) {
    if (!isText(r.label) || !isNum(r.lon) || !isNum(r.lat))
      errors.push(`regions.json: "${id}" needs "label", "lon" and "lat"`)
  }

  // An event no scenario, director or follow-up can ever reach
  const reachable = new Set()
  for (const sc of Object.values(data.scenarios))
    for (const item of sc.schedule ?? []) reachable.add(item.event)
  for (const [, e] of eventEntries) {
    if (!e.followUpOnly && (e.weight ?? 1) > 0) reachable.add(e.id)
    for (const f of e.after?.followUps ?? []) reachable.add(f.event)
  }
  for (const h of Object.values(hotspots))
    if (h.warEvent) reachable.add(h.warEvent)
  for (const id of Object.keys(events)) {
    if (!reachable.has(id))
      warnings.push(
        `${data.files.events[id]}: unreachable (follow-up only, but nothing leads to it)`,
      )
  }

  // ---------- hotspots, strongmen and wildcard states ----------

  for (const [id, h] of Object.entries(hotspots)) {
    const where = `hotspots.json: "${id}"`
    if (!isText(h.name)) errors.push(`${where}: missing "name"`)
    if (!data.regions[h.region])
      errors.push(`${where}: region "${h.region}" not found in regions.json`)
    for (const key of ['start', 'base', 'noise']) {
      if (!isNum(h[key])) errors.push(`${where}: needs a numeric "${key}"`)
    }
    if (!h.noWar) {
      for (const key of ['warAt', 'peaceAt']) {
        if (!isNum(h[key])) errors.push(`${where}: needs a numeric "${key}"`)
      }
      if (h.peaceAt >= h.warAt)
        errors.push(`${where}: "peaceAt" must be below "warAt"`)
      for (const key of ['warText', 'peaceText']) {
        if (!isText(h[key])) errors.push(`${where}: missing "${key}"`)
      }
    }
    if (h.warEvent && !events[h.warEvent])
      errors.push(`${where}: warEvent "${h.warEvent}" not found`)
    checkEffects(h.warEffects, `${where} warEffects`)
  }

  uniqueIds(data.strongmen ?? [], 'strongmen.json')
  for (const sm of data.strongmen ?? []) {
    const where = `strongmen.json: "${sm.id}"`
    if (!isText(sm.label)) errors.push(`${where}: missing "label"`)
    if (!isText(sm.deal)) errors.push(`${where}: missing "deal"`)
    if (!powerIds.includes(sm.patron))
      errors.push(`${where}: patron "${sm.patron}" not found in powers.json`)
    if (!data.regions[sm.region])
      errors.push(`${where}: region "${sm.region}" not found in regions.json`)
    if (!isNum(sm.loyalty) || sm.loyalty < 0 || sm.loyalty > 100)
      errors.push(`${where}: "loyalty" must be 0–100`)
    if (!isNum(sm.successionPerYear) || sm.successionPerYear < 0)
      errors.push(`${where}: "successionPerYear" must be 0 or more`)
    for (const key of ['succession', 'lost', 'rivalLost', 'returned']) {
      if (!isText(sm.texts?.[key]))
        errors.push(`${where}: missing texts.${key}`)
    }
    checkEffects(sm.onLost, `${where} onLost`)
    checkEffects(sm.onRivalLost, `${where} onRivalLost`)
  }

  uniqueIds(data.wildcards ?? [], 'wildcards.json')
  for (const w of data.wildcards ?? []) {
    const where = `wildcards.json: "${w.id}"`
    if (!isText(w.name)) errors.push(`${where}: missing "name"`)
    if (!/^\d{3}$/.test(w.iso ?? ''))
      errors.push(`${where}: needs a 3-digit "iso" code`)
    else if (isoSeen.has(w.iso))
      errors.push(
        `${where}: iso ${w.iso} already used by ${isoSeen.get(w.iso)}`,
      )
    for (const who of w.leans ?? []) {
      if (!powerIds.includes(who))
        errors.push(`${where}: leans to unknown power "${who}"`)
    }
  }

  for (const [side, w] of Object.entries(data.warnings ?? {})) {
    const where = `warnings.json: "${side}"`
    if (!powerIds.includes(side)) errors.push(`${where}: unknown side`)
    if (w.hotspot ? !hotspots[w.hotspot] : !powerIds.includes(w.from))
      errors.push(`${where}: unknown adversary "${w.hotspot ?? w.from}"`)
    if (!events[w.event]) errors.push(`${where}: event "${w.event}" not found`)
    if (!Array.isArray(w.signs) || w.signs.length < 3 || !w.signs.every(isText))
      errors.push(`${where}: needs at least three "signs"`)
  }

  // ---------- flags ----------

  for (const { flag, where } of usedFlags) {
    if (!setFlags.has(flag))
      warnings.push(`${where}: flag "${flag}" is never set by any outcome`)
  }

  return { errors, warnings }
}
