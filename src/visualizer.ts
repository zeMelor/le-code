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
 * Paints a lush twilight nebula sanctuary, fine sacred-compass geometry, connected star
 * constellations, harmony-reactive aurora shifts, 12-band spectral mandala, and vivid ripples.
 */
export class ResonatorCanvas {
  readonly canvas: Canvas
  private readonly isAndroid = device.platform === "android"
  private readonly size = device.platform === "android" ? 256 : 512
  private readonly minInterval = device.platform === "android" ? 0.095 : 0.042
  private readonly idleInterval = device.platform === "android" ? 0.28 : 0.14
  private ripples: Ripple[] = []
  private bands = [0.22, 0.28, 0.24, 0.32, 0.25, 0.2, 0.24, 0.3, 0.22, 0.27, 0.21, 0.24]
  private mood: MoodId = "aether"
  private chordIndex = 0
  private chordWave = 0
  private overdrive = 0
  private accum = 0
  private pulsePhase = 0
  private energy = 0.24
  private dirty = true

  private readonly stars: Array<{ x: number; y: number; r: number; ph: number }> = []
  private readonly starLinks: Array<[number, number]> = []

  constructor() {
    this.canvas = new Canvas(this.size, this.size, { pixelRatio: 1 })
    const starCount = this.isAndroid ? 32 : 52
    const maxLinks = this.isAndroid ? 14 : 24
    for (let i = 0; i < starCount; i++) {
      const a = Math.sin(i * 12.9898) * 43758.5453
      const b = Math.sin(i * 78.233) * 43758.5453
      this.stars.push({
        x: (a - Math.floor(a)) * 0.88 + 0.06,
        y: (b - Math.floor(b)) * 0.88 + 0.06,
        r: 1.0 + (i % 3) * 0.6,
        ph: i * 0.7,
      })
    }
    for (let i = 0; i < this.stars.length; i++) {
      for (let j = i + 1; j < this.stars.length; j++) {
        const d = Math.hypot(this.stars[i].x - this.stars[j].x, this.stars[i].y - this.stars[j].y)
        if (d < 0.145 && this.starLinks.length < maxLinks) {
          this.starLinks.push([i, j])
        }
      }
    }
    this.redraw()
    this.canvas.update()
  }

  setMood(mood: MoodId): void {
    this.mood = mood
    this.dirty = true
  }

  setChordIndex(idx: number): void {
    this.chordIndex = idx % 4
    this.chordWave = 1.0
    this.energy = Math.min(1, this.energy + 0.35)
    this.dirty = true
  }

  setOverdrive(level: number): void {
    const clamped = Math.max(0, Math.min(1, level))
    if (Math.abs(clamped - this.overdrive) > 0.03) {
      this.overdrive = clamped
      this.dirty = true
    }
  }

  addImpact(worldX: number, worldY: number, normPitch: number, colorHex?: string): void {
    const u = Math.max(0.06, Math.min(0.94, (worldX + 3.35) / 6.7))
    const v = Math.max(0.06, Math.min(0.94, 1 - (worldY + 4.7) / 9.0))
    const theme = MOOD_THEMES[this.mood]
    this.ripples.push({
      u,
      v,
      radius: 10,
      maxRadius: 118 + normPitch * 64,
      alpha: 0.92,
      color: colorHex ?? theme.primaryHex,
    })
    const maxRipples = this.isAndroid ? 5 : 10
    if (this.ripples.length > maxRipples) this.ripples.shift()

    const bandIdx = Math.min(this.bands.length - 1, Math.floor(normPitch * this.bands.length))
    this.bands[bandIdx] = Math.min(1, this.bands[bandIdx] + 0.72)
    const prev = (bandIdx - 1 + this.bands.length) % this.bands.length
    const next = (bandIdx + 1) % this.bands.length
    this.bands[prev] = Math.min(1, this.bands[prev] + 0.36)
    this.bands[next] = Math.min(1, this.bands[next] + 0.36)
    this.energy = Math.min(1, this.energy + 0.32)
    this.dirty = true
  }

