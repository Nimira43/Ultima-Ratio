import { rulesFor } from './rules.js'
// The arms race: building up a nuclear arsenal, as politics rather than engineering.
//
// Each great power sits on a ladder: current arsenal, expanding, expanded, greatly
// expanded. A programme takes about six weeks per step and drains the economy while
// it runs. Starting one costs reputation at once; when another power's intelligence
// spots it (days later) that power may answer with a programme of its own.
//
// What it buys: security on paper. A rival facing a power that has out-built it is a
// little less willing to escalate against it (sim.js rivalsAct). What it costs
// everyone: the more the world has armed, the more tension creeps upward and the more
// false alarms come in (threat.js).
//
// Your programmes start and stop through event effects ("arms": "start" | "halt");
// the AI powers decide for themselves, China soonest. Detections raise the flag
// arms_detected_<power>, which brings up a card (events/arms). Talks can freeze two
// powers' programmes ("armsTalks": "<power>").

import { changeReputation } from './reputation.js'

const GREAT = ['nato', 'russia', 'china']
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

export const ARSENAL_WORDS = [
  'Current',
  'Expanded',
  'Greatly expanded',
  'Vastly expanded',
]
export const MAX_LEVEL = 3
const STEP_DAYS = 42
const ECONOMY_DRAIN = 0.05 // per day of building
const START_REPUTATION = -6
const DETECT_DAYS = [4, 12]
// AI powers: daily chance of starting, and how strongly they answer others
const AI_BASE = 0.0015
const AI_CHINA_EARLY = 0.012 // China, in the first 120 days, while at its current arsenal
const AI_ANSWER = 0.03 // per step another power is ahead
const NAMES = { nato: 'the United States', russia: 'Russia', china: 'China' }
const CAPS = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }

export function initArms(state, data) {
  const level = {},
    building = {}
  for (const p of GREAT) {
    level[p] = 0
    building[p] = null // { hoursLeft, detectAt, detected }
  }
  // mine: whose arsenal counts for you (a middle power sits under its patron's)
  const mine = data.powers[state.side].middle
    ? rulesFor(state, data).patron
    : state.side
  state.arms = { level, building, frozen: {}, log: [], mine }
}

// The arsenal that counts for you: a middle power sits under its patron's
export const armsSide = (state, data) =>
  data.powers[state.side].middle ? rulesFor(state, data).patron : state.side

export const isBuilding = (state, power) => !!state.arms?.building[power]

function start(state, power, rand, log) {
  const a = state.arms
  if (!a || a.building[power] || a.level[power] >= MAX_LEVEL || a.frozen[power])
    return
  const detectIn = DETECT_DAYS[0] + (DETECT_DAYS[1] - DETECT_DAYS[0]) * rand()
  a.building[power] = {
    hoursLeft: STEP_DAYS * 24,
    detectAt: state.clock.minutes + detectIn * 24 * 60,
    detected: false,
  }
  changeReputation(state, power, START_REPUTATION)
  state.tension = clamp(state.tension + 3, 0, 100)
  a.log.push({ power, what: 'start', atMinutes: state.clock.minutes })
  if (power === state.side) state.flags.add('arms_building_you')
  if (power === state.side)
    log?.({
      kind: 'ally warn',
      text: 'The expansion programme begins. It will not stay secret for long.',
      src: 'Defence ministry',
    })
}

// Event effects (only a great power builds its own arsenal)
export function playerArms(state, action) {
  const me = GREAT.includes(state.side) ? state.side : null
  if (!me || !state.arms) return
  if (action === 'start') start(state, me, Math.random)
  if (action === 'halt' && state.arms.building[me]) {
    state.arms.building[me] = null
    state.flags.delete('arms_building_you')
    changeReputation(state, me, 3)
  }
}

// Talks: both programmes stop, and neither side builds again for a long while
export function armsTalks(state, other) {
  const a = state.arms
  if (!a) return
  const me = a.mine
  for (const p of [me, other]) {
    if (a.building[p])
      a.log.push({ power: p, what: 'halt', atMinutes: state.clock.minutes })
    a.building[p] = null
    state.flags.delete(`arms_detected_${p}`)
    a.frozen[p] = state.clock.minutes + 120 * 24 * 60
  }
  state.flags.delete('arms_building_you')
  a.log.push({
    power: other,
    what: 'talks',
    with: me,
    atMinutes: state.clock.minutes,
  })
  changeReputation(state, me, 6)
  changeReputation(state, other, 6)
}

