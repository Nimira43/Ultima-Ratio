import { initRealign } from './engine/realign.js'
import { initAlignment } from './engine/alignment.js'
import { initReputation, reputationWord } from './engine/reputation.js'
import { initLeaders, CHARACTERS } from './engine/leaders.js'
import {
  initArms,
  arsenalWord,
  knownArsenal,
  ARSENAL_WORDS,
} from './engine/arms.js'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-400-italic.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-700.css'
import './style.css'
import {
  BANDS,
  BAND_ORDER,
  bandFromTension,
  tensionLevel,
  slowerBand,
  createClock,
  advanceClock,
  togglePause,
  gameDate,
  minutesPerRealSecond,
} from './clock.js'
import { DATA, useSide } from './engine/loader.js'
import { hotspotWord, loyaltyWord, reviewWorld } from './engine/world.js'
import {
  AUTO_SLOT,
  MANUAL_SLOTS,
  decodeGame,
  deleteSlot,
  encodeGame,
  listSaves,
  readSlot,
  storageWorks,
  writeSlot,
} from './save.js'
import { validate } from './engine/validate.js'
import { resolveChance } from './engine/conditions.js'
import { applyEffects, applyOutcome, outcomeFor } from './engine/effects.js'
import {
  startScenario,
  afterCard,
  scheduledEnding,
  initDirector,
  cardOpened,
  directorTick,
} from './engine/director.js'
import {
  initSim,
  stepHour,
  reviewAllies,
  raisePosture,
  standDown,
  raiseStatus,
  standDownStatus,
  applyIndecision,
  consensusNeeded,
  rulesFor,
  rivalIds,
  standingWord,
  powerName,
} from './engine/sim.js'
import { initCalendar, calendarTick, nextMilestone } from './engine/calendar.js'
import { createMap } from './map.js'
import { sound } from './audio.js'

// The side chosen on the title screen (remembered between games)
let chosenSide = 'nato'
const scenarioFor = (side) =>
  Object.values(DATA.scenarios).find((s) => s.side === side)

const $ = (sel) => document.querySelector(sel)

const el = {
  date: $('#game-date'),
  calendar: $('#calendar'),
  band: $('#band'),
  gaugeFill: $('#gauge-fill'),
  gaugeText: $('#gauge-text'),
  pause: $('#pause'),
  skip: $('#skip'),
  speeds: $('#speeds'),
  feed: $('#feed-list'),
  status: $('#status-list'),
  cardLayer: $('#card-layer'),
  pauseOverlay: $('#pause-overlay'),
  banner: $('#banner'),
  toast: $('#toast'),
  screen: $('#screen'),
  canvas: $('#map'),
  save: $('#save'),
  savePanel: $('#save-panel'),
}

const map = createMap(el.canvas, DATA)
let state = null
let last = performance.now()
let bannerTimer = 0
let toastTimer = 0

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// ---------- data check (dev only) ----------

const report = import.meta.env.DEV
  ? validate(DATA)
  : { errors: [], warnings: [] }
for (const w of report.warnings) console.warn(`[data] ${w}`)
for (const e of report.errors) console.error(`[data] ${e}`)
if (import.meta.env.DEV) {
  console.info(
    `[data] ${Object.keys(DATA.events).length} events, ${Object.keys(DATA.feeds).length} feeds, ` +
      `${report.errors.length} errors, ${report.warnings.length} warnings`,
  )
}
// For tests in development only: window.__ur.state()
if (import.meta.env.DEV)
  window.__ur = {
    state: () => state,
    data: DATA,
    finish: (id) => finish(DATA.endings[id]),
  }

// ---------- state ----------

function newState(side, ironClock) {
  const scenario = scenarioFor(side)
  const power = DATA.powers[scenario.side]
  const start = new Date()
  start.setHours(scenario.startHour ?? 6, 0, 0, 0)
  const s = {
    phase: 'playing', // playing | resolving | ended
    clock: createClock(start, ironClock),
    side: scenario.side,
    tension: scenario.startTension,
    peakTension: scenario.startTension,
    estimate: scenario.startTension,
    estimateAt: -Infinity,
    ...power.start,
    rivals: Object.fromEntries(
      rivalIds(DATA, scenario.side).map((id) => [
        id,
        DATA.powers[id].start.rung,
      ]),
    ),
    flags: new Set(),
    timed: [],
    schedule: [],
    card: null,
    decisions: [],
    endAt: null,
    endingChoices: null,
    simCarry: 0,
    // Identifies this game across its saves; the feed is kept so a save can restore it
    gameId: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    feedLog: [],
    lastAutosaveAt: 0,
  }
  useSide(scenario.side)
  initSim(s, DATA)
  initCalendar(s, DATA, start)
  initDirector(s)
  startScenario(s, scenario, DATA)
  // Dev only: ?event=<id> brings that event in one game hour after you take office
  const testEvent =
    import.meta.env.DEV && new URLSearchParams(location.search).get('event')
  if (testEvent && DATA.events[testEvent])
    s.schedule.unshift({ id: testEvent, atMinutes: 60 })
  return s
}

// Analysts see tension through noise; refreshed every 6 game hours or after a decision
function refreshEstimate() {
  const noise = (Math.random() * 2 - 1) * 8
  state.estimate = clamp(Math.round(state.tension + noise), 0, 100)
  state.estimateAt = state.clock.minutes
}

// ---------- simulation ----------

