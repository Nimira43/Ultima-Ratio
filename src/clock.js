// Elastic game clock: the more dangerous the world, the slower time runs.
// Game time is counted in minutes from the start of the game.

export const BANDS = {
  calm: { label: 'Calm', minutesPerSecond: 1440 }, // 1 real second ≈ 1 game day
  rising: { label: 'Rising', minutesPerSecond: 60 }, // 1 real second ≈ 1 game hour
  crisis: { label: 'Crisis', minutesPerSecond: 1 }, // 1 real second ≈ 1 game minute
  critical: { label: 'Critical', minutesPerSecond: 1 / 30 }, // close to real time (2 game s per real s)
}

export const BAND_ORDER = ['calm', 'rising', 'crisis', 'critical']

// Players may only slow the clock down within a band, never speed it up
export const SPEEDS = [1, 0.5, 0.25]

// Background tension alone slows the clock to Rising, or to Crisis at the very top.
// Crisis and Critical speeds otherwise come from open crisis cards, so a tense
// stand-off between crises does not crawl.
export function bandFromTension(tension) {
  if (tension >= 85) return 'crisis'
  if (tension >= 30) return 'rising'
  return 'calm'
}

// Colour level for the tension gauge
export function tensionLevel(tension) {
  if (tension >= 80) return 'critical'
  if (tension >= 55) return 'crisis'
  if (tension >= 30) return 'rising'
  return 'calm'
}

// The slower (more dangerous) of two bands
export function slowerBand(a, b) {
  return BAND_ORDER.indexOf(a) >= BAND_ORDER.indexOf(b) ? a : b
}

export function createClock(startDate, ironClock) {
  return {
    start: startDate.getTime(),
    minutes: 0,
    band: 'calm',
    speed: 1,
    paused: false,
    ironClock,
    pauseCount: 0,
    pausedMs: 0,
    pauseStartedAt: 0,
  }
}

export function minutesPerRealSecond(clock) {
  return BANDS[clock.band].minutesPerSecond * clock.speed
}

// Returns the game minutes that passed
export function advanceClock(clock, realMs) {
  if (clock.paused) return 0
  const dt = (realMs / 1000) * minutesPerRealSecond(clock)
  clock.minutes += dt
  return dt
}

export function togglePause(clock, now) {
  if (clock.ironClock) return false
  if (clock.paused) {
    clock.pausedMs += now - clock.pauseStartedAt
    clock.paused = false
  } else {
    clock.paused = true
    clock.pauseCount += 1
    clock.pauseStartedAt = now
  }
  return true
}

export function gameDate(clock) {
  return new Date(clock.start + clock.minutes * 60000)
}
