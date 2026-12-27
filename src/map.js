// War-room world map on the Equal Earth projection: an equal-area map, so every
// country is shown at its true relative size. Countries come from Natural Earth
// (public domain) and are coloured by bloc from powers.json and allies.json.
//
// Two projections are kept:
//   ref   the whole cropped world fitted to the canvas (zoom 1); hover and bounds use it
//   view  ref scaled by zoom k and moved by pan (x, y): screen = ref * k + (x, y)
// The static layer is rendered once per view and stretched while the view is moving,
// then re-rendered sharp when it settles.

import {
  geoEqualEarth,
  geoPath,
  geoGraticule10,
  geoInterpolate,
  geoContains,
  geoCentroid,
} from 'd3-geo'
import { feature, mesh } from 'topojson-client'
import { driftOf } from './engine/alignment.js'

const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace"

// Centred on 11°E so the map's edge falls in the Bering Strait, between the
// Diomede Islands, rather than cutting through Russia's far east
const ROTATE = [-11, 0]
// North reaches the pole so missile tracks over the Arctic stay on the map
const CROP = { north: 90, south: -45 }

const MIN_ZOOM = 1
const MAX_ZOOM = 10
// Width the docked crisis card takes from the map, including its margin
const CARD_SPACE = 504

const BLOC_RGB = {
  nato: [91, 143, 201],
  russia: [201, 139, 91],
  china: [201, 184, 91],
}
const TIE_ALPHA = { leader: 0.36, member: 0.2, partner: 0.09 }

const COLOURS = {
  ocean: '#05080d',
  sphere: '#070d16',
  grid: 'rgba(91, 143, 201, 0.08)',
  border: 'rgba(200, 214, 230, 0.13)',
  coast: 'rgba(120, 170, 220, 0.5)',
  neutral: 'rgba(200, 214, 230, 0.045)',
  crisis: '#e0a43a',
  critical: '#e0473a',
  warm: 'rgba(224, 140, 58, 0.75)',
  label: 'rgba(200, 214, 230, 0.8)',
  quiet: 'rgba(200, 214, 230, 0.4)',
  hover: 'rgba(230, 238, 247, 0.9)',
}

const CAPITALS = [
  { lon: -77, lat: 38.9, label: 'Washington', bloc: 'nato' },
  { lon: -0.1, lat: 51.5, label: 'London', bloc: 'nato', minor: true },
  { lon: 4.4, lat: 50.8, label: 'Brussels', bloc: 'nato', minor: true },
  { lon: 18.1, lat: 59.3, label: 'Stockholm', bloc: 'nato', minor: true },
  { lon: 37.6, lat: 55.75, label: 'Moscow', bloc: 'russia' },
  { lon: 27.6, lat: 53.9, label: 'Minsk', bloc: 'russia', minor: true },
  { lon: 116.4, lat: 39.9, label: 'Beijing', bloc: 'china' },
]

// Region markers come from regions.json; their labels show when a region is
// active or the map is zoomed in this far
const REGION_LABEL_ZOOM = 2.5

// Minor capitals get their names once the map is zoomed in this far
const MINOR_LABEL_ZOOM = 3.5

const rgba = ([r, g, b], a) => `rgba(${r}, ${g}, ${b}, ${a})`
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// iso code → { name, bloc, tie, groups }
function buildIndex(data) {
  const index = {}
  for (const [bloc, p] of Object.entries(data.powers)) {
    index[p.iso] = { name: p.country, bloc, tie: 'leader', groups: p.groups }
  }
  for (const a of data.allies) {
    if (a.iso)
      index[a.iso] = {
        id: a.id,
        name: a.name,
        bloc: a.bloc,
        tie: a.tie,
        groups: a.groups,
        stance: a.stance,
        bargain: a.bargain ?? false,
      }
  }
  // States outside every bloc that the big three court and fear
  const names = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
  for (const w of data.wildcards ?? []) {
    index[w.iso] = {
      name: w.name,
      wildcard: true,
      groups: w.groups ?? [],
      leans: (w.leans ?? []).map((id) => names[id]),
      note: w.note,
    }
  }
  return index
}

// Points along the crop's edges; fitting to these frames the cropped world
function cropOutline() {
  const coordinates = []
  for (let lon = -180; lon <= 180; lon += 5) {
    coordinates.push([lon, CROP.north], [lon, CROP.south])
  }
  return { type: 'MultiPoint', coordinates }
}

