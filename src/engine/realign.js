// Changing patron: a middle power's deliberate path from one great power to another.
//
// Three steps, each its own card (events/realign):
//   1. A quiet channel: secret, but every day it runs there is a chance the patron
//      finds out (realign_discovered).
//   2. Going public: a visit, a deal, a speech. Standing with the patron falls hard.
//   3. The break: the new patron's rules are laid over yours (rules.js). Your alliance,
//      standing, camp, arsenal side and map colour all follow; the old patron reacts
//      (realign_reaction), and cards written for the old patron are set aside.
//
// Routes (which great powers each middle power can turn to) are in ROUTES. Effects:
// { "realign": "<target>" } takes the next step towards that target;
// { "realign": "abort" } abandons the path.

import { rulesFor } from './rules.js'
import { recomputeCohesion } from './effects.js'

export const ROUTES = {
  uk: ['china'],
  belarus: ['nato', 'china'],
  pakistan: ['russia', 'nato'],
}
const CAPS = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

const STEP_DAYS = [8, 16] // between one step's card and the next
const DISCOVERY = 0.03 // daily chance the patron finds out about the quiet channel
const PUBLIC_STANDING = -18
const NEW_STANDING = 48
const NEW_TRUST = 45
// Belarus turned west watches for an attack from the east
const THREAT_AFTER = {
  'belarus>nato': {
    from: 'russia',
    signsFrom: 'uk',
    event: 'blr_west_launch_warning',
  },
}

// Effects carry no data, so the realign effect uses the data the game started with
let DATA = null
export function initRealign(state, data) {
  DATA = data
  if (!state.realign)
    state.realign = { target: null, step: 0, readyAt: null, done: [] }
}
export const useRealignData = (data) => (DATA = data)

// A threat definition with any change of patron laid over it (threat.js)
export function warningsFor(state, data) {
  const w = data.warnings?.[state.side]
  const o = state.threatOverride
  if (!w || !o) return w
  return {
    ...w,
    from: o.from,
    signs: data.warnings[o.signsFrom]?.signs ?? w.signs,
    event: o.event ?? w.event,
  }
}

// Cards written for a particular patron are set aside once you have left it: any
// that touch your standing, or name the old patron's capital. The generic cards
// (courting, drift, reputation, leaders, arms) work for any patron.
const GENERIC = /^(realign_|courting_|drift_|rep_|leader_|arms_)/
const CAPITAL = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
const boundCache = new Map()
export function patronBound(state, def) {
  if (!state.patronOverride) return false
  if (GENERIC.test(def.id) || def.afterRealign) return false
  const old = state.realign?.from
  const key = `${def.id}|${old}`
  if (!boundCache.has(key)) {
    const text = JSON.stringify(def)
    boundCache.set(
      key,
      text.includes('"standing"') || (old && text.includes(CAPITAL[old])),
    )
  }
  return boundCache.get(key)
}

function between([lo, hi], rand) {
  return lo + (hi - lo) * rand()
}

export function realignEffect(state, value, rand = Math.random) {
  const data = DATA
  const r = state.realign
  if (!r) return
  const flags = state.flags
  const clear = () => {
    for (const f of [...flags]) if (/^realign_(?!done)/.test(f)) flags.delete(f)
  }
  if (value === 'abort') {
    clear()
    flags.delete('realigning')
    r.target = null
    r.step = 0
    r.readyAt = null
    return
  }
  const target = value
  if (!(ROUTES[state.side] ?? []).includes(target) && !(r.target === target))
    return
  if (r.target && r.target !== target) return
  r.target = target
  r.step += 1
  clear()
  flags.add('realigning')
  flags.add(`realign_${target}_${r.step}`)
  r.done.push({ step: r.step, target, atMinutes: state.clock.minutes })
  if (r.step === 2) {
    state.standing = clamp(state.standing + PUBLIC_STANDING, 0, 100)
    state.tension = clamp(state.tension + 4, 0, 100)
  }
  if (r.step >= 3) return breakWith(state, data, target)
  r.readyAt = state.clock.minutes + between(STEP_DAYS, rand) * 24 * 60
}

function breakWith(state, data, target) {
  const old = rulesFor(state, data).patron
  state.patronOverride = target
  state.realign.from = old
  state.realign.readyAt = null
  // A new alliance: the new patron's partners, wary of a newcomer
  const self = data.powers[state.side].rules.selfAlly
  state.allies = {}
  for (const a of data.allies) {
    if (a.bloc !== target || a.id === self) continue
    state.allies[a.id] = {
      name: a.name,
      stance: a.stance,
      tie: a.tie,
      weight: a.weight ?? 1,
      trust: NEW_TRUST,
      base: NEW_TRUST,
      mood: 'steady',
    }
  }
  recomputeCohesion(state)
  state.standing = NEW_STANDING
  if (state.alignment) state.alignment.mine = target
  if (state.arms) state.arms.mine = target
  const t = THREAT_AFTER[`${state.side}>${target}`]
  if (t) state.threatOverride = t
  state.tension = clamp(state.tension + 10, 0, 100)
  // The old patron's rung rises: it will not take this quietly
  if (state.rivals[old] != null)
    state.rivals[old] = Math.min(state.rivals[old] + 1, 6)
  state.flags.delete('realigning')
  state.flags.add('realigned')
  state.flags.add(`realigned_${target}`)
  state.flags.add(`realign_reaction_${old}`)
}

// Once a day: the quiet channel may be found out; the next step comes due
export function stepRealign(state, data, log, rand = Math.random) {
  const r = state.realign
  if (!r || !r.target || state.patronOverride) return
  if (Math.round(state.clock.minutes / 60) % 24) return
  if (
    r.step === 1 &&
    !state.flags.has('realign_discovered') &&
    rand() < DISCOVERY
  ) {
    state.flags.add('realign_discovered')
    state.standing = clamp(state.standing - 10, 0, 100)
    log({
      kind: 'alert',
      text: `${CAPS[rulesFor(state, data).patron]} has found out about your channel to ${CAPS[r.target]}.`,
      src: 'Breaking',
    })
  }
  if (r.readyAt != null && state.clock.minutes >= r.readyAt) {
    state.flags.add(`realign_${r.target}_ready${r.step + 1}`)
    r.readyAt = null
  }
}

export const isRealigned = (state) => !!state.patronOverride