function update(realMs) {
  const dt = advanceClock(state.clock, realMs)
  if (dt === 0) return
  if (!state.card) state.director.realSinceCard += realMs
  // Skipping means "bring on the next crisis": no need to wait out the real-time breather
  if (state.clock.skipping) state.director.realSinceCard = Infinity
  state.director.realSinceBulletin += realMs
  const now = state.clock.minutes

  // Timed reports
  while (state.timed.length && now >= state.timed[0].atMinutes) {
    const item = state.timed.shift()
    applyEffects(state, item.effects)
    pushFeed({ text: item.text, src: item.src, conf: item.conf })
    reviewAllies(state, DATA, logSim)
  }

  // The simulation runs once per game hour
  if (runSim(dt)) return

  // Scheduled crisis cards. A card opened this frame starts its countdown next
  // frame, so a frame's worth of fast background time never eats into it
  const cardBefore = state.card
  if (!state.card) {
    const due = state.schedule.findIndex((s) => now >= s.atMinutes)
    if (due !== -1) openCard(state.schedule.splice(due, 1)[0].id)
  }

  // Card countdown: doing nothing is a decision
  if (state.card && state.card === cardBefore) {
    state.card.remaining -= dt
    if (state.card.remaining <= 0)
      resolveCard(state.card.def.defaultOption, true)
  }

  if (state.phase === 'playing' && state.endAt !== null && now >= state.endAt) {
    finish(scheduledEnding(state, DATA))
    return
  }
  if (state.phase === 'playing' && now - state.estimateAt >= 360)
    refreshEstimate()
  if (state.phase === 'playing' && now - state.lastAutosaveAt >= 24 * 60)
    autosave()
  updateBand()
}

// Advances the hourly simulation; returns true if it ended the game
function runSim(minutes) {
  state.simCarry += minutes
  while (state.simCarry >= 60) {
    state.simCarry -= 60
    const ending =
      stepHour(state, DATA, logSim) ?? calendarTick(state, DATA, logSim)
    if (ending) {
      finish(DATA.endings[ending])
      return true
    }
    directorTick(state, DATA)
  }
  return false
}

// Simulation messages go to the feed
function logSim(entry) {
  pushFeed({ kind: entry.kind, text: entry.text, src: entry.src })
}

function updateBand() {
  const fromTension = bandFromTension(state.tension)
  const band = state.card
    ? slowerBand(state.card.def.band, fromTension)
    : fromTension
  if (band === state.clock.band) return
  const slowing =
    BAND_ORDER.indexOf(band) > BAND_ORDER.indexOf(state.clock.band)
  state.clock.band = band
  showBanner(
    `${slowing ? 'Clock slowing' : 'Clock speeding up'} · ${BANDS[band].label}`,
    band,
  )
}

// ---------- crisis cards ----------

function openCard(id) {
  const def = DATA.events[id]
  cardOpened(state, id)
  state.director.realSinceCard = 0
  state.clock.skipping = false
  state.card = {
    def,
    truth: Math.random() < resolveChance(def.truthChance, state),
    remaining: def.deadlineMinutes,
    confidence: def.confidence,
    intel: [],
    used: new Set(),
  }
  pushFeed({
    kind: `alert ${def.band}`,
    text: def.title,
    src: def.source,
    conf: confidenceWord(def.confidence),
  })
  if (def.band === 'critical') sound.alarm()
  else sound.alert()
  renderCard()
  updateBand()
}

function runInfoAction(card, action) {
  if (action.type === 'sensor') {
    const accurate = Math.random() < action.accuracy
    const positive = accurate ? card.truth : !card.truth
    card.confidence = Math.max(card.confidence, action.confidence)
    return positive ? action.positive : action.negative
  }
  const outcome = outcomeFor(action, card.truth)
  applyOutcome(state, outcome)
  reviewAllies(state, DATA, logSim)
  return outcome.text
}

function infoAction(id) {
  const card = state.card
  if (!card || card.used.has(id) || state.phase !== 'playing') return
  const action = (card.def.infoActions ?? []).find((a) => a.id === id)
  card.used.add(id)
  // Information costs time: the deadline shrinks and the world moves on
  card.remaining -= action.cost
  state.clock.minutes += action.cost
  state.simCarry += action.cost
  card.intel.push({ label: action.label, text: runInfoAction(card, action) })
  sound.click()
  renderCardIntel()
  if (card.remaining <= 0) resolveCard(card.def.defaultOption, true)
}

function resolveCard(optionId, timedOut) {
  const card = state.card
  if (!card || state.phase !== 'playing') return
  const option = card.def.options.find((o) => o.id === optionId)
  const outcome = outcomeFor(option, card.truth)
  applyOutcome(state, outcome)
  reviewAllies(state, DATA, logSim)
  state.decisions.push({
    when: gameDate(state.clock),
    title: card.def.title,
    choice: option.label,
    timedOut,
    // What it really was, told only in the final report
    reveal: card.def.reveal?.[card.truth ? 'true' : 'false'],
  })
  state.card = null
  el.cardLayer.innerHTML = ''
  // A decision can push a flashpoint over the edge, or calm a war
  reviewWorld(state, DATA, logSim)
  queueMicrotask(autosave)
  if (timedOut)
    pushFeed({
      kind: 'system',
      text: `No decision in time. ${card.def.timeoutNote}`,
    })
  pushFeed({ kind: 'outcome', text: outcome.text })
  if (timedOut) applyIndecision(state, DATA, logSim, card.def)
  showToast(outcome.text)
  refreshEstimate()

  if (outcome.ending) {
    state.phase = 'resolving'
    setTimeout(() => finish(DATA.endings[outcome.ending]), 6000)
    return
  }
  afterCard(state, card.def, DATA)
  updateBand()
}

// ---------- pause and speed ----------

function onSkip() {
  if (!state || state.phase !== 'playing' || state.card) return
  state.clock.skipping = !state.clock.skipping
  if (state.clock.skipping && state.clock.paused)
    togglePause(state.clock, performance.now())
}

