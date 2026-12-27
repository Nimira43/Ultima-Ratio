// Leaders: the other great powers can change leader during a game.
//
// Every great power you do not play has a leader with a character: a pragmatist at
// the start, then perhaps a hawk or a reformer after a change. Changes come at moments
// that fit each system (a sudden succession in Moscow, a Central Committee plenum in
// Beijing, a resignation in Washington), at most once per power per game.
//
// What comes next depends on the moment: a world in crisis tends to throw up hawks,
// and a power whose reputation has collapsed tends to turn to a reformer. The
// character changes how that power behaves (sim.js rivalsAct, patron.js) and raises
// the flag new_leader_<power>_<character>, which brings up a card (events/leaders).

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const GREAT = ['nato', 'russia', 'china']

export const CHARACTERS = {
  pragmatist: { word: 'Pragmatic', escalate: 1, deescalate: 1, patronHawk: 1 },
  hawk: { word: 'Hawkish', escalate: 1.4, deescalate: 0.6, patronHawk: 1.6 },
  reformer: {
    word: 'Reforming',
    escalate: 0.55,
    deescalate: 1.7,
    patronHawk: 0.4,
  },
}

// Fictional names only
const NAMES = {
  nato: [
    'Caroline Whitfield',
    'Daniel Okafor',
    'Margaret Hale',
    'Thomas Reyes',
    'Ellen Marsh',
  ],
  russia: [
    'Arkady Voronin',
    'Pavel Lebedinsky',
    'Yuri Sokolin',
    'Nikolai Zarubin',
    'Gennady Orlik',
  ],
  china: [
    'Wen Jiaqing',
    'Liang Shuo',
    'Zhou Hanming',
    'Gao Yiren',
    'Tang Weiguo',
  ],
}

const TITLES = {
  nato: 'President',
  russia: 'President',
  china: 'General Secretary',
}

// How each system changes leader
const MOMENTS = {
  nato: [
    'The President resigns after a sudden collapse in health. The Vice President, {name}, is sworn in within the hour.',
    'Facing impeachment, the President steps down. {name} takes the oath of office.',
  ],
  russia: [
    'The Kremlin announces that the President has died suddenly. Within a day the Security Council names {name} as acting President.',
    'The President is seen in public less and less, then not at all. A short statement names {name} as his successor.',
  ],
  china: [
    'An unscheduled Central Committee plenum ends with a new General Secretary: {name}.',
    'State media announce that the General Secretary has stepped down "for reasons of health". {name} takes his place.',
  ],
}

const DESCRIBE = {
  hawk: '{name} comes from the security establishment and promises to stand firm.',
  pragmatist:
    '{name} is a careful operator who says little about foreign policy.',
  reformer:
    '{name} talks of a new start with the world and of easing the confrontation.',
}

// The great powers whose leaders can change: every great power you do not play
const leaderPowers = (state) => GREAT.filter((p) => p !== state.side)

export function initLeaders(state, rand = Math.random) {
  const leaders = {}
  for (const p of leaderPowers(state)) {
    leaders[p] = {
      character: 'pragmatist',
      name: null,
      // Most long games see one change somewhere, few see one everywhere
      changeAt: 24 * (40 + 160 * rand()),
      changed: false,
    }
  }
  state.leaders = { powers: leaders, changes: [] }
}

export const characterOf = (state, power) =>
  CHARACTERS[state.leaders?.powers[power]?.character ?? 'pragmatist']

function pickCharacter(state, power, rand) {
  const rep = state.reputation?.scores[power] ?? 60
  const w = {
    hawk: 0.35 + (state.tension > 60 ? 0.3 : 0) + (rep > 60 ? 0.1 : 0),
    pragmatist: 0.3,
    reformer: 0.3 + (rep < 40 ? 0.4 : 0) + (state.tension < 35 ? 0.1 : 0),
  }
  let r = rand() * (w.hawk + w.pragmatist + w.reformer)
  for (const [c, v] of Object.entries(w)) if ((r -= v) <= 0) return c
  return 'pragmatist'
}

// Called once per game hour
export function stepLeaders(state, data, log, rand = Math.random) {
  if (!state.leaders) return
  const now = state.clock.minutes / 60
  for (const [power, L] of Object.entries(state.leaders.powers)) {
    if (L.changed || now < L.changeAt) continue
    L.changed = true
    const character = pickCharacter(state, power, rand)
    const pool = NAMES[power]
    const name = pool[Math.floor(rand() * pool.length)]
    const moments = MOMENTS[power]
    const moment = moments[Math.floor(rand() * moments.length)]
    L.character = character
    L.name = name
    state.leaders.changes.push({
      power,
      name,
      character,
      atMinutes: state.clock.minutes,
    })
    log({
      kind: 'alert',
      text: `${moment.replace('{name}', name)} ${DESCRIBE[character].replace('{name}', name)}`,
      src: 'Breaking',
    })
    // A new leader brings a fresh start abroad, unless they arrive as a hawk
    const rep = state.reputation?.scores
    if (rep?.[power] != null && character !== 'hawk')
      rep[power] = clamp(rep[power] + (60 - rep[power]) * 0.5, 0, 100)
    // Hawks make their mark early; reformers stand down
    if (state.rivals[power] != null) {
      if (character === 'hawk')
        state.rivals[power] = Math.min(state.rivals[power] + 1, 6)
      if (character === 'reformer')
        state.rivals[power] = Math.max(state.rivals[power] - 1, 1)
    }
    state.tension = clamp(
      state.tension +
        (character === 'hawk' ? 6 : character === 'reformer' ? -5 : 2),
      0,
      100,
    )
    state.flags.add(`new_leader_${power}_${character}`)
  }
}

export const leaderTitle = (power) => TITLES[power]
