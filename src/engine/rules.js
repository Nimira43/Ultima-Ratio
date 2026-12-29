// A side's rules, with any change of patron laid over them (realign.js).
//
// A middle power that has broken with its patron keeps all its own rules except
// the ones that name the patron: who it is, its alliance, how its standing is
// labelled, what its patron is called.

const CAPS = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
const NAMES = { nato: 'United States' }
const cache = new Map()

export function rulesFor(state, data) {
  const base = data.powers[state.side].rules
  const to = state.patronOverride
  if (!to) return base
  const key = `${state.side}>${to}`
  let rules = cache.get(key)
  if (!rules) {
    rules = {
      ...base,
      patron: to,
      alliesBloc: to,
      patronLabel: `Standing in ${CAPS[to]}`,
      rivalNames: {
        ...(base.rivalNames ?? {}),
        ...(NAMES[to] ? { [to]: NAMES[to] } : {}),
      },
      // A new patron has its own temperament, which you do not know yet
      patronHawk: 0.2,
    }
    cache.set(key, rules)
  }
  return rules
}