function onPause() {
  if (!state || state.phase !== 'playing') return
  if (togglePause(state.clock, performance.now())) sound.pause()
}

function setSpeed(speed) {
  if (!state) return
  state.clock.speed = speed
}

// ---------- rendering ----------

function confidenceWord(c) {
  if (c >= 80) return 'high'
  if (c >= 60) return 'medium'
  return 'low'
}

function fmtDate(d, withSeconds = false) {
  const day = d.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
  const opts = { hour: '2-digit', minute: '2-digit' }
  if (withSeconds) opts.second = '2-digit'
  return `${day} · ${d.toLocaleTimeString('en-GB', opts)}`
}

function fmtCountdown(minutes) {
  const total = Math.max(0, Math.ceil(minutes * 60))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function fmtCost(minutes) {
  return Number.isInteger(minutes)
    ? `${minutes} min`
    : `${Math.round(minutes * 60)} s`
}

function fmtDuration(ms) {
  const s = Math.round(ms / 1000)
  const m = Math.floor(s / 60)
  return m ? `${m} min ${s % 60} s` : `${s} s`
}

function fmtGameSpan(minutes) {
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  return `${days} ${days === 1 ? 'day' : 'days'}, ${hours} ${hours === 1 ? 'hour' : 'hours'}`
}

function pushFeed(entry) {
  const at = gameDate(state.clock)
  const meta = [
    fmtDate(at),
    entry.src,
    entry.conf && `confidence ${entry.conf}`,
  ]
    .filter(Boolean)
    .join(' · ')
  const item = { kind: entry.kind || 'report', meta, text: entry.text }
  state.feedLog.push(item)
  if (state.feedLog.length > FEED_KEEP) state.feedLog.shift()
  el.feed.prepend(feedItem(item))
  sound.click()
}

const FEED_KEEP = 80

function feedItem({ kind, meta, text }) {
  const li = document.createElement('li')
  li.className = `feed-item ${kind}`
  li.innerHTML = `<div class="feed-meta">${meta}</div><div class="feed-text">${text}</div>`
  return li
}

function showBanner(text, band) {
  el.banner.textContent = text
  el.banner.className = `show band-${band}`
  clearTimeout(bannerTimer)
  bannerTimer = setTimeout(() => (el.banner.className = ''), 2600)
}

function showToast(text) {
  el.toast.textContent = text
  el.toast.className = 'show'
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (el.toast.className = ''), 7000)
}

function renderCard() {
  const { def } = state.card
  el.cardLayer.innerHTML = `
    <article class="card card-${def.band}">
      <div class="card-timer"><div class="card-timer-fill" id="timer-fill"></div></div>
      <header class="card-head">
        <div>
          <span class="card-kicker">${BANDS[def.band].label} · ${def.regionLabel ?? DATA.regions[def.region].label}</span>
          <h2>${def.title}</h2>
        </div>
        <div class="card-countdown">
          <span id="countdown"></span>
          <small id="countdown-real"></small>
        </div>
      </header>
      <p class="card-brief">${def.briefing}</p>
      <p class="card-source">Source: ${def.source} · <span id="card-confidence"></span></p>
      <ul class="card-intel" id="card-intel"></ul>
      ${
        def.infoActions?.length
          ? `<section class="card-section">
        <h3>Find out more <span>costs time</span></h3>
        <div class="info-actions">
          ${(def.infoActions ?? [])
            .map(
              (a) =>
                `<button class="info" data-info="${a.id}">${a.label}<span class="cost">−${fmtCost(a.cost)}</span></button>`,
            )
            .join('')}
        </div>
      </section>`
          : ''
      }
      <section class="card-section">
        <h3>Decide</h3>
        <div class="options">
          ${def.options
            .map(
              (o) =>
                `<button class="option" data-option="${o.id}"><span class="option-label">${o.label}</span><span class="option-advice">${o.advice}</span></button>`,
            )
            .join('')}
        </div>
      </section>
      <p class="card-default">${def.defaultNote}</p>
    </article>`
  renderCardIntel()
}

function renderCardIntel() {
  const card = state.card
  if (!card) return
  $('#card-confidence').textContent =
    `confidence ${confidenceWord(card.confidence)}`
  $('#card-intel').innerHTML = card.intel
    .map((i) => `<li><span>${i.label}</span>${i.text}</li>`)
    .join('')
  for (const btn of el.cardLayer.querySelectorAll('[data-info]')) {
    btn.disabled = card.used.has(btn.dataset.info)
  }
}

function renderCardTimer() {
  const card = state.card
  if (!card) return
  const fraction = clamp(card.remaining / card.def.deadlineMinutes, 0, 1)
  $('#timer-fill').style.width = `${fraction * 100}%`
  $('#countdown').textContent = fmtCountdown(card.remaining)
  const realSeconds = Math.ceil(
    card.remaining / minutesPerRealSecond(state.clock),
  )
  $('#countdown-real').textContent = state.clock.paused
    ? 'paused'
    : `≈ ${realSeconds} s real time`
}

