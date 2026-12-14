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
  slowerBand,
  createClock,
  advanceClock,
  togglePause,
  gameDate,
  minutesPerRealSecond,
} from './clock.js'
import { DATA } from './engine/loader.js'
import { validate } from './engine/validate.js'
import { resolveChance } from './engine/conditions.js'
import { applyEffects, applyOutcome, outcomeFor } from './engine/effects.js'
import { startScenario, afterCard, scheduledEnding } from './engine/director.js'
import { createMap } from './map.js'
import { sound } from './audio.js'

const SCENARIO_ID = 'baltic-crisis'

const $ = (sel) => document.querySelector(sel)

const el = {
  date: $('#game-date'),
  band: $('#band'),
  gaugeFill: $('#gauge-fill'),
  gaugeText: $('#gauge-text'),
  pause: $('#pause'),
  speeds: $('#speeds'),
  feed: $('#feed-list'),
  status: $('#status-list'),
  cardLayer: $('#card-layer'),
  pauseOverlay: $('#pause-overlay'),
  banner: $('#banner'),
  toast: $('#toast'),
  screen: $('#screen'),
  canvas: $('#map'),
}

const map = createMap(el.canvas, DATA)
let state = null
let last = performance.now()
let lastStatusHtml = ''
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

// ---------- state ----------

function newState(ironClock) {
  const scenario = DATA.scenarios[SCENARIO_ID]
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
      Object.keys(DATA.powers)
        .filter((id) => id !== scenario.side)
        .map((id) => [id, DATA.powers[id].start.rung]),
    ),
    flags: new Set(),
    timed: [],
    schedule: [],
    card: null,
    decisions: [],
    endAt: null,
    endingChoices: null,
  }
  startScenario(s, scenario, DATA)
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
  const now = state.clock.minutes

  // Timed reports
  while (state.timed.length && now >= state.timed[0].atMinutes) {
    const item = state.timed.shift()
    applyEffects(state, item.effects)
    pushFeed({ text: item.text, src: item.src, conf: item.conf })
  }

  // Scheduled crisis cards
  if (!state.card) {
    const due = state.schedule.findIndex((s) => now >= s.atMinutes)
    if (due !== -1) openCard(state.schedule.splice(due, 1)[0].id)
  }

  // Card countdown: doing nothing is a decision
  if (state.card) {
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
  updateBand()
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
  return outcome.text
}

function infoAction(id) {
  const card = state.card
  if (!card || card.used.has(id) || state.phase !== 'playing') return
  const action = card.def.infoActions.find((a) => a.id === id)
  card.used.add(id)
  // Information costs time: the deadline shrinks and the world moves on
  card.remaining -= action.cost
  state.clock.minutes += action.cost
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
  state.decisions.push({
    when: gameDate(state.clock),
    title: card.def.title,
    choice: option.label,
    timedOut,
  })
  state.card = null
  el.cardLayer.innerHTML = ''
  if (timedOut)
    pushFeed({
      kind: 'system',
      text: `No decision in time. ${card.def.timeoutNote}`,
    })
  pushFeed({ kind: 'outcome', text: outcome.text })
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
  const li = document.createElement('li')
  li.className = `feed-item ${entry.kind || 'report'}`
  li.innerHTML = `<div class="feed-meta">${meta}</div><div class="feed-text">${entry.text}</div>`
  el.feed.prepend(li)
  sound.click()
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
          <span class="card-kicker">${BANDS[def.band].label} · ${def.regionLabel}</span>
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
      <section class="card-section">
        <h3>Find out more <span>costs time</span></h3>
        <div class="info-actions">
          ${def.infoActions
            .map(
              (a) =>
                `<button class="info" data-info="${a.id}">${a.label}<span class="cost">−${fmtCost(a.cost)}</span></button>`,
            )
            .join('')}
        </div>
      </section>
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
  el.band.textContent = BANDS[clock.band].label
  el.band.className = `band band-${clock.band}`
  el.gaugeFill.style.width = `${state.estimate}%`
  el.gaugeFill.className = `gauge-fill band-${bandFromTension(state.estimate)}`
  el.gaugeText.textContent = `~${state.estimate}`

  if (clock.ironClock) {
    el.pause.textContent = 'Iron Clock'
    el.pause.disabled = true
  } else {
    el.pause.textContent = clock.paused ? 'Resume · Space' : 'Pause · Space'
    el.pause.disabled = state.phase !== 'playing'
  }
  el.pause.classList.toggle('active', clock.paused)
  for (const btn of el.speeds.children) {
    btn.classList.toggle('active', Number(btn.dataset.speed) === clock.speed)
  }
  el.pauseOverlay.hidden = !clock.paused
}

