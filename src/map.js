// Schematic war-room display. Real coastlines (Natural Earth) arrive in milestone 2;
// for now it is a lat/lon grid with capitals, flashpoints and live overlays.

const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace"

const VIEW = { lonMin: -130, lonMax: 150, latMin: 5, latMax: 80 }

const COLOURS = {
  nato: '#5b8fc9',
  russia: '#c98b5b',
  china: '#c9b85b',
  crisis: '#e0a43a',
  critical: '#e0473a',
  grid: 'rgba(91, 143, 201, 0.07)',
  gridMajor: 'rgba(91, 143, 201, 0.16)',
  label: 'rgba(200, 214, 230, 0.75)',
  quiet: 'rgba(200, 214, 230, 0.35)',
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

const REGIONS = {
  baltic: { lon: 19.5, lat: 57.4, label: 'Baltic Sea' },
  barents: { lon: 38, lat: 72, label: 'Barents Sea' },
  taiwan: { lon: 119.5, lat: 24.5, label: 'Taiwan Strait' },
}

export function createMap(canvas) {
  const ctx = canvas.getContext('2d')
  let w = 0
  let h = 0

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    w = rect.width
    h = rect.height
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  window.addEventListener('resize', resize)
  resize()

  const project = (lon, lat) => [
    ((lon - VIEW.lonMin) / (VIEW.lonMax - VIEW.lonMin)) * w,
    ((VIEW.latMax - lat) / (VIEW.latMax - VIEW.latMin)) * h,
  ]

  function drawGrid() {
    ctx.lineWidth = 1
    for (let lon = -120; lon <= 150; lon += 10) {
      const [x] = project(lon, 0)
      ctx.strokeStyle = lon % 30 === 0 ? COLOURS.gridMajor : COLOURS.grid
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (let lat = 10; lat <= 80; lat += 10) {
      const [, y] = project(0, lat)
      ctx.strokeStyle = lat % 30 === 0 ? COLOURS.gridMajor : COLOURS.grid
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
  }

  function drawCapital(c) {
    const [x, y] = project(c.lon, c.lat)
    const r = c.minor ? 2.5 : 5
    ctx.save()
    ctx.shadowColor = COLOURS[c.bloc]
    ctx.shadowBlur = c.minor ? 6 : 14
    ctx.fillStyle = COLOURS[c.bloc]
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    ctx.fillStyle = c.minor ? COLOURS.quiet : COLOURS.label
    ctx.font = `${c.minor ? 10 : 12}px ${MONO}`
    ctx.fillText(c.label.toUpperCase(), x + r + 5, y + 4)
  }

  function drawRegion(id, region, active, t) {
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
    if (active) {
      const phase = (t / 1400) % 1
      ctx.strokeStyle = COLOURS[active]
      ctx.globalAlpha = 1 - phase
      ctx.beginPath()
      ctx.arc(x, y, 8 + phase * 34, 0, Math.PI * 2)
      ctx.stroke()
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = active ? COLOURS[active] : COLOURS.quiet
    ctx.font = `10px ${MONO}`
    ctx.fillText(region.label.toUpperCase(), x + 9, y - 8)
  }

  function drawSubContact(card, t) {
    const [x, y] = project(REGIONS.baltic.lon - 1.2, REGIONS.baltic.lat - 0.8)
    const spread = 6 + (100 - card.confidence) * 0.5
    ctx.strokeStyle = COLOURS.crisis
    ctx.setLineDash([3, 4])
    ctx.beginPath()
    ctx.ellipse(x, y, spread * 1.6, spread, 0, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
    if (Math.floor(t / 500) % 2 === 0) {
      ctx.fillStyle = COLOURS.crisis
      ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
    }
  }

  function drawLaunchTracks(card, t) {
    const progress = 1 - card.remaining / card.def.deadlineMinutes
    const [sx, sy] = project(REGIONS.barents.lon, REGIONS.barents.lat)
    const targets = [
      [-100, 47],
      [-104, 44],
      [-96, 45],
    ]
    ctx.strokeStyle = COLOURS.critical
    ctx.lineWidth = 1.25
    ctx.setLineDash([5, 5])
    ctx.lineDashOffset = -t / 60
    for (const [lon, lat] of targets) {
      const [ex, ey] = project(lon, lat)
      const cx = (sx + ex) / 2
      const cy = Math.min(sy, ey) - h * 0.22
      ctx.beginPath()
      const steps = 40
      const upto = Math.max(
        1,
        Math.floor(steps * Math.min(progress * 0.9 + 0.08, 1)),
      )
      for (let i = 0; i <= upto; i += 1) {
        const k = i / steps
        const x = (1 - k) ** 2 * sx + 2 * (1 - k) * k * cx + k ** 2 * ex
        const y = (1 - k) ** 2 * sy + 2 * (1 - k) * k * cy + k ** 2 * ey
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
    }
    ctx.setLineDash([])
    ctx.lineDashOffset = 0
  }

  function draw(state, t) {
    ctx.fillStyle = '#060a10'
    ctx.fillRect(0, 0, w, h)
    drawGrid()

    const card = state?.card
    for (const [id, region] of Object.entries(REGIONS)) {
      const active = card && card.def.region === id ? card.def.band : null
      drawRegion(id, region, active, t)
    }
    for (const c of CAPITALS) drawCapital(c)

    if (card?.def.mapOverlay === 'submarine-contact') drawSubContact(card, t)
    if (card?.def.mapOverlay === 'launch-tracks') drawLaunchTracks(card, t)

    ctx.fillStyle = COLOURS.quiet
    ctx.font = `10px ${MONO}`
    ctx.fillText('SCHEMATIC DISPLAY · PROTOTYPE', 12, h - 12)
  }

  return { draw, resize }
}