function renderTopbar() {
  const { clock } = state
  const tight = clock.band === 'crisis' || clock.band === 'critical'
  el.date.textContent = fmtDate(gameDate(clock), tight)
  const milestone = nextMilestone(state)
  el.calendar.textContent = milestone
    ? `${milestone.label} in ${Math.max(0, Math.ceil(milestone.minutes / 1440))} d`
    : ''
  el.band.textContent = BANDS[clock.band].label
  el.band.className = `band band-${clock.band}`
  el.gaugeFill.style.width = `${state.estimate}%`
  el.gaugeFill.className = `gauge-fill band-${tensionLevel(state.estimate)}`
  el.gaugeText.textContent = `~${state.estimate}`

  if (clock.ironClock) {
    el.pause.textContent = 'Iron Clock'
    el.pause.disabled = true
  } else {
    el.pause.textContent = clock.paused ? 'Resume · Space' : 'Pause · Space'
    el.pause.disabled = state.phase !== 'playing'
  }
  el.pause.classList.toggle('active', clock.paused)
  el.skip.disabled = state.phase !== 'playing' || !!state.card
  el.skip.classList.toggle('active', clock.skipping)
  el.skip.textContent = clock.skipping ? '» Skipping…' : '» Skip ahead'
  for (const btn of el.speeds.children) {
    btn.classList.toggle('active', Number(btn.dataset.speed) === clock.speed)
  }
  el.pauseOverlay.hidden = !clock.paused
}

const RUNG_BAND = (n) => (n >= 8 ? 'critical' : n >= 5 ? 'crisis' : 'calm')

function ladder(rung, small = false) {
  const cells = DATA.rungs
    .map(
      (_, i) => `<i class="${i < rung ? `on ${RUNG_BAND(i + 1)}` : ''}"></i>`,
    )
    .join('')
  return `<div class="ladder${small ? ' small' : ''}">${cells}</div>`
}

// The panel is built once per game; each frame only updates what changed, so
// the posture buttons are never replaced under the player's pointer
function buildStatus() {
  const rules = rulesFor(state, DATA)
  el.status.innerHTML = `
    <section class="st">
      <h3>Your posture</h3>
      <div data-st="ladder"></div>
      <div class="st-value"><span data-st="rung"></span> <small data-st="rungNum"></small></div>
      <div class="posture-actions">
        <button data-posture="raise" title="Tension rises. Firm allies approve; cautious and independent allies object, more so the higher you go. Rung 5 and above needs allied consent.">▲ Raise</button>
        <button data-posture="down" title="Takes ${rules.posture.standDownHours} hours. Tension falls. Looks weak at home if rivals stay higher; firm allies object.">▼ Stand down</button>
      </div>
      <p class="st-note" data-st="note"></p>
      ${DATA.powers[state.side].middle ? '' : '<div class="rival-rep arsenal-line" data-st="arsenal"></div>'}
    </section>
    ${
      rules.patron
        ? `<section class="st patron">
      <h3 data-st="patronLabel">${rules.patronLabel}</h3>
      <div class="hotspot" data-st="standingRow"><span>Your standing</span><small data-st="standing"></small></div>
      <div class="rival-rep" data-st="patronLeader"></div>
      <p class="st-note">You cannot stop their decisions, only influence them.</p>
    </section>`
        : ''
    }
    <section class="st">
      <h3>Other powers (assessed)</h3>
      <div data-st="rivals"></div>
    </section>
    <section class="st">
      <h3>Flashpoints</h3>
      <div data-st="hotspots"></div>
    </section>
    <section class="st">
      <h3>Home front</h3>
      <div class="metric"><span>${rules.homeLabel}</span><b data-st="support"></b></div>
      <div class="meter" data-st="supportMeter"><span></span></div>
      <div class="metric"><span>Economy</span><b data-st="economy"></b></div>
      <div class="meter" data-st="economyMeter"><span></span></div>
    </section>
    <section class="st">
      <h3>${rules.allianceLabel}</h3>
      <div class="metric"><span>Cohesion</span><b data-st="cohesion"></b></div>
      <div class="meter" data-st="cohesionMeter"><span></span></div>
      <div class="hotspot" data-st="repRow"><span>Reputation abroad</span><small data-st="rep"></small></div>
      <div data-st="strained"></div>
    </section>
    <section class="st" data-st="bargainsBox">
      <h3>Bargains</h3>
      <div data-st="bargains"></div>
    </section>
    <section class="st record">
      <div class="metric"><span>Decisions</span><b data-st="decisions"></b></div>
      <div class="metric"><span>Pauses</span><b data-st="pauses"></b></div>
    </section>`
  statusParts = Object.fromEntries(
    [...el.status.querySelectorAll('[data-st]')].map((node) => [
      node.dataset.st,
      node,
    ]),
  )
  statusParts.raise = el.status.querySelector('[data-posture="raise"]')
  statusParts.down = el.status.querySelector('[data-posture="down"]')
}

let statusParts = null
const statusCache = new Map()

function setPart(key, value, prop = 'innerHTML') {
  const cacheKey = `${key}.${prop}`
  if (statusCache.get(cacheKey) === value) return
  statusCache.set(cacheKey, value)
  if (prop === 'width') statusParts[key].firstElementChild.style.width = value
  else if (prop === 'disabled') statusParts[key].disabled = value
  else if (prop === 'low') statusParts[key].classList.toggle('low', value)
  else statusParts[key][prop] = value
}

function setMeter(key, value, warnBelow) {
  const v = Math.round(value)
  setPart(key, `${v}%`, 'width')
  setPart(key, v < warnBelow, 'low')
}

