// Loads every data file. Events, feeds and scenarios are found automatically:
// drop a new JSON file into its folder and it is part of the game.

import endings from '../data/endings.json'
import powers from '../data/powers.json'
import allies from '../data/allies.json'
import rungs from '../data/rungs.json'
import reactions from '../data/reactions.json'

const eventFiles = import.meta.glob('../data/events/**/*.json', {
  eager: true,
  import: 'default',
})
const feedFiles = import.meta.glob('../data/feeds/*.json', {
  eager: true,
  import: 'default',
})
const scenarioFiles = import.meta.glob('../data/scenarios/*.json', {
  eager: true,
  import: 'default',
})

// Keyed by id, keeping each file's path for error messages
function index(files) {
  const byId = {}
  const fileOf = {}
  const duplicates = []
  for (const [path, data] of Object.entries(files)) {
    const file = path.replace('../data/', '')
    if (data.id in byId)
      duplicates.push(
        `${file}: duplicate id "${data.id}" (also in ${fileOf[data.id]})`,
      )
    byId[data.id] = data
    fileOf[data.id] = file
  }
  return { byId, fileOf, duplicates }
}

const events = index(eventFiles)
const feeds = index(feedFiles)
const scenarios = index(scenarioFiles)

export const DATA = {
  events: events.byId,
  feeds: feeds.byId,
  scenarios: scenarios.byId,
  endings,
  powers,
  allies,
  rungs,
  reactions,
  files: {
    events: events.fileOf,
    feeds: feeds.fileOf,
    scenarios: scenarios.fileOf,
  },
  duplicates: [
    ...events.duplicates,
    ...feeds.duplicates,
    ...scenarios.duplicates,
  ],
}
