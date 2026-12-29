import { rulesFor } from './rules.js'
// Alignment: who leans towards whom.
//
// Every country outside the big three has a hidden leaning towards each great power
// (0–100). Its camp is whichever leaning is clearly strongest, or none. Leanings
// drift back to where the country is comfortable, but that comfort itself shifts
// slowly under sustained pressure, so a country courted for months can come to rest
// somewhere new. A change of camp has to hold for three days before it happens.
//
// Inertia decides how hard a country is to move: treaty members of NATO never leave
// (they can only grow uneasy), CSTO members and Belarus move only under great
// strain, partners more easily, neutrals and wildcard states most easily.
//
// What moves leanings: trust changes with the player's own allies (they lean towards
// you as they trust you), "lean" effects in events, and the great powers courting
// countries that are halfway to them.

const POWERS = ['nato', 'russia', 'china']
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const CAMP_MARGIN = 10 // the strongest leaning must lead by this to make a camp
const SWITCH_HOURS = 72 // ...and keep it this long
const PULL = 0.0014 // hourly pull back towards comfort
const SETTLE = 0.0008 // hourly drift of comfort towards where the country is
const COURT_DAYS = [18, 40] // how long a courting campaign lasts
const COURT_GAP = [6, 20] // days between one campaign and the next
const COURT_PUSH = 1.2 // leaning gained per day of courting, before inertia
const OWN_COURT = 0.6 // your own power courts quietly in the background, more weakly
const MIDDLE_COURT = 0.8
const TRUST_TO_LEAN = 0.5

const NOT_TRACKED = new Set(['ukraine'])

const INERTIA = { member: 0.85, partner: 0.6, neutral: 0.3, wildcard: 0.4 }

// The leanings a country starts with, from what the data already says about it
function startLeanings(entry) {
  const aff = { nato: 30, russia: 30, china: 30 }
  if (POWERS.includes(entry.bloc)) {
    const firm = { firm: 18, cautious: 8, independent: 0 }[entry.stance] ?? 8
    aff[entry.bloc] = 55 + firm
  }
  for (const who of entry.leans ?? []) aff[who] = 52
  return aff
}

// Non-aligned countries need a much clearer lead before they join anyone
const NONALIGNED_MARGIN = 15
export function campOf(aff, margin = CAMP_MARGIN) {
  const ranked = POWERS.map((p) => [p, aff[p]]).sort((a, b) => b[1] - a[1])
  return ranked[0][1] - ranked[1][1] >= margin ? ranked[0][0] : null
}

export function initAlignment(state, data) {
  const self = data.powers[state.side].rules?.selfAlly
  const countries = {}
  const add = (id, entry, kind) => {
    // NATO treaty members never leave, so they are not tracked; nor is any country
    // at war today, since the game plays no live war
    if (
      id === self ||
      (kind === 'member' && entry.bloc === 'nato') ||
      NOT_TRACKED.has(id)
    )
      return
    const aff = startLeanings(entry)
    countries[id] = {
      name: entry.name,
      iso: entry.iso,
      aff,
      comfort: { ...aff },
      camp: campOf(aff),
      startCamp: campOf(aff),
      margin:
        kind === 'neutral' || kind === 'wildcard'
          ? NONALIGNED_MARGIN
          : CAMP_MARGIN,
      inertia: entry.inertia ?? INERTIA[kind] ?? 0.5,
      locked: false,
      pending: null,
    }
  }
  for (const a of data.allies) {
    const kind = a.bloc === 'neutral' ? 'neutral' : a.tie
    add(a.id, a, kind)
  }
  for (const w of data.wildcards ?? []) add(w.id, w, 'wildcard')
  state.alignment = {
    countries,
    mine: playerCamp(state, data),
    // One courting campaign per great power at a time
    courts: Object.fromEntries(
      POWERS.map((p, i) => [p, { target: null, hours: 24 * (3 + 4 * i) }]),
    ),
    switches: [],
  }
}

// Push a country's leaning towards one power (negative: away from it)
export function changeLean(state, id, power, delta) {
  // "mine": whichever camp you are in now (it can change: realign.js)
  if (power === 'mine') power = state.alignment?.mine
  const c = state.alignment?.countries[id]
  if (!c || !(power in c.aff)) return
  c.aff[power] = clamp(c.aff[power] + delta * (1 - c.inertia), 0, 100)
}

// The camp the player plays for (a middle power's is its patron's)
const playerCamp = (state, data) =>
  data.powers[state.side].middle ? rulesFor(state, data).patron : state.side

// Trust with your own allies is leaning towards you
export function trustMoved(state, id, delta) {
  if (state.alignment)
    changeLean(state, id, state.alignment.mine, delta * TRUST_TO_LEAN)
}

// "drifting towards Beijing", for tooltips: another power close behind the camp
export function driftOf(c) {
  const ranked = POWERS.map((p) => [p, c.aff[p]]).sort((a, b) => b[1] - a[1])
  if (!c.camp) return ranked[0][1] - ranked[1][1] < 4 ? null : ranked[0][0]
  const rival = ranked.find(([p]) => p !== c.camp)
  return c.aff[c.camp] - rival[1] < CAMP_MARGIN + 4 ? rival[0] : null
}

