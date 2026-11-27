import { MOOD_THEMES, type MoodId, type PieceKind } from "./types"

class AetherSoundEngine {
  private glass: Sound | null = null
  private synth: Sound | null = null
  private kalimba: Sound | null = null
  private bass: Sound | null = null
  private chord: Sound | null = null
  private drone: Sound | null = null
  private droneVoice: Voice | null = null

  private _muted = false
  private _ready = false
  private _mood: MoodId = "aether"
  private _lastNoteTime = 0

  async init(): Promise<void> {
    if (this._ready) return
    try {
      const [glass, synth, kalimba, bass, chord, drone] = await Promise.all([
        Sound.load(asset("../assets/audio/glass.wav")),
        Sound.load(asset("../assets/audio/synth.wav")),
        Sound.load(asset("../assets/audio/kalimba.wav")),
        Sound.load(asset("../assets/audio/bass.wav")),
        Sound.load(asset("../assets/audio/chord.wav"), { stereo: true }),
        Sound.load(asset("../assets/audio/drone.wav"), { stereo: true }),
      ])
      this.glass = glass
      this.synth = synth
      this.kalimba = kalimba
      this.bass = bass
      this.chord = chord
      this.drone = drone
      this._ready = true

      if (audio.supported) {
        audio.hrtf = true
        audio.hrtfVoices = 12
        this.applyMoodFX(this._mood)
        this.startDrone()
      }
    } catch (err) {
      console.warn("Audio init skipped:", err)
    }
  }

  get muted(): boolean {
    return this._muted
  }

  setMuted(muted: boolean): void {
    this._muted = muted
    if (audio.supported) {
      audio.master.muted = muted
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted)
    return this._muted
  }

  setMood(mood: MoodId): void {
    this._mood = mood
    if (audio.supported) {
      this.applyMoodFX(mood)
    }
  }

  private applyMoodFX(mood: MoodId): void {
    const synthBus = audio.bus("aether-notes")
    const ambBus = audio.bus("aether-amb")
    synthBus.volume = 0.92
    ambBus.volume = 0.22

    if (mood === "aether") {
      synthBus.reverb = { roomSize: 0.86, damping: 0.32, width: 1.0, mix: 0.42, preDelay: 0.025 }
      synthBus.echo = { delay: 0.28, decay: 0.36, mix: 0.22 }
    } else if (mood === "neon") {
      synthBus.reverb = { roomSize: 0.68, damping: 0.25, width: 0.95, mix: 0.3 }
      synthBus.echo = { delay: 0.21, decay: 0.46, mix: 0.3 }
    } else {
      synthBus.reverb = { roomSize: 0.54, damping: 0.52, width: 0.85, mix: 0.28, preDelay: 0.012 }
      synthBus.echo = { delay: 0.34, decay: 0.28, mix: 0.16 }
    }
    ambBus.reverb = "hall"
  }

  startDrone(): void {
    if (!this.drone || !audio.supported || this.droneVoice?.playing) return
    this.droneVoice = audio.play(this.drone, {
      volume: 0.26,
      loop: true,
      fade: 1.2,
      bus: "aether-amb",
    })
  }

  private pickLeadSound(): Sound | null {
    if (this._mood === "neon") return this.synth
    if (this._mood === "zen") return this.kalimba
    return this.glass
  }

  /** Trigger spatial 3D note + native haptic feedback from a physics impact */
  playImpact(
    kind: PieceKind,
    worldPos: [number, number, number],
    speed: number,
    noteOverride?: number,
  ): number {
    const now = Time.unscaledNow
    // Prevent harsh machine-gun overlapping within 22ms
    if (now - this._lastNoteTime < 0.022) return 0
    this._lastNoteTime = now

    const theme = MOOD_THEMES[this._mood]
    const scale = theme.scaleSemitones
    // Map Y (-4.2 .. +4.2) and X (-3.2 .. +3.2) into musical scale degrees
    const normY = Math.max(0, Math.min(0.999, (worldPos[1] + 4.2) / 8.4))
    const normX = Math.max(0, Math.min(0.999, (worldPos[0] + 3.2) / 6.4))
    const baseIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % scale.length
        : Math.min(scale.length - 1, Math.floor(normY * (scale.length - 2) + normX * 2.5))

    let semitones = scale[baseIdx] ?? 0
    if (kind === "bumper") semitones += 5
    if (kind === "splitter") semitones += 7
    if (kind === "ring") semitones += 12

    const pitch = Math.pow(2, semitones / 12)
    const velGain = Math.max(0.28, Math.min(0.95, speed / 9.5))

    if (this._ready && audio.supported && !this._muted) {
      if (kind === "well") {
        if (this.bass) {
          audio.playAt(this.bass, worldPos, {
            pitch: Math.pow(2, (semitones % 12) / 12),
            volume: velGain * 0.72,
            bus: "aether-notes",
            minDistance: 2.5,
            maxDistance: 28,
          })
        }
      } else {
        const clip = this.pickLeadSound()
        if (clip) {
          audio.playAt(clip, worldPos, {
            pitch,
            volume: velGain,
            bus: "aether-notes",
            minDistance: 3.0,
            maxDistance: 32,
          })
        }
        // Subtle sub-harmonic reinforcement on energetic bumper/ring hits
        if ((kind === "bumper" || kind === "ring") && this.bass) {
          audio.playAt(this.bass, worldPos, {
            pitch: Math.max(0.5, pitch * 0.5),
            volume: velGain * 0.42,
            bus: "aether-notes",
            minDistance: 3.0,
            maxDistance: 28,
          })
        }
      }
    }

    // Native semantic haptics tailored to interaction weight
    if (kind === "bumper") device.vibrate("rigid")
    else if (kind === "ring") device.vibrate("medium")
    else if (kind === "splitter") device.vibrate("selection")
    else if (kind === "well") device.vibrate("soft")
    else device.vibrate("tick")

    return baseIdx / Math.max(1, scale.length - 1)
  }

  playSpawn(worldPos: [number, number, number]): void {
    const clip = this.pickLeadSound()
    if (this._ready && audio.supported && !this._muted && clip) {
      audio.playAt(clip, worldPos, {
        pitch: 0.5,
        volume: 0.16,
        bus: "aether-notes",
        minDistance: 3,
        maxDistance: 25,
      })
    }
  }

  playVictory(): void {
    device.vibrate("success")
    if (this._ready && audio.supported && !this._muted && this.chord) {
      audio.play(this.chord, {
        volume: 0.85,
        bus: "aether-notes",
      })
    }
  }

  playUiTick(): void {
    device.vibrate("selection")
  }
}

export const soundEngine = new AetherSoundEngine()
