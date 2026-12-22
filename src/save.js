// Saving and loading games.
//
// A game is saved whole: the simulation state (Sets, Maps and infinities included),
// the open crisis card (by event id, so it rebinds to the current data), and the
// last stretch of the feed. Games live in the browser's localStorage, which can be
// missing or full, so every access is guarded; a save can also be exported to a file
// and imported again, which works anywhere.
//
// Slots: three manual slots, plus one autosave that follows the game in progress.
// An Iron Clock game has only its autosave: no going back.

export const SAVE_VERSION = 1
export const MANUAL_SLOTS = ['slot1', 'slot2', 'slot3']
export const AUTO_SLOT = 'auto'
const KEY = 'ultima-ratio:saves'

// ---------- encoding ----------

function replacer(key, value) {
  if (value instanceof Set) return { __set: [...value] }
  if (value instanceof Map) return { __map: [...value] }
  if (typeof value === 'number' && !Number.isFinite(value))
    return { __num: String(value) }
  return value
}

function reviver(key, value) {
  if (value && typeof value === 'object') {
    if ('__set' in value) return new Set(value.__set)
    if ('__map' in value) return new Map(value.__map)
    if ('__num' in value) return Number(value.__num)
  }
  return value
}

// state → plain text. The open card keeps its event id, not the event itself
export function encodeGame(state, meta) {
  const card = state.card && {
    ...state.card,
    def: undefined,
    defId: state.card.def.id,
  }
  return JSON.stringify(
    { version: SAVE_VERSION, meta, state: { ...state, card } },
    replacer,
  )
}

// plain text → { meta, state }, with the card rebound to `events`.
// Throws if the text is not a save this version can read.
export function decodeGame(text, events) {
  const save = JSON.parse(text, reviver)
  if (save?.version !== SAVE_VERSION || !save.state?.clock)
    throw new Error(
      'This is not an Ultima Ratio save, or it is from another version.',
    )
  const state = save.state
  // Events may have changed since the save was made: drop what no longer exists
  state.schedule = (state.schedule ?? []).filter((s) => events[s.id])
  if (state.card) {
    const def = events[state.card.defId]
    state.card = def ? { ...state.card, def } : null
    if (state.card) delete state.card.defId
  }
  return { meta: save.meta, state }
}

// ---------- storage ----------

function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
    return true
  } catch {
    return false
  }
}

export function storageWorks() {
  try {
    const probe = `${KEY}:probe`
    localStorage.setItem(probe, '1')
    localStorage.removeItem(probe)
    return true
  } catch {
    return false
  }
}

// [{ slot, meta }] for every saved slot, newest first
export function listSaves() {
  const all = readAll()
  return Object.entries(all)
    .map(([slot, text]) => {
      try {
        return { slot, meta: JSON.parse(text).meta }
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.meta.savedAt ?? 0) - (a.meta.savedAt ?? 0))
}

export function writeSlot(slot, text) {
  const all = readAll()
  all[slot] = text
  return writeAll(all)
}

export function readSlot(slot) {
  return readAll()[slot] ?? null
}

export function deleteSlot(slot) {
  const all = readAll()
  delete all[slot]
  writeAll(all)
}
