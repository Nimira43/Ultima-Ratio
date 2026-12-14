// Tiny Web Audio cues: teleprinter clicks, alerts and the launch alarm

let ctx = null

function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)()
  return ctx
}

function tone(freq, duration, type = 'square', gain = 0.03, delay = 0) {
  if (!ctx) return
  const t = ctx.currentTime + delay
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  amp.gain.setValueAtTime(gain, t)
  amp.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(amp).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

export const sound = {
  unlock() {
    audio().resume()
  },
  click() {
    tone(1800, 0.015, 'square', 0.02)
    tone(1400, 0.015, 'square', 0.015, 0.05)
  },
  alert() {
    tone(660, 0.18, 'sine', 0.05)
    tone(660, 0.18, 'sine', 0.05, 0.3)
  },
  alarm() {
    for (let i = 0; i < 8; i += 1)
      tone(i % 2 ? 880 : 620, 0.2, 'sawtooth', 0.035, i * 0.24)
  },
  pause() {
    tone(220, 0.25, 'sine', 0.04)
  },
}
