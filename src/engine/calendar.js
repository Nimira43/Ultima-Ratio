// The US electoral calendar. Your president is in a first term and can run again.
//   election day      the first Tuesday after the first Monday in November, every 4 years
//   inauguration      noon on 20 January after the election, when a term ends
// Win the election and you serve a second term; lose and you are a lame duck until
// your successor takes office, and rivals test you more readily in the meantime.
// Sides whose rules have no elections (Russia, China) have no calendar.

const REMINDER_DAYS = [180, 90, 30, 7, 1]

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const fill = (template, values) =>
  template.replace(/\{(\w+)\}/g, (_, key) => values[key] ?? '')

export function electionDay(year) {
  const nov1 = new Date(year, 10, 1)
  const firstMonday = 1 + ((8 - nov1.getDay()) % 7)
  return new Date(year, 10, firstMonday + 1, 21, 0) // results by 9pm
}

const inauguration = (year) => new Date(year, 0, 20, 12, 0)

export function initCalendar(state, data, start) {
  if (!data.powers[state.side].rules.elections) {
    state.calendar = null
    return
  }
  let year = start.getFullYear()
  while (year % 4 !== 0 || electionDay(year) <= start) year += 1
  const toMinutes = (date) => (date - start) / 60000
  state.calendar = {
    term: 1,
    lameDuck: false,
    electionYear: year,
    electionAt: toMinutes(electionDay(year)),
    termEndsAt: toMinutes(inauguration(year + 1)),
    secondTermEndsAt: toMinutes(inauguration(year + 5)),
    remindersSent: new Set(),
    result: null,
  }
}

// Minutes until the next thing that matters on the calendar, for the top bar
export function nextMilestone(state) {
  const c = state.calendar
  if (!c) return null
  const now = state.clock.minutes
  if (c.term === 1 && !c.result)
    return { label: 'Election', minutes: c.electionAt - now }
  if (c.lameDuck) return { label: 'Handover', minutes: c.termEndsAt - now }
  return { label: 'Term ends', minutes: c.secondTermEndsAt - now }
}

// Called once per game hour. Returns an ending id when the calendar ends the game.
export function calendarTick(state, data, log, rand = Math.random) {
  const c = state.calendar
  if (!c) return null
  const now = state.clock.minutes
  const texts = data.reactions.sides[state.side].calendar

  if (c.term === 1 && !c.result) {
    for (const days of REMINDER_DAYS) {
      if (!c.remindersSent.has(days) && c.electionAt - now <= days * 1440) {
        c.remindersSent.add(days)
        log({ kind: 'system', text: fill(texts.reminder, { days }) })
      }
    }
    if (now >= c.electionAt) {
      // Your share of the vote follows your support, with a few points of uncertainty
      const share = clamp(
        50 + (state.support - 48) * 0.6 + (rand() * 2 - 1) * 3,
        30,
        70,
      )
      const pct = share.toFixed(1)
      if (share >= 50) {
        c.result = 'won'
        c.term = 2
        state.support = clamp(state.support + 5, 0, 100)
        log({ kind: 'ally good', text: fill(texts.won, { pct }) })
      } else {
        c.result = 'lost'
        c.lameDuck = true
        log({ kind: 'ally warn', text: fill(texts.lost, { pct }) })
      }
    }
  }

  if (c.lameDuck && now >= c.termEndsAt) return 'election_lost'
  if (c.term === 2 && now >= c.secondTermEndsAt) return 'term_completed'
  return null
}
