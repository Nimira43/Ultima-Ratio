// The event director. For now it runs a scenario's opening feeds and schedule, and
// follows each event's "after" block. Weighted selection by conditions comes next.

import { pick, resolveChance } from './conditions.js'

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

// Called after a card is resolved without an ending
export function afterCard(state, def, data) {
  const after = def.after
  if (!after) return
  const now = state.clock.minutes

  for (const follow of after.followUps ?? []) {
    if (Math.random() < resolveChance(follow.chance ?? 1, state)) {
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
