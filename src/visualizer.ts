import { MOOD_THEMES, type MoodId } from "./types"

interface Ripple {
  u: number
  v: number
  radius: number
  maxRadius: number
  alpha: number
  color: string
}

/**
 * Retained LeCodes `Canvas` procedural texture mapped directly onto the 3D Resonator Backplate.
 * Paints luminous sacred geometry, starfield shimmer, 12-band spectral mandala, and vivid soundwaves.
 */
export class ResonatorCanvas {
  readonly canvas: Canvas
  private readonly size = 512
  private ripples: Ripple[] = []
  private bands = [0.16, 0.22, 0.18, 0.26, 0.2, 0.15, 0.19, 0.24, 0.17, 0.21, 0.16, 0.18]
  private mood: MoodId = "aether"
  private accum = 0
  private pulsePhase = 0
  private energy = 0.15
  private dirty = true

  // Deterministic starfield dots for atmospheric depth
  private readonly stars: Array<{ x: number; y: number; r: number; ph: number }> = []

  constructor() {
    this.canvas = new Canvas(this.size, this.size, { pixelRatio: 1 })
    for (let i = 0; i < 42; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453
      const b = Math.sin(i * 78.233) * 43758.5453
      this.stars.push({
        x: (a - Math.floor(a)) * 0.88 + 0.06,
        y: (b - Math.floor(b)) * 0.88 + 0.06,
        r: 1.0 + (i % 3) * 0.65,
        ph: i * 0.7,
      })
    }
    this.redraw()
    this.canvas.update()
  }

  setMood(mood: MoodId): void {
    this.mood = mood
    this.dirty = true
  }

  addImpact(worldX: number, worldY: number, normPitch: number, colorHex?: string): void {
    const u = Math.max(0.06, Math.min(0.94, (worldX + 3.35) / 6.7))
    const v = Math.max(0.06, Math.min(0.94, 1 - (worldY + 4.7) / 9.0))
    const theme = MOOD_THEMES[this.mood]
    this.ripples.push({
      u,
      v,
      radius: 10,
      maxRadius: 120 + normPitch * 68,
      alpha: 0.96,
      color: colorHex ?? theme.primaryHex,
    })
    if (this.ripples.length > 12) this.ripples.shift()

    const bandIdx = Math.min(this.bands.length - 1, Math.floor(normPitch * this.bands.length))
    this.bands[bandIdx] = Math.min(1, this.bands[bandIdx] + 0.68)
    const prev = (bandIdx - 1 + this.bands.length) % this.bands.length
    const next = (bandIdx + 1) % this.bands.length
    this.bands[prev] = Math.min(1, this.bands[prev] + 0.34)
    this.bands[next] = Math.min(1, this.bands[next] + 0.34)
    this.energy = Math.min(1, this.energy + 0.32)
    this.dirty = true
  }

  step(dt: number): void {
    this.pulsePhase += dt * 1.5
    this.energy = Math.max(0.14, this.energy * Math.pow(0.28, dt))

    let active = false
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      r.radius += dt * 175
      r.alpha -= dt * 1.15
      if (r.alpha <= 0.03 || r.radius >= r.maxRadius) {
        this.ripples.splice(i, 1)
      } else {
        active = true
      }
    }
    for (let i = 0; i < this.bands.length; i++) {
      if (this.bands[i] > 0.14) {
        this.bands[i] = Math.max(0.12, this.bands[i] * Math.pow(0.2, dt))
        active = true
      }
    }

