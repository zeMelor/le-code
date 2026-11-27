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
 * Paints harmonic ripples, constellation grid lines, and an 8-band spectral mandala on every hit.
 */
export class ResonatorCanvas {
  readonly canvas: Canvas
  private readonly size = 384
  private ripples: Ripple[] = []
  private bands = [0.12, 0.18, 0.14, 0.22, 0.16, 0.12, 0.15, 0.1]
  private mood: MoodId = "aether"
  private accum = 0
  private pulsePhase = 0
  private dirty = true

  constructor() {
    this.canvas = new Canvas(this.size, this.size, { pixelRatio: 1 })
    this.redraw()
  }

  setMood(mood: MoodId): void {
    this.mood = mood
    this.dirty = true
  }

  addImpact(worldX: number, worldY: number, normPitch: number, colorHex?: string): void {
    const u = Math.max(0.08, Math.min(0.92, (worldX + 3.4) / 6.8))
    const v = Math.max(0.08, Math.min(0.92, 1 - (worldY + 4.7) / 9.4))
    const theme = MOOD_THEMES[this.mood]
    this.ripples.push({
      u,
      v,
      radius: 8,
      maxRadius: 96 + normPitch * 46,
      alpha: 0.92,
      color: colorHex ?? theme.primaryHex,
    })
    if (this.ripples.length > 10) this.ripples.shift()

    const bandIdx = Math.min(this.bands.length - 1, Math.floor(normPitch * this.bands.length))
    this.bands[bandIdx] = Math.min(1, this.bands[bandIdx] + 0.58)
    if (bandIdx > 0) this.bands[bandIdx - 1] = Math.min(1, this.bands[bandIdx - 1] + 0.25)
    if (bandIdx < this.bands.length - 1) this.bands[bandIdx + 1] = Math.min(1, this.bands[bandIdx + 1] + 0.25)
    this.dirty = true
  }

  step(dt: number): void {
    this.pulsePhase += dt * 1.4
    let active = false
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      r.radius += dt * 135
      r.alpha -= dt * 1.25
      if (r.alpha <= 0.03 || r.radius >= r.maxRadius) {
        this.ripples.splice(i, 1)
      } else {
        active = true
      }
    }
    for (let i = 0; i < this.bands.length; i++) {
      if (this.bands[i] > 0.1) {
        this.bands[i] = Math.max(0.08, this.bands[i] * Math.pow(0.18, dt))
        active = true
      }
    }

    this.accum += dt
    // Re-upload texture at ~24 Hz only while animated so GPU bandwidth stays tiny
    if ((active || this.dirty) && this.accum >= 0.042) {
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

    // Deep obsidian radial backdrop
    const bg = c.createRadialGradient(half, half, 12, half, half, half)
    bg.addColorStop(0, theme.floorHex)
    bg.addColorStop(1, theme.skyHex)
    c.fillStyle = bg
    c.fillRect(0, 0, S, S)

    // Subtle sacred geometry / harmonic grid
    c.strokeStyle = theme.primaryHex
    c.globalAlpha = 0.12
    c.lineWidth = 1
    for (let i = 1; i <= 5; i++) {
      const p = (S / 6) * i
      c.beginPath()
      c.moveTo(p, 16)
      c.lineTo(p, S - 16)
      c.moveTo(16, p)
      c.lineTo(S - 16, p)
      c.stroke()
    }

    // Concentric central harmonic rings
    for (let r = 1; r <= 3; r++) {
      c.globalAlpha = 0.09 + 0.04 * Math.sin(this.pulsePhase + r)
      c.strokeStyle = r === 2 ? theme.secondaryHex : theme.primaryHex
      c.lineWidth = 1.5
      c.beginPath()
      c.arc(half, half, r * 48, 0, Math.PI * 2)
      c.stroke()
    }

    // Equalizer radial spokes in the center
    c.lineCap = "round"
    c.lineWidth = 4
    for (let i = 0; i < this.bands.length; i++) {
      const val = this.bands[i]
      const a1 = (i / this.bands.length) * Math.PI * 2
      const a2 = a1 + Math.PI
      const inner = 22
      const outer = inner + val * 58
      c.globalAlpha = 0.2 + val * 0.65
      c.strokeStyle = i % 2 === 0 ? theme.primaryHex : theme.accentHex
      c.beginPath()
      c.moveTo(half + Math.cos(a1) * inner, half + Math.sin(a1) * inner)
      c.lineTo(half + Math.cos(a1) * outer, half + Math.sin(a1) * outer)
      c.moveTo(half + Math.cos(a2) * inner, half + Math.sin(a2) * inner)
      c.lineTo(half + Math.cos(a2) * outer, half + Math.sin(a2) * outer)
      c.stroke()
    }

    // Impact soundwave ripples
    for (const rp of this.ripples) {
      const cx = rp.u * S
      const cy = rp.v * S
      c.globalAlpha = Math.max(0, rp.alpha)
      c.strokeStyle = rp.color
      c.lineWidth = 3
      c.beginPath()
      c.arc(cx, cy, rp.radius, 0, Math.PI * 2)
      c.stroke()

      c.globalAlpha = Math.max(0, rp.alpha * 0.35)
      c.fillStyle = rp.color
      c.beginPath()
      c.arc(cx, cy, Math.max(3, rp.radius * 0.22), 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
  }
}