function renderStatus() {
  const { clock } = state
  const raise = raiseStatus(state)
  const down = standDownStatus(state)
  const nextNeed = consensusNeeded(state, DATA, state.rung + 1)
  const strained = Object.values(state.allies)
    .filter((a) => a.tie === 'member' && a.mood !== 'steady')
    .sort((a, b) => a.trust - b.trust)
    .slice(0, 4)

  setPart('ladder', ladder(state.rung))
  setPart('rung', DATA.rungs[state.rung - 1], 'textContent')
  setPart('rungNum', `${state.rung}/10`, 'textContent')
  setPart('raise', !raise.ok || state.phase !== 'playing', 'disabled')
  setPart('down', !down.ok || state.phase !== 'playing', 'disabled')
  setPart(
    'note',
    down.pending
      ? down.reason
      : !raise.ok
        ? raise.reason
        : nextNeed
          ? `Raising needs ${nextNeed}% cohesion`
          : '',
    'textContent',
  )
  setPart(
    'rivals',
    Object.entries(state.rivals)
      .map(
        ([id, rung]) => `
        <div class="rival">
          <div class="rival-head"><span>${powerName(state, DATA, id)}</span><small>${rung}/10</small></div>
          ${ladder(rung, true)}
          <div class="rival-rung">${DATA.rungs[rung - 1]}</div>
          ${state.reputation?.scores[id] != null ? `<div class="rival-rep">Seen abroad as <b>${reputationWord(state.reputation.scores[id])}</b></div>` : ''}
          ${leaderLine(id)}
          ${knownArsenal(state, id) ? `<div class="rival-rep">Arsenal: <b>${knownArsenal(state, id)}</b></div>` : ''}
        </div>`,
      )
      .join(''),
  )
  // Your own arsenal (great powers only)
  if (state.arms && state.arms.level[state.side] != null)
    setPart(
      'arsenal',
      `Arsenal: <b>${arsenalWord(state, state.side)}</b>${
        state.arms.building[state.side]
          ? ` · ${Math.ceil(state.arms.building[state.side].hoursLeft / 24)} days to go`
          : ''
      }`,
    )
  if (state.reputation) {
    const word = reputationWord(state.reputation.scores[state.side])
    setPart('rep', word, 'textContent')
    // The row flashes for a few seconds when the word changes
    if (lastRepWord && word !== lastRepWord)
      repFlashUntil = performance.now() + 4000
    lastRepWord = word
    const flash = performance.now() < repFlashUntil ? ' flash' : ''
    setPart('repRow', `hotspot rep-${word.toLowerCase()}${flash}`, 'className')
  }
  if (rulesFor(state, DATA).patron)
    setPart(
      'patronLeader',
      leaderLine(rulesFor(state, DATA).patron).replace(
        /^<div[^>]*>|<\/div>$/g,
        '',
      ),
      'innerHTML',
    )
  if (rulesFor(state, DATA).patronLabel)
    setPart('patronLabel', rulesFor(state, DATA).patronLabel, 'textContent')
  if (state.standing != null) {
    const word = standingWord(state.standing)
    setPart('standing', word, 'textContent')
    setPart(
      'standingRow',
      `hotspot standing-${word.toLowerCase()}`,
      'className',
    )
  }
  setPart('support', `${Math.round(state.support)}%`, 'textContent')
  setMeter('supportMeter', state.support, 30)
  setPart('economy', `${Math.round(state.economy)}`, 'textContent')
  setMeter('economyMeter', state.economy, 50)
  setPart('cohesion', `${Math.round(state.cohesion)}%`, 'textContent')
  setMeter('cohesionMeter', state.cohesion, 50)
  setPart(
    'strained',
    strained.length
      ? `<ul class="strained">${strained
          .map(
            (a) =>
              `<li class="${a.mood}"><span>${a.name}</span><small>${a.mood} · ${Math.round(a.trust)}</small></li>`,
          )
          .join('')}</ul>`
      : '<p class="st-note">All allies steady</p>',
  )
  setPart(
    'hotspots',
    Object.entries(state.hotspots)
      .map(([id, h]) => {
        const word = hotspotWord(h)
        return `<div class="hotspot ${word.toLowerCase().replace(' ', '-')}"><span>${DATA.hotspots[id].name}</span><small>${word}</small></div>`
      })
      .join(''),
  )
  // Only your own bargains are known to you, and only as a feeling
  const bargains = DATA.strongmen.filter((sm) => sm.patron === state.side)
  setPart('bargainsBox', !bargains.length, 'hidden')
  setPart(
    'bargains',
    bargains
      .map((sm) => {
        const word = loyaltyWord(state.strongmen[sm.id])
        return `<div class="bargain ${word.toLowerCase()}" title="${sm.deal}"><span>${sm.label}</span><small>${word}</small></div>`
      })
      .join(''),
  )
  setPart('decisions', `${state.decisions.length}`, 'textContent')
  setPart(
    'pauses',
    clock.ironClock ? 'Iron Clock' : `${clock.pauseCount}`,
    'textContent',
  )
}

function frame(now) {
  // Clamped: the first frame after starting a game can report a time before it began
  const realMs = clamp(now - last, 0, 100)
  last = now
  if (state?.phase === 'playing' && el.savePanel.hidden) update(realMs)
  if (state && state.phase !== 'ended') {
    renderTopbar()
    renderStatus()
    renderCardTimer()
  }
  if (state) {
    map.setAllies(state.allies)
    if (state.alignment) map.setCamps(withSelf(state.alignment.countries))
  }
  map.draw(state, now)
  requestAnimationFrame(frame)
}

// ---------- screens ----------

function dataErrorsHtml() {
  if (!report.errors.length) return ''
  const items = report.errors.map((e) => `<li>${e}</li>`).join('')
  return `<div class="data-errors"><strong>${report.errors.length} data ${report.errors.length === 1 ? 'error' : 'errors'}</strong> (dev only; also in the console)<ul>${items}</ul></div>`
}

const COMING_MIDDLE = [
  ['belarus', 'Belarus'],
  ['pakistan', 'Pakistan'],
]