// How much the world has armed, for tension and false alarms
export const worldArmed = (state) =>
  state.arms
    ? GREAT.reduce(
        (n, p) => n + state.arms.level[p] + (state.arms.building[p] ? 0.5 : 0),
        0,
      )
    : 0

// A rival facing a power that has out-built it hesitates, a little
export function deterrence(state, rival, target) {
  if (!state.arms || !target) return 1
  const gap = state.arms.level[target] - state.arms.level[rival]
  return clamp(1 - 0.09 * gap, 0.7, 1.3)
}

// Called once per game hour
export function stepArms(state, data, log, rand = Math.random) {
  const a = state.arms
  if (!a) return
  const now = state.clock.minutes
  for (const p of GREAT) {
    if (a.frozen[p] && now > a.frozen[p]) delete a.frozen[p]
    const b = a.building[p]
    if (!b) continue
    if (p === state.side)
      state.economy = clamp(state.economy - ECONOMY_DRAIN / 24, 0, 100)
    // Others find out
    if (!b.detected && now >= b.detectAt) {
      b.detected = true
      if (p !== state.side) {
        state.flags.add(`arms_detected_${p}`)
        log({
          kind: 'alert',
          text: `Intelligence confirms that ${NAMES[p]} has begun a major expansion of its nuclear forces.`,
          src: 'Breaking',
        })
      } else {
        log({
          kind: 'ally warn',
          text: 'Foreign intelligence services have found out about your expansion programme. Expect questions.',
          src: 'Intelligence assessment',
        })
      }
    }
    b.hoursLeft -= 1
    if (b.hoursLeft <= 0) {
      a.building[p] = null
      state.flags.delete(`arms_detected_${p}`)
      if (p === state.side) state.flags.delete('arms_building_you')
      a.level[p] = Math.min(MAX_LEVEL, a.level[p] + 1)
      a.log.push({ power: p, what: 'level', level: a.level[p], atMinutes: now })
      log({
        kind: p === state.side ? 'ally warn' : 'rival',
        text:
          p === state.side
            ? `Your arsenal is now ${ARSENAL_WORDS[a.level[p]].toLowerCase()}. Others are counting too.`
            : `${CAPS[p]}’s arsenal is now ${ARSENAL_WORDS[a.level[p]].toLowerCase()}.`,
        src: 'Intelligence assessment',
      })
    }
  }

  // Once a day: AI powers decide, and an armed world grows edgier
  if (Math.round(now / 60) % 24) return
  const armed = worldArmed(state)
  if (armed > 0 && state.tension < 60)
    state.tension = clamp(state.tension + 0.04 * armed, 0, 100)
  for (const p of GREAT) {
    if (
      p === state.side ||
      a.building[p] ||
      a.frozen[p] ||
      a.level[p] >= MAX_LEVEL
    )
      continue
    // Answer whoever is ahead, or building where it can be seen
    let ahead = 0
    for (const o of GREAT) {
      if (o === p) continue
      const seen = a.building[o]?.detected ? 0.5 : 0
      ahead = Math.max(ahead, a.level[o] + seen - a.level[p])
    }
    let chance = AI_BASE + Math.max(0, ahead) * AI_ANSWER
    if (p === 'china' && a.level.china === 0 && now < 120 * 24 * 60)
      chance += AI_CHINA_EARLY
    const ch = state.leaders?.powers[p]?.character
    chance *= ch === 'hawk' ? 2 : ch === 'reformer' ? 0.25 : 1
    if (rand() < chance) start(state, p, rand, log)
  }
}

export const arsenalWord = (state, power) => {
  if (!state.arms) return null
  const word = ARSENAL_WORDS[state.arms.level[power]]
  return state.arms.building[power] ? `${word}, expanding` : word
}

// For the rivals panel: what you know of another power's arsenal
export function knownArsenal(state, power) {
  const a = state.arms
  if (!a) return null
  const b = a.building[power]
  if (!a.level[power] && !(b && b.detected)) return null
  const word = ARSENAL_WORDS[a.level[power]]
  return b?.detected ? `${word}, expanding` : word
}