  step(dt: number): void {
    this.pulsePhase += dt * 1.4
    this.energy = Math.max(0.22, this.energy * Math.pow(0.32, dt))
    if (this.chordWave > 0.01) {
      this.chordWave = Math.max(0, this.chordWave - dt * 0.9)
    }

    let active = this.chordWave > 0.01
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]
      r.radius += dt * 165
      r.alpha -= dt * 1.2
      if (r.alpha <= 0.03 || r.radius >= r.maxRadius) {
        this.ripples.splice(i, 1)
      } else {
        active = true
      }
    }
    for (let i = 0; i < this.bands.length; i++) {
      if (this.bands[i] > 0.2) {
        this.bands[i] = Math.max(0.18, this.bands[i] * Math.pow(0.22, dt))
        active = true
      }
    }

    this.accum += dt
    if ((active || this.dirty || this.accum >= this.idleInterval) && this.accum >= this.minInterval) {
      this.accum = 0
      this.dirty = false
      this.redraw()
      this.canvas.update()
    }
  }

  private redraw(): void {
    const c = this.canvas
    const S = this.size
    const k = S / 512
    const half = S * 0.5
    const theme = MOOD_THEMES[this.mood]
    const chordColors = [theme.primaryHex, theme.secondaryHex, theme.accentHex, theme.ringHex]
    const activeAuraColor = chordColors[this.chordIndex % chordColors.length]

    c.reset()

    // Lush deep sapphire/twilight sanctuary gradient (not dead pitch black)
    const bg = c.createRadialGradient(half, half * 0.78, 18 * k, half, half, half * 1.25)
    bg.addColorStop(0, theme.floorHex)
    bg.addColorStop(0.55, theme.skyHex)
    bg.addColorStop(1, "#030612")
    c.fillStyle = bg
    c.fillRect(0, 0, S, S)

    if (!this.isAndroid) {
      // Vertical cathedral light column glowing softly through the center
      const beam = c.createLinearGradient(0, 0, S, 0)
      beam.addColorStop(0, "rgba(0,0,0,0)")
      beam.addColorStop(0.35, "rgba(0,0,0,0)")
      beam.addColorStop(0.5, theme.primaryHex)
      beam.addColorStop(0.65, "rgba(0,0,0,0)")
      beam.addColorStop(1, "rgba(0,0,0,0)")
      c.globalAlpha = 0.09 + this.energy * 0.08
      c.fillStyle = beam
      c.fillRect(0, 0, S, S)
    }

    // Drifting nebula aurora synced with the 4-chord harmony
    const ox = Math.cos(this.pulsePhase * 0.3) * 62 * k
    const oy = Math.sin(this.pulsePhase * 0.24) * 48 * k
    const aura = c.createRadialGradient(
      half + ox,
      half + oy,
      14 * k,
      half + ox,
      half + oy,
      (235 + this.energy * 70) * k,
    )
    aura.addColorStop(0, activeAuraColor)
    aura.addColorStop(1, "rgba(0,0,0,0)")
    c.globalAlpha = 0.24 + this.energy * 0.22
    c.fillStyle = aura
    c.fillRect(0, 0, S, S)

    if (!this.isAndroid) {
      const aura2 = c.createRadialGradient(half - ox, half - oy, 10 * k, half - ox, half - oy, 195 * k)
      aura2.addColorStop(0, theme.secondaryHex)
      aura2.addColorStop(1, "rgba(0,0,0,0)")
      c.globalAlpha = 0.14 + this.energy * 0.14
      c.fillStyle = aura2
      c.fillRect(0, 0, S, S)
    }

    // Supernova Overdrive golden aurora crown when high-combo resonance triggers!
    if (this.overdrive > 0.02) {
      const superGlow = c.createRadialGradient(half, half, 20 * k, half, half, 255 * k)
      superGlow.addColorStop(0, "#fde047")
      superGlow.addColorStop(0.55, theme.accentHex)
      superGlow.addColorStop(1, "rgba(0,0,0,0)")
      c.globalAlpha = this.overdrive * 0.28
      c.fillStyle = superGlow
      c.fillRect(0, 0, S, S)
    }

    // Expanding harmonic chord breath wave
    if (this.chordWave > 0.02) {
      const cwRadius = (42 + (1 - this.chordWave) * 235) * k
      c.globalAlpha = this.chordWave * 0.45
      c.strokeStyle = activeAuraColor
      c.lineWidth = Math.max(1.2, 2.6 * k)
      c.beginPath()
      c.arc(half, half, cwRadius, 0, Math.PI * 2)
      c.stroke()
    }

    // Subtle sacred constellation star web
    c.strokeStyle = activeAuraColor
    c.lineWidth = Math.max(0.8, 1 * k)
    c.globalAlpha = 0.14 + this.energy * 0.09
    c.beginPath()
    for (const [i, j] of this.starLinks) {
      c.moveTo(this.stars[i].x * S, this.stars[i].y * S)
      c.lineTo(this.stars[j].x * S, this.stars[j].y * S)
    }
    c.stroke()

    // Twinkling ambient stars (batched into 2 passes instead of 52 separate fills)
    c.fillStyle = "#f1f5f9"
    for (let pass = 0; pass < 2; pass++) {
      c.globalAlpha = pass === 0 ? 0.34 : 0.58
      c.beginPath()
      for (let i = pass; i < this.stars.length; i += 2) {
        const st = this.stars[i]
        const sx = st.x * S
        const sy = st.y * S
        const sr = Math.max(0.9, st.r * k)
        c.moveTo(sx + sr, sy)
        c.arc(sx, sy, sr, 0, Math.PI * 2)
      }
      c.fill()
    }

    // Fine celestial compass circles & degree ticks
    for (let r = 1; r <= 3; r++) {
      c.globalAlpha = 0.2 + 0.08 * Math.sin(this.pulsePhase + r) + this.energy * 0.12
      c.strokeStyle = r === 2 ? activeAuraColor : theme.primaryHex
      c.lineWidth = Math.max(0.9, (r === 1 ? 2.0 : 1.25) * k)
      c.beginPath()
      c.arc(half, half, r * 66 * k, 0, Math.PI * 2)
      c.stroke()
    }
    // Delicate compass crosshairs
    c.strokeStyle = theme.primaryHex
    c.globalAlpha = 0.12
    c.lineWidth = Math.max(0.8, 1 * k)
    c.beginPath()
    c.moveTo(half, 28 * k)
    c.lineTo(half, S - 28 * k)
    c.moveTo(28 * k, half)
    c.lineTo(S - 28 * k, half)
    c.stroke()

    // 12-band symmetrical spectral mandala in the heart of the sanctuary
    c.lineCap = "round"
    c.lineWidth = Math.max(2, 4 * k)
    for (let i = 0; i < this.bands.length; i++) {
      const val = this.bands[i]
      const a1 = (i / this.bands.length) * Math.PI * 2 + this.pulsePhase * 0.09
      const inner = 30 * k
      const outer = (30 + val * 96) * k
      c.globalAlpha = 0.32 + val * 0.65
      c.strokeStyle = i % 3 === 0 ? theme.accentHex : i % 2 === 0 ? activeAuraColor : theme.secondaryHex
      c.beginPath()
      c.moveTo(half + Math.cos(a1) * inner, half + Math.sin(a1) * inner)
      c.lineTo(half + Math.cos(a1) * outer, half + Math.sin(a1) * outer)
      c.stroke()
    }

    // Crisp double-wave impact ripples (kept cleanly inside the sanctuary)
    for (const rp of this.ripples) {
      const cx = rp.u * S
      const cy = rp.v * S
      const rad = rp.radius * k

      c.globalAlpha = Math.max(0, rp.alpha * 0.85)
      c.strokeStyle = rp.color
      c.lineWidth = Math.max(1.5, 3.2 * k)
      c.beginPath()
      c.arc(cx, cy, rad, 0, Math.PI * 2)
      c.stroke()

      if (rp.radius > 22 && !this.isAndroid) {
        c.globalAlpha = Math.max(0, rp.alpha * 0.45)
        c.lineWidth = Math.max(1, 1.6 * k)
        c.beginPath()
        c.arc(cx, cy, rad * 0.6, 0, Math.PI * 2)
        c.stroke()
      }

      c.globalAlpha = Math.max(0, rp.alpha * 0.42)
      c.fillStyle = rp.color
      c.beginPath()
      c.arc(cx, cy, Math.max(2.5, rad * 0.16), 0, Math.PI * 2)
      c.fill()
    }
    c.globalAlpha = 1
  }
}