function showIntro() {
  state = null
  el.save.hidden = true
  closeSavePanel()
  el.feed.innerHTML = ''
  el.cardLayer.innerHTML = ''
  el.pauseOverlay.hidden = true
  el.calendar.textContent = ''
  el.screen.hidden = false
  el.screen.scrollTop = 0
  const sideButton = ([id, p]) => {
    const ready = p.playable && scenarioFor(id)
    return `
      <button class="side${id === chosenSide ? ' chosen' : ''}" data-side="${id}" ${ready ? '' : 'disabled'}>
        <strong>${p.name}</strong>
        <span>${ready ? p.leaderTitle : 'Coming later'}</span>
      </button>`
  }
  const powers = Object.entries(DATA.powers)
  const sides = powers
    .filter(([, p]) => !p.middle)
    .map(sideButton)
    .join('')
  // Middle powers: countries whose survival is decided in someone else's capital
  const middle = [
    ...powers.filter(([, p]) => p.middle),
    ...COMING_MIDDLE.filter(([id]) => !DATA.powers[id]).map(([id, name]) => [
      id,
      { name },
    ]),
  ]
    .map(sideButton)
    .join('')
  el.screen.innerHTML = `
    <div class="screen-inner title">
      ${dataErrorsHtml()}
      <h1>Ultima Ratio</h1>
      <p class="subtitle">A simulation of the Third World War · Prototype</p>
      <div class="title-cols">
        <section class="new-game">
          <h3>New game</h3>
          <div class="sides">${sides}</div>
          <p class="sides-label">Middle powers</p>
          <div class="sides middle">${middle}</div>
          <p id="side-intro">${DATA.powers[chosenSide].intro}</p>
          <p>The clock is running. When danger rises, time slows down. Every crisis has a deadline, and if you do not decide, your government will decide for you.</p>
          <p class="muted">Press Space to pause. Real leaders cannot.</p>
          <label class="iron"><input type="checkbox" id="iron" /> Iron Clock: no pause button, and no saves to go back to (the game autosaves as you play)</label>
          <button id="begin" class="primary">Take office</button>
        </section>
        ${continueHtml()}
      </div>
      <p class="disclaimer">This is a work of fiction set in an alternate present: real countries and alliances, but invented people and events. It is not today’s news, and its scenarios are not predictions.</p>
    </div>`
  el.screen.querySelector('.new-game').addEventListener('click', (e) => {
    if (!e.target.closest('.sides')) return
    const btn = e.target.closest('[data-side]:not([disabled])')
    if (!btn) return
    chosenSide = btn.dataset.side
    for (const b of el.screen.querySelectorAll('[data-side]'))
      b.classList.toggle('chosen', b === btn)
    $('#side-intro').textContent = DATA.powers[chosenSide].intro
  })
  el.screen.querySelector('.continue')?.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act
    const slot = e.target.closest('[data-slot]')?.dataset.slot
    if (act === 'import') return importSave()
    if (!slot) return
    sound.unlock()
    if (act === 'load') loadGame(readSlot(slot))
    if (act === 'delete') {
      deleteSlot(slot)
      showIntro()
    }
  })
  $('#begin').addEventListener('click', () => {
    sound.unlock()
    start(chosenSide, $('#iron').checked)
  })
}

function continueHtml() {
  const saves = listSaves()
  const rows = saves.map((s) => saveRow(s, { load: true })).join('')
  return `
    <aside class="continue">
      <h3>Saved games</h3>
      ${rows || '<p class="muted empty-saves">No saved games yet. Save during play with the Save button, and the game autosaves as you go.</p>'}
      <button data-act="import" class="link">Load a saved game from a file</button>
    </aside>`
}

function start(side, ironClock) {
  state = newState(side, ironClock)
  enterGame()
  refreshEstimate()
  pushFeed({
    kind: 'system',
    text: 'You take the oath of office. Your first intelligence briefing is waiting.',
  })
  autosave()
  last = performance.now()
}

// Shared by a new game and a loaded one
function enterGame() {
  useSide(state.side)
  map.setSide(state.side, rulesFor(state, DATA).selfAlly)
  statusCache.clear()
  buildStatus()
  el.feed.innerHTML = ''
  el.cardLayer.innerHTML = ''
  el.screen.hidden = true
  el.screen.innerHTML = ''
  closeSavePanel()
  // Iron Clock games have no manual saves: no going back
  el.save.hidden = state.clock.ironClock
}

// ---------- saving ----------

function saveMeta(label) {
  const power = DATA.powers[state.side]
  return {
    label,
    gameId: state.gameId,
    side: state.side,
    sideName: power.name,
    leader: power.leaderTitle,
    gameDate: gameDate(state.clock).getTime(),
    minutes: state.clock.minutes,
    tension: state.estimate,
    ironClock: state.clock.ironClock,
    savedAt: Date.now(),
  }
}

function autosave() {
  if (!state || state.phase !== 'playing') return
  state.lastAutosaveAt = state.clock.minutes
  writeSlot(AUTO_SLOT, encodeGame(state, saveMeta('Autosave')))
}

function dropAutosave() {
  const auto = listSaves().find((s) => s.slot === AUTO_SLOT)
  if (auto?.meta.gameId === state.gameId) deleteSlot(AUTO_SLOT)
}

function saveTo(slot) {
  const label = `Slot ${MANUAL_SLOTS.indexOf(slot) + 1}`
  const ok = writeSlot(slot, encodeGame(state, saveMeta(label)))
  showToast(
    ok
      ? `Game saved to ${label}.`
      : 'This browser would not store the save. Export it to a file instead.',
  )
  if (ok) closeSavePanel()
  else renderSavePanel()
}