    this.accum += dt
    // Upload texture at ~24 Hz while animated (gentle heartbeat even at rest)
    if ((active || this.dirty || this.accum >= 0.16) && this.accum >= 0.042) {
      this.accum = 0
      this.dirty = false
      this.redraw()
      this.canvas.update()
    }
  }

  private redraw(): void {
    const c = this.canvas
    const S = this.size
    const half = S * 0.5
    const theme = MOOD_THEMES[this.mood]

    c.reset()

    // Deep cosmic gradient reacting subtly to musical energy
    const bg = c.createRadialGradient(half, half * 0.92, 16, half, half, half * 1.15)
    bg.addColorStop(0, theme.floorHex)
    bg.addColorStop(0.65, theme.skyHex)
    bg.addColorStop(1, "#02040a")
    c.fillStyle = bg
    c.fillRect(0, 0, S, S)

    // Soft central aura glow synced with musical energy
    const aura = c.createRadialGradient(half, half, 8, half, half, 170 + this.energy * 60)
    aura.addColorStop(0, theme.primaryHex)
    aura.addColorStop(1, "rgba(0,0,0,0)")
    c.globalAlpha = 0.11 + this.energy * 0.16
    c.fillStyle = aura
    c.fillRect(0, 0, S, S)

    // Subtle harmonic coordinate grid
    c.strokeStyle = theme.primaryHex
    c.globalAlpha = 0.14
    c.lineWidth = 1
    for (let i = 1; i <= 5; i++) {
      const p = (S / 6) * i
      c.beginPath()
      c.moveTo(p, 18)
      c.lineTo(p, S - 18)
      c.moveTo(18, p)
      c.lineTo(S - 18, p)
      c.stroke()
    }

    // Twinkling ambient constellations
    c.fillStyle = "#e2e8f0"
    for (const st of this.stars) {
      c.globalAlpha = 0.18 + 0.25 * (0.5 + 0.5 * Math.sin(this.pulsePhase * 1.2 + st.ph))
      c.beginPath()
      c.arc(st.x * S, st.y * S, st.r, 0, Math.PI * 2)
      c.fill()
    }

    // Concentric astrolabe harmonic rings
    for (let r = 1; r <= 3; r++) {
      c.globalAlpha = 0.18 + 0.08 * Math.sin(this.pulsePhase + r) + this.energy * 0.1
      c.strokeStyle = r === 2 ? theme.secondaryHex : theme.primaryHex
      c.lineWidth = r === 1 ? 2 : 1.4
      c.beginPath()
      c.arc(half, half, r * 62, 0, Math.PI * 2)
      c.stroke()
    }

    // 12-band symmetrical spectral mandala in the heart of the monument
    c.lineCap = "round"
    c.lineWidth = 4.5
    for (let i = 0; i < this.bands.length; i++) {
      const val = this.bands[i]
      const a1 = (i / this.bands.length) * Math.PI * 2 + this.pulsePhase * 0.08
      const inner = 26
      const outer = inner + val * 86
      c.globalAlpha = 0.28 + val * 0.68
      c.strokeStyle = i % 3 === 0 ? theme.accentHex : i % 2 === 0 ? theme.primaryHex : theme.secondaryHex
      c.beginPath()
      c.moveTo(half + Math.cos(a1) * inner, half + Math.sin(a1) * inner)
      c.lineTo(half + Math.cos(a1) * outer, half + Math.sin(a1) * outer)
      c.stroke()
    }

    // Vivid double-wave impact ripples
    for (const rp of this.ripples) {
      const cx = rp.u * S
      const cy = rp.v * S

      c.globalAlpha = Math.max(0, rp.alpha)
      c.strokeStyle = rp.color
      c.lineWidth = 3.5
      c.beginPath()
      c.arc(cx, cy, rp.radius, 0, Math.PI * 2)
      c.stroke()

      // Echo inner wave
      if (rp.radius > 22) {
        c.globalAlpha = Math.max(0, rp.alpha * 0.5)
        c.lineWidth = 1.8
        c.beginPath()
        c.arc(cx, cy, rp.radius * 0.62, 0, Math.PI * 2)
        c.stroke()
      }

      // Luminous impact flash core
      c.globalAlpha = Math.max(0, rp.alpha * 0.45)
      c.fillStyle = rp.color
      c.beginPath()
      c.arc(cx, cy, Math.max(4, rp.radius * 0.18), 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
  }
}