export function createMap(canvas, data) {
  const wrap = canvas.parentElement
  const ctx = canvas.getContext('2d')
  const base = document.createElement('canvas')
  const bctx = base.getContext('2d')

  const tooltip = document.createElement('div')
  tooltip.className = 'map-tooltip'
  wrap.appendChild(tooltip)

  const controls = document.createElement('div')
  controls.className = 'map-controls'
  controls.innerHTML = `
    <button data-zoom="in" title="Zoom in">+</button>
    <button data-zoom="out" title="Zoom out">−</button>
    <button data-zoom="reset" title="Show the whole map (double-click)">⟲</button>`
  wrap.appendChild(controls)

  const REGIONS = data.regions
  const index = buildIndex(data)
  const byAllyId = Object.fromEntries(
    Object.values(index)
      .filter((info) => info.id)
      .map((info) => [info.id, info]),
  )
  let allyKey = ''
  let side = 'nato'
  // A middle power plays as one of its patron's allies
  let selfAlly = null

  // Allies you lead fade as their trust in you falls
  // A country's camp can change during a game (alignment.js); a newcomer to a
  // camp is shaded like a member and outlined in its new camp's colour
  const blocOf = (info) =>
    info.camp !== undefined ? (info.camp ?? 'neutral') : info.bloc
  const isNewcomer = (info) => info.camp != null
  function fillAlpha(info) {
    const tie = isNewcomer(info) ? 'member' : info.tie
    const alpha = TIE_ALPHA[tie] ?? TIE_ALPHA.member
    if (info.trust == null) return alpha
    return alpha * (0.3 + 0.7 * (info.trust / 100))
  }
  const ref = geoEqualEarth().rotate(ROTATE).precision(0.3)
  const viewProjection = geoEqualEarth().rotate(ROTATE).precision(0.3)
  const basePath = geoPath(viewProjection, bctx)
  const livePath = geoPath(viewProjection, ctx)

  let w = 0
  let h = 0
  let dpr = 1
  let refScale = 1
  let refTranslate = [0, 0]
  let crop = { left: 0, right: 0, top: 0, bottom: 0 } // in ref pixels

  let countries = null
  let borders = null
  let coast = null

  // Current view, the target it is easing towards, and the view the bitmap was drawn at
  const view = { k: 1, x: 0, y: 0 }
  let target = null
  let bitmapView = null
  let lastChange = 0
  let lastT = 0

  // Auto-zoom bookkeeping for crisis cards
  let lastCardId = null
  let viewBeforeCard = null
  let userMovedDuringCard = false
  let edgeSlack = 0

  let pointer = null
  let dragging = null
  let hovered = null
  let lastHoverKey = ''

  // ---------- projections and view ----------

  function applyView(p, v) {
    p.scale(refScale * v.k).translate([
      refTranslate[0] * v.k + v.x,
      refTranslate[1] * v.k + v.y,
    ])
  }

  function clampView(v) {
    const k = clamp(v.k, MIN_ZOOM, MAX_ZOOM)
    // A map larger than the view must cover it; a smaller one may slide up to
    // half its size off an edge, so a crisis can be framed beside the docked card
    // While a card is docked on the right, the map's east edge may stop short of
    // the view by the card's width, so places like Taiwan can be framed beside it
    const fit = (lo, hi, size, offset, slack = 0) => {
      const span = (hi - lo) * k
      if (span > size) return clamp(offset, size - hi * k - slack, -lo * k)
      return clamp(offset, -span / 2 - lo * k - slack, size + span / 2 - hi * k)
    }
    // Vertically there is nothing to frame beside: a map shorter than the view is
    // centred, as on the home view, rather than pushed down under empty sky
    const fitY = (lo, hi, size, offset) => {
      const span = (hi - lo) * k
      if (span > size) return clamp(offset, size - hi * k, -lo * k)
      return (size - span) / 2 - lo * k
    }
    return {
      k,
      x: fit(crop.left, crop.right, w, v.x, edgeSlack),
      y: fitY(crop.top, crop.bottom, h, v.y),
    }
  }

  // The whole map, centred
  function homeView() {
    return {
      k: 1,
      x: (w - (crop.right - crop.left)) / 2 - crop.left,
      y: (h - (crop.bottom - crop.top)) / 2 - crop.top,
    }
  }

  function setView(v) {
    const c = clampView(v)
    if (c.k === view.k && c.x === view.x && c.y === view.y) return
    Object.assign(view, c)
    lastChange = performance.now()
  }

  // Keep the point under (mx, my) fixed while zooming
  function zoomAt(mx, my, factor, smooth = false) {
    const from = target ?? view
    const k = clamp(from.k * factor, MIN_ZOOM, MAX_ZOOM)
    const px = (mx - from.x) / from.k
    const py = (my - from.y) / from.k
    const next = { k, x: mx - px * k, y: my - py * k }
    if (smooth) target = clampView(next)
    else {
      target = null
      setView(next)
    }
  }

  // A view that puts (lon, lat) at the centre of the free area at zoom k
  function focusView(lon, lat, k, cardOpen) {
    const free = cardOpen && w - CARD_SPACE > 240 ? w - CARD_SPACE : w
    const [px, py] = ref([lon, lat])
    return clampView({ k, x: free / 2 - px * k, y: h / 2 - py * k })
  }

  // ---------- static layer ----------

  function drawBase() {
    applyView(viewProjection, view)
    bitmapView = { ...view }
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    bctx.fillStyle = COLOURS.ocean
    bctx.fillRect(0, 0, w, h)

    // Equal Earth parallels are straight lines, so the crop is a horizontal band
    const top = crop.top * view.k + view.y
    const bottom = crop.bottom * view.k + view.y
    bctx.save()
    bctx.beginPath()
    bctx.rect(0, top, w, bottom - top)
    bctx.clip()

    bctx.beginPath()
    basePath({ type: 'Sphere' })
    bctx.fillStyle = COLOURS.sphere
    bctx.fill()

    bctx.beginPath()
    basePath(geoGraticule10())
    bctx.strokeStyle = COLOURS.grid
    bctx.lineWidth = 0.6
    bctx.stroke()

    if (countries) {
      for (const f of countries) {
        bctx.beginPath()
        basePath(f)
        bctx.fillStyle =
          f.info && BLOC_RGB[blocOf(f.info)]
            ? rgba(BLOC_RGB[blocOf(f.info)], fillAlpha(f.info))
            : COLOURS.neutral
        bctx.fill()
      }
      // Newcomers to a camp get a fine outline in its colour
      bctx.setLineDash([3, 2])
      bctx.lineWidth = 1
      for (const f of countries) {
        if (!f.info || !isNewcomer(f.info)) continue
        bctx.beginPath()
        basePath(f)
        bctx.strokeStyle = rgba(BLOC_RGB[f.info.camp], 0.8)
        bctx.stroke()
      }
      bctx.setLineDash([])

      bctx.beginPath()
      basePath(borders)
      bctx.strokeStyle = COLOURS.border
      bctx.lineWidth = 0.5
      bctx.stroke()

      bctx.save()
      bctx.beginPath()
      basePath(coast)
      bctx.strokeStyle = COLOURS.coast
      bctx.shadowColor = 'rgba(91, 143, 201, 0.6)'
      bctx.shadowBlur = 5
      bctx.lineWidth = 0.7
      bctx.stroke()
      bctx.restore()
    }

    bctx.beginPath()
    basePath({ type: 'Sphere' })
    bctx.strokeStyle = 'rgba(91, 143, 201, 0.25)'
    bctx.lineWidth = 1
    bctx.stroke()
    bctx.restore()

    // Crop edges
    bctx.strokeStyle = 'rgba(91, 143, 201, 0.18)'
    bctx.beginPath()
    bctx.moveTo(0, top)
    bctx.lineTo(w, top)
    bctx.moveTo(0, bottom)
    bctx.lineTo(w, bottom)
    bctx.stroke()
  }

  function resize() {
    const rect = wrap.getBoundingClientRect()
    const relative = w
      ? {
          k: view.k,
          cx: (w / 2 - view.x) / view.k,
          cy: (h / 2 - view.y) / view.k,
        }
      : null
    dpr = window.devicePixelRatio || 1
    w = rect.width
    h = rect.height
    for (const c of [canvas, base]) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`

    ref.fitExtent(
      [
        [16, 16],
        [w - 16, h - 16],
      ],
      cropOutline(),
    )
    refScale = ref.scale()
    refTranslate = ref.translate()
    const [[left, topY], [right, bottomY]] = geoPath(ref).bounds(cropOutline())
    crop = { left, right, top: topY, bottom: bottomY }

    if (countries) for (const f of countries) f.bounds = geoPath(ref).bounds(f)

    // Keep roughly the same centre and zoom across a resize
    if (relative) {
      Object.assign(
        view,
        clampView({
          k: relative.k,
          x: w / 2 - relative.cx * relative.k,
          y: h / 2 - relative.cy * relative.k,
        }),
      )
    } else Object.assign(view, homeView())
    target = null
    drawBase()
  }

  window.addEventListener('resize', resize)
  resize()

  // The country data is a separate chunk, loaded after the first frame
  import('world-atlas/countries-50m.json').then(({ default: topo }) => {
    const object = topo.objects.countries
    countries = feature(topo, object).features.filter((f) => f.id !== '010') // no Antarctica
    for (const f of countries) {
      f.info = index[f.id] ?? null
      f.label = f.info?.name ?? f.properties.name
      f.bounds = geoPath(ref).bounds(f)
    }
    borders = mesh(topo, object, (a, b) => a !== b)
    coast = mesh(topo, object, (a, b) => a === b)
    drawBase()
  })

  // ---------- input ----------

  const local = (e) => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  function userMoved() {
    target = null
    if (lastCardId) userMovedDuringCard = true
  }

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const [mx, my] = local(e)
      userMoved()
      zoomAt(mx, my, Math.exp(-e.deltaY * 0.0015))
    },
    { passive: false },
  )

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    dragging = { start: local(e), view: { ...view }, moved: false }
    canvas.setPointerCapture(e.pointerId)
  })

  canvas.addEventListener('pointermove', (e) => {
    pointer = local(e)
    if (!dragging) return
    const dx = pointer[0] - dragging.start[0]
    const dy = pointer[1] - dragging.start[1]
    if (!dragging.moved && Math.hypot(dx, dy) < 3) return
    if (!dragging.moved) userMoved()
    dragging.moved = true
    canvas.classList.add('dragging')
    setView({
      k: dragging.view.k,
      x: dragging.view.x + dx,
      y: dragging.view.y + dy,
    })
  })

  const endDrag = () => {
    dragging = null
    canvas.classList.remove('dragging')
  }
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  canvas.addEventListener('pointerleave', () => {
    pointer = null
  })

  canvas.addEventListener('dblclick', () => {
    userMoved()
    target = homeView()
  })

  controls.addEventListener('click', (e) => {
    const action = e.target.closest('[data-zoom]')?.dataset.zoom
    if (!action) return
    userMoved()
    if (action === 'reset') target = homeView()
    else zoomAt(w / 2, h / 2, action === 'in' ? 1.6 : 1 / 1.6, true)
  })

  // ---------- crisis focus ----------

  function followCard(card) {
    const id = card?.def.id ?? null
    if (id === lastCardId) return
    edgeSlack = id && w - CARD_SPACE > 240 ? CARD_SPACE : 0
    if (id && card.def.mapView) {
      if (!lastCardId) viewBeforeCard = { ...view }
      userMovedDuringCard = false
      const [lon, lat] = card.def.mapView.center
      target = focusView(lon, lat, card.def.mapView.zoom, true)
    } else if (!id && viewBeforeCard) {
      // Card closed: glide back to where the player was, unless they moved the map
      if (!userMovedDuringCard) target = clampView(viewBeforeCard)
      viewBeforeCard = null
    }
    lastCardId = id
  }

  // ---------- hover ----------

  function findCountry([mx, my]) {
    const rx = (mx - view.x) / view.k
    const ry = (my - view.y) / view.k
    if (ry < crop.top || ry > crop.bottom) return null
    const lonLat = ref.invert([rx, ry])
    if (!lonLat || !Number.isFinite(lonLat[0])) return null
    return (
      countries.find(
        (f) =>
          rx >= f.bounds[0][0] &&
          rx <= f.bounds[1][0] &&
          ry >= f.bounds[0][1] &&
          ry <= f.bounds[1][1] &&
          geoContains(f, lonLat),
      ) ?? null
    )
  }

  function updateHover() {
    const key =
      pointer && !dragging ? `${pointer}|${view.k}|${view.x}|${view.y}` : ''
    if (key === lastHoverKey) return
    lastHoverKey = key
    hovered = key && countries ? findCountry(pointer) : null
    if (!hovered) {
      tooltip.classList.remove('show')
      return
    }
    const info = hovered.info
    let groups = info?.groups?.length
      ? info.groups.join(' · ')
      : 'Outside the three blocs'
    if (info?.wildcard) {
      const leans = info.leans.length
        ? ` · leans to ${info.leans.join(' and ')}`
        : ''
      groups = `Wildcard state${leans}`
    }
    const you =
      (info?.tie === 'leader' && info.bloc === side) ||
      (selfAlly && info?.id === selfAlly)
        ? ' (you)'
        : ''
    // A bargain partner's loyalty is bought; its number tells you little
    let trust = ''
    if (info?.trust != null && info.bargain)
      trust = `<span class="trust ${info.mood}">Loyalty: a bargain</span>`
    else if (info?.trust != null)
      trust = `<span class="trust ${info.mood}">Trust ${Math.round(info.trust)} · ${info.mood === 'steady' ? info.stance : info.mood}</span>`
    const capital = { nato: 'Washington', russia: 'Moscow', china: 'Beijing' }
    let lean = ''
    if (info?.camp !== undefined)
      lean = info.camp
        ? `<span class="lean">Now in ${capital[info.camp]}’s camp</span>`
        : '<span class="lean">Now non-aligned</span>'
    else if (info?.drift)
      lean = `<span class="lean">Leaning towards ${capital[info.drift]}</span>`
    const note = info?.note ? `<span class="note">${info.note}</span>` : ''
    tooltip.innerHTML = `<strong>${hovered.label}${you}</strong><span>${groups}</span>${lean}${note}${trust}`
    const flip = pointer[0] > w - 220
    tooltip.style.left = flip ? 'auto' : `${pointer[0] + 14}px`
    tooltip.style.right = flip ? `${w - pointer[0] + 14}px` : 'auto'
    tooltip.style.top = `${pointer[1] + 14}px`
    tooltip.classList.add('show')
  }

  // ---------- live layer ----------

  const project = (lon, lat) => viewProjection([lon, lat])

  function drawCapital(c) {
    const [x, y] = project(c.lon, c.lat)
    const r = c.minor ? 2.5 : 4.5
    ctx.save()
    ctx.shadowColor = rgba(BLOC_RGB[c.bloc], 1)
    ctx.shadowBlur = c.minor ? 6 : 14
    ctx.fillStyle = rgba(BLOC_RGB[c.bloc], 1)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    if (c.minor && view.k < MINOR_LABEL_ZOOM) return
    ctx.fillStyle = c.minor ? COLOURS.quiet : COLOURS.label
    ctx.font = `${c.minor ? 10 : 11.5}px ${MONO}`
    ctx.fillText(c.label.toUpperCase(), x + r + 5, y + 4)
  }

  function drawRegion(region, active, t) {
    const [x, y] = project(region.lon, region.lat)
    ctx.strokeStyle = active ? COLOURS[active] : COLOURS.quiet
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x, y - 5)
    ctx.lineTo(x + 5, y)
    ctx.lineTo(x, y + 5)
    ctx.lineTo(x - 5, y)
    ctx.closePath()
    ctx.stroke()
    if (active && active !== 'warm') {
      const phase = (t / 1400) % 1
      ctx.globalAlpha = 1 - phase
      ctx.beginPath()
      ctx.arc(x, y, 8 + phase * 34, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    if (!active && view.k < REGION_LABEL_ZOOM) return
    ctx.fillStyle = active ? COLOURS[active] : COLOURS.quiet
    ctx.font = `9.5px ${MONO}`
    ctx.fillText(
      region.label.toUpperCase(),
      x + (region.dx ?? 9),
      y + (region.dy ?? 14),
    )
  }

  // A country that changes camp sends out rings in its new camp's colour
  const PULSE_MS = 7000
  let pulses = []
  function addPulse(iso, camp) {
    const f = countries.find((x) => x.id === iso)
    if (!f) return
    const [lon, lat] = geoCentroid(f)
    pulses.push({
      lon,
      lat,
      rgb: BLOC_RGB[camp ?? 'neutral'] ?? [200, 214, 230],
      t0: performance.now(),
    })
  }
  function drawPulses() {
    const now = performance.now()
    pulses = pulses.filter((p) => now - p.t0 < PULSE_MS)
    for (const p of pulses) {
      const [x, y] = project(p.lon, p.lat)
      const age = (now - p.t0) / PULSE_MS
      for (let ring = 0; ring < 3; ring++) {
        const phase = ((now - p.t0) / 1400 + ring / 3) % 1
        const r = (6 + phase * 38) * Math.sqrt(view.k)
        ctx.strokeStyle = rgba(p.rgb, (1 - phase) * 0.9 * (1 - age))
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.stroke()
      }
    }
  }

  // A flashpoint glows warmer as it heats up, and throbs once it is at war
  function drawHotspot(id, h, t) {
    const region = REGIONS[data.hotspots[id].region]
    if (!region) return
    const [x, y] = project(region.lon, region.lat)
    const heat = clamp((h.level - 25) / 70, 0, 1)
    if (heat <= 0 && !h.war) return
    const rgb = h.war ? [224, 71, 58] : [224, 164 - heat * 80, 58]
    const pulse = h.war ? 0.75 + 0.25 * Math.sin(t / 260) : 1
    const r = (14 + heat * 26) * Math.sqrt(view.k) * pulse
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rgba(rgb, 0.1 + heat * 0.35))
    g.addColorStop(1, rgba(rgb, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  function drawSubContact(card, t) {
    const [x, y] = project(REGIONS.baltic.lon - 1.2, REGIONS.baltic.lat)
    const spread = (3 + (100 - card.confidence) * 0.12) * Math.sqrt(view.k)
    ctx.strokeStyle = COLOURS.crisis
    ctx.setLineDash([3, 4])
    ctx.beginPath()
    ctx.ellipse(x, y, spread * 1.5, spread, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    if (Math.floor(t / 500) % 2 === 0) {
      ctx.fillStyle = COLOURS.crisis
      ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
    }
  }

  // Great-circle tracks: on a flat map they arc north over the Arctic
  function drawLaunchTracks(card, t) {
    const progress = 1 - card.remaining / card.def.deadlineMinutes
    // An event can set its own tracks; by default, from the Barents Sea to the US
    const from = card.def.tracks?.from ?? [
      REGIONS.barents.lon,
      REGIONS.barents.lat,
    ]
    const targets = card.def.tracks?.to ?? [
      [-104, 47],
      [-101, 42],
      [-97, 45],
    ]
    const steps = 64
    const upto = Math.max(
      1,
      Math.floor(steps * Math.min(progress * 0.9 + 0.08, 1)),
    )
    ctx.strokeStyle = COLOURS.critical
    ctx.lineWidth = 1.25
    ctx.setLineDash([5, 5])
    ctx.lineDashOffset = -t / 60
    for (const end of targets) {
      const along = geoInterpolate(from, end)
      ctx.beginPath()
      for (let i = 0; i <= upto; i += 1) {
        const [px, py] = viewProjection(along(i / steps))
        if (i === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.lineDashOffset = 0
  }

  function drawLegend() {
    const items = [
      ['NATO', rgba(BLOC_RGB.nato, 0.5)],
      ['Russia and allies', rgba(BLOC_RGB.russia, 0.5)],
      ['China and allies', rgba(BLOC_RGB.china, 0.5)],
      ['Partners (lighter shade)', rgba([200, 214, 230], 0.15)],
      ['Changed camp (dashed outline)', null],
    ]
    ctx.font = `10px ${MONO}`
    let y = h - 18 - items.length * 16
    for (const [label, colour] of items) {
      if (colour) {
        ctx.fillStyle = colour
        ctx.fillRect(14, y - 8, 10, 10)
      } else {
        ctx.setLineDash([3, 2])
        ctx.strokeStyle = COLOURS.quiet
        ctx.lineWidth = 1
        ctx.strokeRect(14.5, y - 7.5, 9, 9)
        ctx.setLineDash([])
      }
      ctx.fillStyle = COLOURS.quiet
      ctx.fillText(label.toUpperCase(), 30, y + 1)
      y += 16
    }
    ctx.fillText('EQUAL EARTH PROJECTION · MAP DATA: NATURAL EARTH', 14, h - 12)
  }

  function draw(state, t) {
    const dt = lastT ? t - lastT : 16
    lastT = t

    followCard(state?.card ?? null)

    // Ease towards the target view (zoom eased in log space so it feels even)
    if (target) {
      const e = 1 - Math.exp(-dt / 140)
      const k = Math.exp(
        Math.log(view.k) + (Math.log(target.k) - Math.log(view.k)) * e,
      )
      const next = {
        k,
        x: view.x + (target.x - view.x) * e,
        y: view.y + (target.y - view.y) * e,
      }
      const done =
        Math.abs(target.k - k) < 0.002 &&
        Math.abs(target.x - next.x) < 0.5 &&
        Math.abs(target.y - next.y) < 0.5
      setView(done ? target : next)
      if (done) target = null
    }

    // Re-render the static layer sharp once the view has been still for a moment
    const moved =
      bitmapView &&
      (bitmapView.k !== view.k ||
        bitmapView.x !== view.x ||
        bitmapView.y !== view.y)
    if (moved && !target && !dragging && performance.now() - lastChange > 120)
      drawBase()

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = COLOURS.ocean
    ctx.fillRect(0, 0, w, h)
    if (bitmapView) {
      const s = view.k / bitmapView.k
      ctx.drawImage(
        base,
        view.x - bitmapView.x * s,
        view.y - bitmapView.y * s,
        w * s,
        h * s,
      )
    }

    applyView(viewProjection, view)
    const top = crop.top * view.k + view.y
    const bottom = crop.bottom * view.k + view.y
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, top, w, bottom - top)
    ctx.clip()

    updateHover()
    if (hovered) {
      ctx.beginPath()
      livePath(hovered)
      ctx.strokeStyle = COLOURS.hover
      ctx.lineWidth = 1
      ctx.stroke()
    }

    const card = state?.card
    const hot = new Set()
    drawPulses(t)
    for (const [id, h] of Object.entries(state?.hotspots ?? {})) {
      drawHotspot(id, h, t)
      if (h.war || h.level >= 70) hot.add(data.hotspots[id].region)
    }
    for (const [id, region] of Object.entries(REGIONS)) {
      const active = card && card.def.region === id ? card.def.band : null
      drawRegion(region, active ?? (hot.has(id) ? 'warm' : null), t)
    }
    for (const c of CAPITALS) drawCapital(c)

    if (card?.def.mapOverlay === 'submarine-contact') drawSubContact(card, t)
    if (card?.def.mapOverlay === 'launch-tracks') drawLaunchTracks(card, t)
    ctx.restore()

    drawLegend()
  }

  // Called every frame with the simulation's allies; redraws the map only when
  // an ally's trust moves into a new band of 10 or its mood changes
  function setAllies(allies) {
    const key = Object.entries(allies)
      .map(([id, a]) => `${id}:${Math.round(a.trust / 10)}:${a.mood}`)
      .join('|')
    for (const [id, a] of Object.entries(allies)) {
      const info = byAllyId[id]
      if (info) {
        info.trust = a.trust
        info.mood = a.mood
      }
    }
    if (key === allyKey) return
    allyKey = key
    lastHoverKey = ''
    drawBase()
  }

  // The side you play: its leader country is marked "(you)" in tooltips
  function setSide(id, self = null) {
    side = id
    selfAlly = self
    allyKey = ''
    // Forget the last game's trust shading
    for (const info of Object.values(byAllyId)) {
      delete info.trust
      delete info.mood
    }
    for (const info of Object.values(index)) {
      delete info.camp
      delete info.drift
      delete info.lastCamp
    }
    pulses = []
    campKey = ''
  }

  // Camps and drifts from alignment.js; the base layer is redrawn only on change
  let campKey = ''
  function setCamps(countries) {
    const key = Object.values(countries)
      .map((c) => `${c.iso}:${c.camp ?? '-'}:${driftOf(c) ?? '-'}`)
      .join('|')
    if (key === campKey) return
    const first = campKey === ''
    campKey = key
    for (const c of Object.values(countries)) {
      const info = index[c.iso]
      if (!info) continue
      if (!first && (info.lastCamp ?? c.startCamp) !== c.camp)
        addPulse(c.iso, c.camp)
      info.lastCamp = c.camp
      // Only a change from where the country started is shown
      info.camp = c.camp === c.startCamp ? undefined : c.camp
      info.drift = driftOf(c)
    }
    lastHoverKey = ''
    drawBase()
  }

  return { draw, resize, setAllies, setSide, setCamps }
}