function switchCamp(state, data, id, c, to, log) {
  const from = c.camp
  c.camp = to
  c.pending = null
  // It settles in: comfort moves most of the way to where the country now is
  for (const p of POWERS) c.comfort[p] += (c.aff[p] - c.comfort[p]) * 0.6
  state.alignment.switches.push({
    id,
    name: c.name,
    from,
    to,
    atMinutes: state.clock.minutes,
  })
  const name = (p) =>
    p ? (data.powers[p].rules?.capitalName ?? CAPITALS[p]) : null
  const mine = playerCamp(state, data)
  const text = to
    ? `${c.name} moves into ${name(to)}’s camp${from ? `, away from ${name(from)}` : ''}.`
    : `${c.name} steps back from ${name(from)} and declares itself non-aligned.`
  // A change that touches your own camp is breaking news
  const touchesYou = to === mine || from === mine
  log({
    kind: touchesYou ? 'alert' : 'rival',
    text,
    src: touchesYou ? 'Breaking' : 'Foreign ministry assessment',
  })
  for (const p of POWERS) state.flags.delete(`drifting_${id}_${p}`)
  // A partner that changes camp joins or leaves your alliance; members never do
  const ally = state.allies[id]
  if (from === mine && ally && ally.tie !== 'member') {
    delete state.allies[id]
    state.support = clamp(state.support - 3, 0, 100)
  } else if (to === mine && !ally) {
    const entry = data.allies.find((a) => a.id === id)
    if (entry) {
      state.allies[id] = {
        ...entry,
        bloc: mine,
        tie: 'partner',
        trust: 55,
        start: 55,
        mood: 'steady',
      }
      state.support = clamp(state.support + 2, 0, 100)
    }
  }
}

const CAPITALS = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }

const between = ([lo, hi], rand) => lo + (hi - lo) * rand()
export const courtFlag = (power, id) => `courting_${power}_${id}`
export const rebuffFlag = (power, id) => `rebuffed_${power}_${id}`

// Each great power courts one country at a time, for weeks: preferably one already
// halfway to it, never a NATO treaty member, never the country you play. Rival
// campaigns raise a flag that brings up a card for you (events/alignment).
function stepCourts(state, data, rand) {
  const al = state.alignment
  for (const power of POWERS) {
    const court = al.courts[power]
    court.hours -= 1
    if (court.target) {
      // Your own power courts quietly. In a middle power's game no one answers
      // courting cards, so all three great powers court more gently.
      const middle = data.powers[state.side].middle
      const strength = middle ? MIDDLE_COURT : power === al.mine ? OWN_COURT : 1
      const rebuffed = state.flags.has(rebuffFlag(power, court.target))
      changeLean(
        state,
        court.target,
        power,
        ((COURT_PUSH * strength) / 24) * (rebuffed ? 0.25 : 1),
      )
      if (court.hours > 0 && al.countries[court.target]?.camp !== power)
        continue
      state.flags.delete(courtFlag(power, court.target))
      state.flags.delete(rebuffFlag(power, court.target))
      court.target = null
      court.hours = 24 * between(COURT_GAP, rand)
      continue
    }
    if (court.hours > 0) continue
    const busy = new Set(POWERS.map((p) => al.courts[p].target))
    const options = Object.entries(al.countries).filter(([id, c]) => {
      if (c.locked || c.camp === power || busy.has(id)) return false
      return Math.max(...POWERS.map((p) => c.aff[p])) - c.aff[power] < 30
    })
    if (!options.length) {
      court.hours = 24 * 5
      continue
    }
    // Closer countries are likelier targets
    const weights = options.map(
      ([, c]) =>
        1 + 30 - (Math.max(...POWERS.map((p) => c.aff[p])) - c.aff[power]),
    )
    let r = rand() * weights.reduce((a, b) => a + b, 0)
    let pick = options[0][0]
    for (let i = 0; i < options.length; i++) {
      r -= weights[i]
      if (r <= 0) {
        pick = options[i][0]
        break
      }
    }
    court.target = pick
    court.hours = 24 * between(COURT_DAYS, rand)
    if (power !== al.mine) state.flags.add(courtFlag(power, pick))
  }
}

// Once a day: a country in your camp with a rival close behind raises a flag that
// brings up a warning card (events/alignment/drift-*), while there is still time
function checkDrift(state) {
  const al = state.alignment
  for (const [id, c] of Object.entries(al.countries)) {
    const drift = c.camp === al.mine ? driftOf(c) : null
    for (const p of POWERS) {
      const flag = `drifting_${id}_${p}`
      if (p === drift) state.flags.add(flag)
      else state.flags.delete(flag)
    }
  }
}

// Called once per game hour
export function stepAlignment(state, data, log, rand = Math.random) {
  const al = state.alignment
  if (!al) return
  stepCourts(state, data, rand)
  if (Math.round(state.clock.minutes / 60) % 24 === 0) checkDrift(state)
  for (const [id, c] of Object.entries(al.countries)) {
    // Three decimals is plenty, and keeps saves small
    const r3 = (v) => Math.round(v * 1000) / 1000
    for (const p of POWERS) {
      c.aff[p] = r3(c.aff[p] + (c.comfort[p] - c.aff[p]) * PULL)
      c.comfort[p] = r3(c.comfort[p] + (c.aff[p] - c.comfort[p]) * SETTLE)
    }
    if (c.locked) continue
    // Leaving a camp takes falling below the ordinary margin; joining one takes the
    // country's own margin
    let camp = campOf(c.aff, c.margin)
    if (!camp && c.camp && campOf(c.aff) === c.camp) camp = c.camp
    if (camp === c.camp) {
      c.pending = null
      continue
    }
    if (c.pending?.to !== camp) c.pending = { to: camp, hours: 0 }
    c.pending.hours += 1
    if (c.pending.hours >= SWITCH_HOURS)
      switchCamp(state, data, id, c, camp, log)
  }
}