function exportSave() {
  const text = encodeGame(state, saveMeta('Exported'))
  const blob = new Blob([text], { type: 'application/json' })
  const a = document.createElement('a')
  const day = gameDate(state.clock).toISOString().slice(0, 10)
  a.href = URL.createObjectURL(blob)
  a.download = `ultima-ratio-${state.side}-${day}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

function loadGame(text) {
  let loaded
  try {
    loaded = decodeGame(text, eventsFor(JSON.parse(text)?.state?.side))
  } catch (err) {
    showToast(
      err instanceof SyntaxError ? 'That file is not a save.' : err.message,
    )
    return
  }
  state = loaded.state
  // Saves from before alignment existed start it now
  if (!state.alignment) initAlignment(state, DATA)
  if (!state.reputation) initReputation(state, DATA)
  if (!state.leaders) initLeaders(state)
  if (!state.arms) initArms(state, DATA)
  initRealign(state, DATA)
  enterGame()
  for (const item of state.feedLog) el.feed.prepend(feedItem(item))
  if (state.card) renderCard()
  // Arrive paused, to get your bearings, unless this is an Iron Clock game
  const { clock } = state
  if (!clock.ironClock && !clock.paused) {
    clock.paused = true
    clock.freePause = true
    clock.pauseStartedAt = performance.now()
  } else if (clock.paused) clock.pauseStartedAt = performance.now()
  showToast(
    clock.ironClock
      ? 'Game loaded. The clock is running.'
      : 'Game loaded. Press Space when you are ready.',
  )
  last = performance.now()
}

// The events a side plays, without switching the current game over to it
function eventsFor(side) {
  if (!DATA.powers[side])
    throw new Error('This save is for a side this version does not know.')
  useSide(side)
  return DATA.events
}

const fmtSaved = (ms) =>
  new Date(ms).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

function saveRow({ slot, meta }, { load, overwrite }) {
  return `
    <div class="save-row" data-slot="${slot}">
      <div class="save-what">
        <strong>${meta.label}${meta.ironClock ? ' · Iron Clock' : ''}</strong>
        <span>${meta.sideName} · ${fmtDate(new Date(meta.gameDate))}</span>
        <small>${fmtGameSpan(meta.minutes).replace(/^0 days, /, '')} in office · saved ${fmtSaved(meta.savedAt)}</small>
      </div>
      <div class="save-actions">
        ${load ? '<button data-act="load">Continue</button>' : ''}
        ${overwrite ? '<button data-act="save">Overwrite</button>' : ''}
        <button data-act="delete" class="quiet" title="Delete this save">✕</button>
      </div>
    </div>`
}

function renderSavePanel() {
  const saves = Object.fromEntries(listSaves().map((s) => [s.slot, s]))
  const slots = MANUAL_SLOTS.map((slot, i) =>
    saves[slot]
      ? saveRow(saves[slot], { overwrite: true })
      : `<div class="save-row empty" data-slot="${slot}"><div class="save-what"><strong>Slot ${i + 1}</strong><span>Empty</span></div><div class="save-actions"><button data-act="save">Save here</button></div></div>`,
  ).join('')
  el.savePanel.innerHTML = `
    <div class="save-box">
      <h2>Save game</h2>
      <p class="muted">The world waits while you choose.</p>
      ${storageWorks() ? slots : '<p class="warn">This browser will not keep saves here. Export the game to a file instead.</p>'}
      <div class="save-foot">
        <button data-act="export">Export to a file</button>
        <button data-act="close" class="primary">Back to the crisis</button>
      </div>
    </div>`
}

function openSavePanel() {
  if (!state || state.phase !== 'playing' || state.clock.ironClock) return
  renderSavePanel()
  el.savePanel.hidden = false
}

function closeSavePanel() {
  el.savePanel.hidden = true
  el.savePanel.innerHTML = ''
  last = performance.now()
}

function importSave() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (file) loadGame(await file.text())
  })
  input.click()
}

// The letter of last resort is opened only if Britain is gone
function letterLine(ending) {
  if (ending.letterOpened) return ''
  const letter = [...state.flags].find((f) => f.startsWith('letter_'))
  if (!letter) return ''
  return '<p class="pauses">Your letter of last resort was never opened. When you left office, it was destroyed unread.</p>'
}

function electionLine() {
  const c = state.calendar
  if (!c?.result) return ''
  return `<p class="pauses">${c.result === 'won' ? 'You won re-election.' : 'You lost the election.'}</p>`
}

// A middle power that has changed patron shows on the map in its new camp
function withSelf(countries) {
  if (!state.patronOverride) return countries
  const self = DATA.allies.find(
    (a) => a.id === DATA.powers[state.side].rules.selfAlly,
  )
  if (!self) return countries
  const aff = { nato: 0, russia: 0, china: 0, [state.patronOverride]: 100 }
  return {
    ...countries,
    __self: {
      iso: self.iso,
      camp: state.patronOverride,
      startCamp: self.bloc,
      aff,
    },
  }
}

// The rival's leader, once one has changed
let lastRepWord = null
let repFlashUntil = 0
function leaderLine(id) {
  const L = state.leaders?.powers[id]
  if (!L?.name) return ''
  return `<div class="rival-rep">New leader: <b>${L.name}</b>, ${CHARACTERS[L.character].word.toLowerCase()}</div>`
}

// Final report: how the world changed during your time in office
function worldChangedSection() {
  const CAPS = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
  const items = []
  for (const sw of state.alignment?.switches ?? [])
    items.push({
      when: sw.atMinutes,
      text: sw.to
        ? `${sw.name} moved into ${CAPS[sw.to]}’s camp${sw.from ? `, away from ${CAPS[sw.from]}` : ''}.`
        : `${sw.name} left ${CAPS[sw.from]}’s camp and declared itself non-aligned.`,
    })
  for (const x of state.arms?.log ?? []) {
    const who = x.power === state.side ? 'You' : CAPS[x.power]
    if (x.what === 'start')
      items.push({
        when: x.atMinutes,
        text: `${who} began expanding ${x.power === state.side ? 'your' : 'its'} nuclear arsenal.`,
      })
    else if (x.what === 'level')
      items.push({
        when: x.atMinutes,
        text: `${x.power === state.side ? 'Your' : `${CAPS[x.power]}’s`} arsenal became ${ARSENAL_WORDS[x.level].toLowerCase()}.`,
      })
    else if (x.what === 'talks')
      items.push({
        when: x.atMinutes,
        text: `Talks with ${CAPS[x.power]} froze both arsenals.`,
      })
  }
  for (const ch of state.leaders?.changes ?? [])
    items.push({
      when: ch.atMinutes,
      text: `${ch.name} took power in ${CAPS[ch.power]}: ${CHARACTERS[ch.character].word.toLowerCase()}.`,
    })
  items.sort((a, b) => a.when - b.when)
  const start = 60
  const reps = Object.entries(state.reputation?.scores ?? {}).map(([p, v]) => {
    const was = reputationWord(start),
      now = reputationWord(v)
    const who = p === state.side ? 'You' : powerName(state, DATA, p)
    return `<li><span>${who}</span>${was === now ? `still ${now}` : `${was} → <strong>${now}</strong>`}</li>`
  })
  return `
      <h3>How the world changed</h3>
      ${
        items.length
          ? `<ol class="decisions world-changed">${items.map((x) => `<li>${x.text}</li>`).join('')}</ol>`
          : '<p class="quiet">The world’s camps held, no capital changed its leader, and nobody built more weapons.</p>'
      }
      <h4>Reputation abroad</h4>
      <ul class="reps">${reps.join('')}</ul>`
}

function finish(ending) {
  if (!state || state.phase === 'ended') return
  // Some endings depend on what you decided earlier: the letter of last resort
  for (const [flag, id] of Object.entries(ending.byFlag ?? {})) {
    if (state.flags.has(flag) && DATA.endings[id]) {
      ending = DATA.endings[id]
      break
    }
  }
  const { clock } = state
  if (clock.paused) togglePause(clock, performance.now())
  state.phase = 'ended'
  dropAutosave()
  state.card = null
  el.cardLayer.innerHTML = ''
  el.pauseOverlay.hidden = true

  let pauses
  if (clock.ironClock)
    pauses = 'Iron Clock: you played without a pause button or a way back.'
  else if (clock.pauseCount === 0)
    pauses = 'You never paused. Neither do real leaders.'
  else {
    const times = clock.pauseCount === 1 ? 'once' : `${clock.pauseCount} times`
    pauses = `Real leaders get no pause button. You used it ${times}, for ${fmtDuration(clock.pausedMs)} in total.`
  }

  el.screen.innerHTML = `
    <div class="screen-inner ending">
      <p class="kicker">Outcome</p>
      <h1>${ending.title}</h1>
      <p class="epilogue">${ending.text}</p>
      <dl class="stats">
        <dt>Time in office</dt><dd>${fmtGameSpan(clock.minutes)}</dd>
        <dt>Peak tension</dt><dd>${Math.round(Math.max(state.peakTension, state.tension))} / 100</dd>
        <dt>Your posture at the end</dt><dd>${DATA.rungs[state.rung - 1]}</dd>
        <dt>${rulesFor(state, DATA).homeLabel}</dt><dd>${Math.round(state.support)}%</dd>
        <dt>Economy</dt><dd>${Math.round(state.economy)}</dd>
        <dt>${rulesFor(state, DATA).allianceLabel} cohesion</dt><dd>${Math.round(state.cohesion)}%</dd>
      </dl>
      <h3>Key decisions</h3>
      <ol class="decisions">
        ${state.decisions
          .map(
            (d) =>
              `<li><span>${fmtDate(d.when)}</span>${d.title}: <strong>${d.choice}</strong>${d.timedOut ? ' <em>(no decision in time; default applied)</em>' : ''}${d.reveal ? `<span class="reveal">${d.reveal}</span>` : ''}</li>`,
          )
          .join('')}
      </ol>
      ${worldChangedSection()}
      ${electionLine()}
      ${letterLine(ending)}
      <p class="pauses">${pauses}</p>
      <button id="again" class="primary">Play again</button>
    </div>`
  el.screen.hidden = false
  el.screen.scrollTop = 0
  $('#again').addEventListener('click', showIntro)
}

// ---------- input ----------

el.pause.addEventListener('click', onPause)
el.save.addEventListener('click', openSavePanel)
el.savePanel.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act
  const slot = e.target.closest('[data-slot]')?.dataset.slot
  if (act === 'close') closeSavePanel()
  if (act === 'export') exportSave()
  if (act === 'save' && slot) saveTo(slot)
  if (act === 'delete' && slot) {
    deleteSlot(slot)
    renderSavePanel()
  }
})
el.skip.addEventListener('click', onSkip)
el.speeds.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-speed]')
  if (btn) setSpeed(Number(btn.dataset.speed))
})
el.status.addEventListener('click', (e) => {
  const action = e.target.closest('[data-posture]')?.dataset.posture
  if (!action || !state || state.phase !== 'playing') return
  if (action === 'raise') raisePosture(state, DATA, logSim)
  else standDown(state, DATA, logSim)
  refreshEstimate()
  updateBand()
})
el.cardLayer.addEventListener('click', (e) => {
  const info = e.target.closest('[data-info]')
  const option = e.target.closest('[data-option]')
  if (info) infoAction(info.dataset.info)
  if (option) resolveCard(option.dataset.option, false)
})
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !el.savePanel.hidden) return closeSavePanel()
  if (!el.savePanel.hidden) return
  if (e.code !== 'Space' || !state || state.phase !== 'playing') return
  e.preventDefault()
  onPause()
})

showIntro()
requestAnimationFrame(frame)