function renderStatus() {
  const { clock } = state
  const rows = [
    ['Your posture', DATA.rungs[state.rung - 1]],
    ['Public support', `${Math.round(state.support)}%`],
    ['Alliance cohesion', `${Math.round(state.cohesion)}%`],
    ['Economy', `${state.economy}`],
    ...Object.entries(state.rivals).map(([id, rung]) => [
      `${DATA.powers[id].name} (assessed)`,
      DATA.rungs[rung - 1],
    ]),
    ['Decisions taken', `${state.decisions.length}`],
    ['Pauses', clock.ironClock ? 'Iron Clock' : `${clock.pauseCount}`],
  ]
  const html = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')
  if (html !== lastStatusHtml) {
    el.status.innerHTML = html
    lastStatusHtml = html
  }
}

function frame(now) {
  const realMs = Math.min(now - last, 100)
  last = now
  if (state?.phase === 'playing') update(realMs)
  if (state && state.phase !== 'ended') {
    renderTopbar()
    renderStatus()
    renderCardTimer()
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

function showIntro() {
  const power = DATA.powers[DATA.scenarios[SCENARIO_ID].side]
  state = null
  el.feed.innerHTML = ''
  el.cardLayer.innerHTML = ''
  el.pauseOverlay.hidden = true
  el.screen.hidden = false
  el.screen.innerHTML = `
    <div class="screen-inner">
      ${dataErrorsHtml()}
      <h1>Ultima Ratio</h1>
      <p class="subtitle">A simulation of the Third World War · Prototype</p>
      <p>You are the ${power.leaderTitle}, leading the ${power.name} alliance. It is the present day.</p>
      <p>The clock is running. When danger rises, time slows down. Every crisis has a deadline, and if you do not decide, your government will decide for you.</p>
      <p class="muted">Press Space to pause. Real presidents cannot.</p>
      <label class="iron"><input type="checkbox" id="iron" /> Iron Clock: play without a pause button</label>
      <button id="begin" class="primary">Take office</button>
      <p class="disclaimer">This is a work of fiction. Its people are invented and its scenarios are not predictions.</p>
    </div>`
  $('#begin').addEventListener('click', () => {
    sound.unlock()
    start($('#iron').checked)
  })
}

function start(ironClock) {
  state = newState(ironClock)
  lastStatusHtml = ''
  el.screen.hidden = true
  el.screen.innerHTML = ''
  refreshEstimate()
  pushFeed({
    kind: 'system',
    text: 'You take the oath of office. Your first intelligence briefing is waiting.',
  })
  last = performance.now()
}

function finish(ending) {
  if (!state || state.phase === 'ended') return
  const { clock } = state
  if (clock.paused) togglePause(clock, performance.now())
  state.phase = 'ended'
  state.card = null
  el.cardLayer.innerHTML = ''
  el.pauseOverlay.hidden = true

  let pauses
  if (clock.ironClock) pauses = 'Iron Clock: you played without a pause button.'
  else if (clock.pauseCount === 0)
    pauses = 'You never paused. Neither do real presidents.'
  else {
    const times = clock.pauseCount === 1 ? 'once' : `${clock.pauseCount} times`
    pauses = `Real presidents get no pause button. You used it ${times}, for ${fmtDuration(clock.pausedMs)} in total.`
  }

  el.screen.innerHTML = `
    <div class="screen-inner ending">
      <p class="kicker">Outcome</p>
      <h1>${ending.title}</h1>
      <p class="epilogue">${ending.text}</p>
      <dl class="stats">
        <dt>Time in office</dt><dd>${fmtGameSpan(clock.minutes)}</dd>
        <dt>Peak tension</dt><dd>${Math.round(state.peakTension)} / 100</dd>
        <dt>Your posture at the end</dt><dd>${DATA.rungs[state.rung - 1]}</dd>
      </dl>
      <h3>Key decisions</h3>
      <ol class="decisions">
        ${state.decisions
          .map(
            (d) =>
              `<li><span>${fmtDate(d.when)}</span>${d.title}: <strong>${d.choice}</strong>${d.timedOut ? ' <em>(no decision in time; default applied)</em>' : ''}</li>`,
          )
          .join('')}
      </ol>
      <p class="pauses">${pauses}</p>
      <button id="again" class="primary">Play again</button>
    </div>`
  el.screen.hidden = false
  $('#again').addEventListener('click', showIntro)
}

// ---------- input ----------

el.pause.addEventListener('click', onPause)
el.speeds.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-speed]')
  if (btn) setSpeed(Number(btn.dataset.speed))
})
el.cardLayer.addEventListener('click', (e) => {
  const info = e.target.closest('[data-info]')
  const option = e.target.closest('[data-option]')
  if (info) infoAction(info.dataset.info)
  if (option) resolveCard(option.dataset.option, false)
})
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || !state || state.phase !== 'playing') return
  e.preventDefault()
  onPause()
})

showIntro()
requestAnimationFrame(frame)
