// Elastic game clock: the more dangerous the world, the slower time runs.
// Game time is counted in minutes from the start of the game.

export const BANDS = {
  calm: { label: 'Calm', minutesPerSecond: 480 }, // 1 real second ≈ 8 game hours
  rising: { label: 'Rising', minutesPerSecond: 120 }, // 1 real second ≈ 2 game hours
  crisis: { label: 'Crisis', minutesPerSecond: 1 }, // 1 real second ≈ 1 game minute
  critical: { label: 'Critical', minutesPerSecond: 1 / 30 }, // close to real time (2 game s per real s)
}

export const BAND_ORDER = ['calm', 'rising', 'crisis', 'critical']

// Players may only slow the clock down within a band, never speed it up
export const SPEEDS = [1, 0.5, 0.25]

// Background tension alone slows the clock only to Rising. Crisis and Critical speeds
// come from open crisis cards, so a tense stand-off between crises never crawls.
export function bandFromTension(tension) {
  return tension >= 30 ? 'rising' : 'calm'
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
    skipping: false,
    ironClock,
    pauseCount: 0,
    pausedMs: 0,
    pauseStartedAt: 0,
  }
}

// Skipping ahead runs the clock at calm speed until the next crisis card opens
export function minutesPerRealSecond(clock) {
  if (clock.skipping) return BANDS.calm.minutesPerSecond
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
    // A game loaded from a save starts paused; that wait is not the player's pause
    if (!clock.freePause) clock.pausedMs += now - clock.pauseStartedAt
    clock.freePause = false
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
