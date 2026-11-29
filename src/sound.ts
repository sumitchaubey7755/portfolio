import { useGame } from './state'

let ctx: AudioContext | null = null

function tone(freq: number, start: number, dur: number, gain = 0.06, type: OscillatorType = 'triangle', toFreq?: number) {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, ctx.currentTime + start)
  if (toFreq) osc.frequency.exponentialRampToValueAtTime(toFreq, ctx.currentTime + start + dur)
  g.gain.setValueAtTime(0, ctx.currentTime + start)
  g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur)
  osc.connect(g).connect(ctx.destination)
  osc.start(ctx.currentTime + start)
  osc.stop(ctx.currentTime + start + dur + 0.02)
}

function ready() {
  if (useGame.getState().muted) return false
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return true
  } catch {
    return false
  }
}

function noise(dur: number, gain: number, from: number, to: number) {
  if (!ctx) return
  const len = Math.floor(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2)
  const src = ctx.createBufferSource()
  src.buffer = buf
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(from, ctx.currentTime)
  filter.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + dur)
  const g = ctx.createGain()
  g.gain.value = gain
  src.connect(filter).connect(g).connect(ctx.destination)
  src.start()
}

let lastBump = 0

export const sound = {
  shot(kind: 'pistol' | 'smg' | 'rifle' | 'bolt' = 'bolt', volume = 1) {
    if (!ready()) return
    if (kind === 'bolt') {
      noise(0.45, 0.5 * volume, 5200, 260)
      tone(120, 0, 0.22, 0.3 * volume, 'sine', 45)
    } else if (kind === 'rifle') {
      noise(0.22, 0.36 * volume, 4600, 420)
      tone(150, 0, 0.12, 0.2 * volume, 'sine', 60)
    } else if (kind === 'smg') {
      noise(0.13, 0.26 * volume, 5600, 700)
      tone(210, 0, 0.07, 0.12 * volume, 'sine', 90)
    } else {
      noise(0.16, 0.3 * volume, 6200, 600)
      tone(260, 0, 0.08, 0.14 * volume, 'sine', 100)
    }
  },
  hurt() {
    if (!ready()) return
    tone(190, 0, 0.16, 0.14, 'sawtooth', 90)
  },
  pickup() {
    if (!ready()) return
    tone(660, 0, 0.08, 0.06)
    tone(990, 0.07, 0.12, 0.06)
  },
  heal() {
    if (!ready()) return
    ;[440, 554, 659].forEach((f, i) => tone(f, i * 0.09, 0.25, 0.06))
  },
  down() {
    if (!ready()) return
    tone(300, 0, 0.3, 0.08, 'triangle', 120)
  },
  bolt() {
    if (!ready()) return
    tone(900, 0.18, 0.04, 0.05, 'square')
    tone(650, 0.33, 0.05, 0.05, 'square')
  },
  reload() {
    if (!ready()) return
    ;[0, 0.35, 0.7, 1.05].forEach((t) => tone(520, t, 0.05, 0.05, 'square'))
    tone(820, 1.4, 0.06, 0.06, 'square')
  },
  ding() {
    if (!ready()) return
    tone(1900, 0, 0.5, 0.09, 'sine')
    tone(2850, 0, 0.3, 0.05, 'sine')
  },
  thud() {
    if (ready()) tone(95, 0, 0.14, 0.16, 'sine', 50)
  },
  empty() {
    if (ready()) tone(1200, 0, 0.03, 0.04, 'square')
  },
  jump() {
    if (ready()) tone(330, 0, 0.16, 0.04, 'sine', 620)
  },
  boing() {
    if (ready()) tone(180, 0, 0.42, 0.07, 'sine', 900)
  },
  bump() {
    const now = performance.now()
    if (now - lastBump < 110) return
    lastBump = now
    if (ready()) tone(150, 0, 0.12, 0.08, 'sine', 70)
  },
  honk() {
    if (!ready()) return
    tone(392, 0, 0.11, 0.035, 'square')
    tone(392, 0.15, 0.2, 0.035, 'square')
  },
  star() {
    if (!ready()) return
    ;[784, 988, 1175, 1568].forEach((f, i) => tone(f, i * 0.07, 0.3, 0.05))
  },
  check() {
    if (ready()) tone(1175, 0, 0.12, 0.04)
  },
  stamp() {
    if (!ready()) return
    tone(523, 0, 0.18)
    tone(784, 0.09, 0.26)
  },
  done() {
    if (!ready()) return
    ;[523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.4))
  },
}
