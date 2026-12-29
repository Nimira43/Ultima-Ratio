import { rulesFor } from './rules.js'
// A middle power does not drive the great-power crisis: its patron does.
//
// In a middle-power game the patron (for Britain, the United States) meets its own
// crises in the background, the same ones a player would face on that side, and the
// computer decides them. The player sees each as news from the patron's capital, and
// lives with what follows: the patron's posture, the adversaries' answers, the
// tension. The player's own crises are about how much Britain goes along with it.
//
// Crises that end a game (launch warnings) never happen in the background: a middle
// power meets those as its own crises.

import { characterOf } from './leaders.js'
import { matches, resolveChance } from './conditions.js'
import { applyEffects, outcomeFor } from './effects.js'
import { resolveEvent } from './variants.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const CALM_DAYS = 14
const BACKGROUND_MAX_RUNG = 4

const endsGame = (def) =>
  def.options.some(
    (o) => o.outcome?.ending || o.ifTrue?.ending || o.ifFalse?.ending,
  )

export function initPatron(state, data) {
  const patron = rulesFor(state, data).patron
  if (!patron) return
  state.patronCrises = { next: 24 + Math.random() * 24, used: new Map() }
}

// About as often as a player on that side meets crises: a day or so apart,
// closer together as the world grows tenser
function nextGap(state, rand) {
  return (36 - 0.25 * state.tension) * (0.6 + 0.8 * rand())
}

// How hard an option pushes the world, judged by what it does if things go badly
function push(option) {
  const o = option.outcome ?? option.ifTrue ?? {}
  const e = o.effects ?? {}
  return (
    (e.tension ?? 0) +
    3 * (e.rung ?? 0) +
    2 * Object.keys(e.rivals ?? {}).length
  )
}

function eligible(state, data, patron, now) {
  const used = state.patronCrises.used
  const out = []
  for (const raw of Object.values(data.allEvents ?? data.events)) {
    const def = resolveEvent(raw, patron)
    if (!def || !def.audience?.includes(patron)) continue
    if (def.followUpOnly || (def.weight ?? 1) <= 0 || endsGame(def)) continue
    const last = used.get(def.id)
    if (
      last != null &&
      !(def.repeatable && now - last >= (def.repeatAfterDays ?? 30) * 1440)
    )
      continue
    if (!matches(def.conditions, state)) continue
    out.push(def)
  }
  return out
}

// What a patron's decision does to the world a middle power lives in. Its own home
// front, economy and allies are its business; posture and tension are everyone's.
function worldEffects(state, patron, effects = {}, scale = 0.7) {
  // Background crises move the world, but less sharply than a player's: the big
  // escalations come from each power's doctrine, not from a single decision
  const out = {}
  if (effects.tension) out.tension = Math.round(effects.tension * scale)
  if (effects.hotspots)
    out.hotspots = Object.fromEntries(
      Object.entries(effects.hotspots).map(([k, v]) => [k, Math.round(v / 2)]),
    )
  const cap = (rung) => Math.min(rung, BACKGROUND_MAX_RUNG)
  if (effects.rung)
    state.rivals[patron] = clamp(
      Math.max(state.rivals[patron], cap(effects.rung)),
      1,
      10,
    )
  for (const [who, rung] of Object.entries(effects.rivals ?? {})) {
    if (who in state.rivals)
      state.rivals[who] = Math.max(state.rivals[who], cap(rung))
  }
  return out
}

// Called once per game hour
export function patronTick(state, data, log, rand = Math.random) {
  const pc = state.patronCrises
  if (!pc) return
  pc.next -= 1
  if (pc.next > 0) return
  pc.next = nextGap(state, rand)

  const patron = rulesFor(state, data).patron
  const now = state.clock.minutes
  const options = eligible(state, data, patron, now)
  if (!options.length) return
  const total = options.reduce((s, d) => s + (d.weight ?? 1), 0)
  let roll = rand() * total
  const def =
    options.find((d) => (roll -= d.weight ?? 1) <= 0) ?? options.at(-1)
  pc.used.set(def.id, now)

  // The patron's government is not yours: usually it takes the default, sometimes
  // the hard line, now and then something else. Advice it has just taken from you
  // (the "counselled_caution" flag) makes it more careful for a fortnight.
  if (state.flags.has('counselled_caution')) {
    state.flags.delete('counselled_caution')
    pc.calmUntil = now + CALM_DAYS * 1440
  }
  // Each patron has its own temperament (rules.patronHawk, rules.backgroundScale)
  const rules = rulesFor(state, data)
  // ...and a new leader in the patron's capital changes it (leaders.js)
  const hawk =
    now < (pc.calmUntil ?? 0)
      ? 0.05
      : Math.min(
          0.32,
          (rules.patronHawk ?? 0.2) *
            characterOf(state, rules.patron).patronHawk,
        )
  const r = rand()
  const option =
    r < 0.6
      ? def.options.find((o) => o.id === def.defaultOption)
      : r < 0.6 + hawk
        ? [...def.options].sort((a, b) => push(b) - push(a))[0]
        : def.options[Math.floor(rand() * def.options.length)]
  const truth = rand() < resolveChance(def.truthChance, state)
  const outcome = outcomeFor(option, truth)
  applyEffects(
    state,
    worldEffects(state, patron, outcome.effects, rules.backgroundScale ?? 0.7),
  )

  const name =
    rulesFor(state, data).rivalNames?.[patron] ?? data.powers[patron].name
  log({
    kind: 'rival',
    text: `${def.title}: ${option.label.replace(/\.$/, '')}.`,
    src: `${name} decides`,
  })
}
