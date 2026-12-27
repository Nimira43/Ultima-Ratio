// Reputation: how the world judges each power.
//
// It falls fast and recovers slowly. Every step up the escalation ladder costs
// reputation (a little for sanctions, a lot for war, most of all for anything
// nuclear); standing down earns a little back; and two weeks of calm start a slow
// recovery. A country that was a pariah can, given time and restraint, be respected
// again.
//
// Each day, reputation pulls the countries that are still movable (alignment.js)
// towards or away from each great power: a little towards the respected, firmly away
// from the distrusted.

import { changeLean } from './alignment.js'
import { changeTrust, recomputeCohesion } from './effects.js'

const POWERS = ['nato', 'russia', 'china']
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const START = 60
// Cost of climbing onto each rung (index = rung number)
const CLIMB_COST = [0, 0, 1.5, 2, 2, 3.5, 7, 12, 11, 20, 26]
const STAND_DOWN = 1.2 // earned per rung of stepping down
const CALM_RUNG = 2 // at or below this rung a power counts as calm...
const CALM_DAYS = 14 // ...and after this long its reputation starts to recover
const RECOVER = 0.5 // per calm day
const RECOVER_TO = 62 // calm alone recovers no further than "Credible"
// Daily pull on leanings per point away from neutral (55): distrust repels much more
// strongly than respect attracts
const NEUTRAL = 55
const REPEL = 0.035
const ATTRACT = 0.008

export const REPUTATION_WORDS = [
  [72, 'Respected'],
  [55, 'Credible'],
  [40, 'Questioned'],
  [25, 'Distrusted'],
  [0, 'Pariah'],
]
export const reputationWord = (v) =>
  REPUTATION_WORDS.find(([min]) => v >= min)[1]

// The powers whose reputation is tracked: the big three, and you if you play a middle power
const tracked = (state, data) =>
  data.powers[state.side].middle ? [...POWERS, state.side] : POWERS

// Each power's current rung: yours is state.rung, the others are rivals' rungs
// (a middle power's patron among them)
const rungOf = (state, power) =>
  power === state.side ? state.rung : (state.rivals[power] ?? 1)

export function initReputation(state, data) {
  const scores = {},
    lastRung = {},
    calmHours = {}
  for (const p of tracked(state, data)) {
    scores[p] = START
    lastRung[p] = rungOf(state, p)
    calmHours[p] = 0
  }
  state.reputation = { scores, lastRung, calmHours, hours: 0 }
}

// Event effects: { "reputation": -4 } for yours, { "reputationOf": { "russia": -6 } }
export function changeReputation(state, power, delta) {
  const rep = state.reputation
  if (!rep || rep.scores[power] == null) return
  rep.scores[power] = clamp(rep.scores[power] + delta, 0, 100)
}

const NAMES = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }

// What the world does when your reputation falls to each word
const YOUR_FALL = {
  Questioned:
    'Your reputation abroad has fallen to Questioned. Friendly governments are asking, quietly, what you are doing.',
  Distrusted:
    'Your reputation abroad has fallen to Distrusted. Ambassadors are being called in; capitals on the fence are drawing their own conclusions.',
  Pariah:
    'You are now seen abroad as a pariah. Governments that stood by you for decades are distancing themselves in public.',
}
const RIVAL_WORD = {
  Respected: '{who} is winning the world’s respect.',
  Credible: '{who} is regaining some trust abroad.',
  Questioned: 'Capitals are beginning to question {who}’s judgement.',
  Distrusted: '{who} is now openly distrusted abroad.',
  Pariah: '{who} is now widely seen as a pariah.',
}

function announce(state, data, power, before, after, log) {
  const was = reputationWord(before),
    now = reputationWord(after)
  if (was === now) return
  const better = after > before
  if (power !== state.side) {
    const who = data.powers[power]?.middle
      ? data.powers[power].name
      : NAMES[power]
    log({
      kind: 'rival',
      text: RIVAL_WORD[now].replace('{who}', who),
      src: 'Diplomatic reporting',
    })
    return
  }
  log({
    kind: better ? 'ally good' : 'alert',
    text: better
      ? `Your reputation abroad has recovered to ${now}. Restraint is being noticed.`
      : YOUR_FALL[now],
    src: better ? 'Diplomatic reporting' : 'Breaking',
  })
  // Each fall brings a reaction you have to answer (events/reputation), and your
  // partners cool at once; a recovery warms them a little
  if (!better) state.flags.add(`rep_fell_${now.toLowerCase()}`)
  for (const [id, ally] of Object.entries(state.allies)) {
    if (better) changeTrust(state, id, 2)
    else
      changeTrust(
        state,
        id,
        ally.stance === 'firm' ? -1 : now === 'Pariah' ? -6 : -3,
      )
  }
  recomputeCohesion(state)
}

// Called once per game hour
export function stepReputation(state, data, log) {
  const rep = state.reputation
  if (!rep) return
  for (const p of Object.keys(rep.scores)) {
    const before = rep.scores[p]
    const rung = rungOf(state, p)
    const last = rep.lastRung[p]
    if (rung > last) {
      for (let r = last + 1; r <= rung; r++) rep.scores[p] -= CLIMB_COST[r] ?? 0
    } else if (rung < last) {
      rep.scores[p] += STAND_DOWN * (last - rung)
    }
    rep.lastRung[p] = rung
    rep.calmHours[p] = rung <= CALM_RUNG ? rep.calmHours[p] + 1 : 0
    if (rep.calmHours[p] >= CALM_DAYS * 24 && rep.scores[p] < RECOVER_TO)
      rep.scores[p] += RECOVER / 24
    rep.scores[p] = clamp(Math.round(rep.scores[p] * 1000) / 1000, 0, 100)
    announce(state, data, p, before, rep.scores[p], log)
  }
  // Once a day, reputation pulls on the leanings of every movable country
  rep.hours += 1
  if (rep.hours % 24) return
  // ...and a distrusted power's own partners grow uneasy: the independent-minded
  // first, everyone once it is a pariah
  const mine = rep.scores[state.side]
  if (mine < 40) {
    for (const [id, ally] of Object.entries(state.allies)) {
      if (mine >= 25 && ally.stance === 'firm') continue
      changeTrust(state, id, mine < 25 ? -0.8 : -0.35)
    }
    recomputeCohesion(state)
  }
  if (!state.alignment) return
  for (const id of Object.keys(state.alignment.countries)) {
    for (const p of POWERS) {
      const gap = rep.scores[p] - NEUTRAL
      const pull = gap * (gap < 0 ? REPEL : ATTRACT)
      if (pull) changeLean(state, id, p, pull)
    }
  }
}
