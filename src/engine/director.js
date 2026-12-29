import { patronBound } from './realign.js'
// The event director. It runs a scenario's opening feeds and schedule, follows each
// event's "after" block, and between scripted moments chooses what happens next:
//   crisis cards  drawn from events whose conditions match, weighted by "weight"
//   bulletins     short feed reports that move the world a little between crises
// Crises come more often as tension rises, and never straight after one another.

import { matches, pick, resolveChance } from './conditions.js'
import { hotspotWeight } from './world.js'

const DEFAULT_REPEAT_DAYS = 10
const BULLETIN_CHANCE_PER_HOUR = 0.045 // about one every 22 game hours

// Crises are spaced out rather than rolled for every hour, which would bunch them up
// and leave long droughts. The gap after each crisis is a quiet spell plus a spread
// around a mean that shrinks with tension and with pressure from your indecision:
// about 35–69 game hours at tension 20, 29–51 at 60, 25–38 at 90.
const QUIET_HOURS = 18
// …and never sooner than 8–16 s of real play (picked afresh after each card) since the
// last card, so crises never arrive back to back however fast the clock is running
export const MIN_REAL_GAP_MS = 8000
export const REAL_GAP_SPREAD_MS = 8000
// Bulletins, likewise, no closer together than this in real time
export const MIN_BULLETIN_GAP_MS = 6000
export function crisisGapHours(state, rand = Math.random) {
  const mean = (40 - 0.3 * state.tension) / (1 + 0.5 * state.director.pressure)
  return QUIET_HOURS + mean * (0.5 + rand())
}

export function initDirector(state) {
  state.director = {
    // Game minute the next crisis is due; set once the scenario's script is done
    nextCrisisAt: null,
    // Real ms of unpaused play since the last card opened, and since the last
    // bulletin (both kept by the game loop)
    realSinceCard: Infinity,
    realSinceBulletin: Infinity,
    realGapMs: MIN_REAL_GAP_MS,
    // Used events and bulletins, with the game minute each was last played
    usedEvents: new Map(),
    usedBulletins: new Map(),
    // Rises each time you let a timer run out; crises come sooner while it lasts
    pressure: 0,
  }
}

export function queueFeed(state, feed, fromMinutes) {
  state.timed.push(
    ...feed.items.map((item) => ({
      ...item,
      atMinutes: fromMinutes + item.atHours * 60,
    })),
  )
  state.timed.sort((a, b) => a.atMinutes - b.atMinutes)
}

export function startScenario(state, scenario, data) {
  for (const id of scenario.feeds ?? []) queueFeed(state, data.feeds[id], 0)
  for (const s of scenario.schedule ?? []) {
    state.schedule.push({ id: s.event, atMinutes: s.atHours * 60 })
  }
}

// Mark an event as used when its card opens
export function cardOpened(state, id) {
  state.director.usedEvents.set(id, state.clock.minutes)
  // How often each card has come up this game, so the familiar ones fade
  state.director.timesUsed ??= {}
  state.director.timesUsed[id] = (state.director.timesUsed[id] ?? 0) + 1
}

// Called after a card is resolved without an ending
export function afterCard(state, def, data, rand = Math.random) {
  const now = state.clock.minutes
  state.director.nextCrisisAt = now + crisisGapHours(state, rand) * 60
  state.director.realGapMs = MIN_REAL_GAP_MS + rand() * REAL_GAP_SPREAD_MS
  const after = def.after
  if (!after) return

  for (const follow of after.followUps ?? []) {
    // A shared event's follow-up may have no version for this side
    if (!data.events[follow.event]) continue
    if (rand() < resolveChance(follow.chance ?? 1, state)) {
      state.schedule.push({
        id: follow.event,
        atMinutes: now + follow.afterHours * 60,
      })
      return
    }
  }

  const otherwise = after.otherwise
  if (!otherwise) return
  if (otherwise.feed) queueFeed(state, data.feeds[otherwise.feed], now)
  if (otherwise.endAfterHours != null) {
    state.endAt = now + otherwise.endAfterHours * 60
    state.endingChoices = otherwise.endings
  }
}

// The ending chosen when a scheduled end arrives
export function scheduledEnding(state, data) {
  const choice = pick(state.endingChoices ?? [], state)
  return data.endings[choice?.ending]
}

function weightedPick(items, rand, weightOf = (item) => item.weight ?? 1) {
  const total = items.reduce((sum, item) => sum + weightOf(item), 0)
  let roll = rand() * total
  for (const item of items) {
    roll -= weightOf(item)
    if (roll <= 0) return item
  }
  return items.at(-1)
}

// Events tied to a flashpoint come up more often while it runs hot
const eventWeight = (state) => (e) =>
  ((e.weight ?? 1) * (e.hotspot ? hotspotWeight(state, e.hotspot) : 1)) /
  // Each earlier showing this game makes a card less likely to come up again
  (1 + 0.7 * (state.director.timesUsed?.[e.id] ?? 0))

// Unused, or repeatable and rested long enough since it was last played
function available(item, used, now) {
  if (!used.has(item.id)) return true
  if (!item.repeatable) return false
  return (
    now - used.get(item.id) >=
    (item.repeatAfterDays ?? DEFAULT_REPEAT_DAYS) * 1440
  )
}

export function eligibleEvents(state, data) {
  const now = state.clock.minutes
  return Object.values(data.events).filter(
    (e) =>
      !e.followUpOnly &&
      available(e, state.director.usedEvents, now) &&
      (!e.audience || e.audience.includes(state.side)) &&
      (e.weight ?? 1) > 0 &&
      !patronBound(state, e) &&
      matches(e.conditions, state),
  )
}

export function eligibleBulletins(state, data) {
  const now = state.clock.minutes
  return Object.values(data.bulletins).filter(
    (b) =>
      available(b, state.director.usedBulletins, now) &&
      (!b.audience || b.audience.includes(state.side)) &&
      matches(b.conditions, state),
  )
}

// Called once per game hour. Queues at most one bulletin and one crisis.
export function directorTick(state, data, rand = Math.random) {
  const now = state.clock.minutes
  const scripted = state.schedule.length > 0 || state.timed.length > 0

  if (
    !scripted &&
    state.director.realSinceBulletin >= MIN_BULLETIN_GAP_MS &&
    rand() < BULLETIN_CHANCE_PER_HOUR
  ) {
    const options = eligibleBulletins(state, data)
    if (options.length) {
      const bulletin = weightedPick(options, rand, eventWeight(state))
      state.director.usedBulletins.set(bulletin.id, now)
      state.director.realSinceBulletin = 0
      state.timed.push({ ...bulletin, atMinutes: now })
    }
  }

  // Pressure fades by about one point every four days
  state.director.pressure = Math.max(0, state.director.pressure - 0.01)

  if (state.card || state.schedule.length) return
  const d = state.director
  if (d.nextCrisisAt === null)
    d.nextCrisisAt = now + crisisGapHours(state, rand) * 60
  if (now < d.nextCrisisAt || d.realSinceCard < d.realGapMs) return
  const options = eligibleEvents(state, data)
  if (!options.length) {
    d.nextCrisisAt = now + 12 * 60 // nothing fits the world right now: look again later
    return
  }
  state.schedule.push({
    id: weightedPick(options, rand, eventWeight(state)).id,
    atMinutes: now,
  })
}
