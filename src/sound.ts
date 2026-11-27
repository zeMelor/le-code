import { MOOD_THEMES, type MoodId, type PieceKind } from "./types"

// Static asset references for cross-platform Android/Web AudioPlayer fallback
// (LeCodes bundler collects static asset() string literals at compile time)
const FALLBACK_NOTE_ASSETS = [
  asset("../assets/audio/notes/n0.wav"),
  asset("../assets/audio/notes/n1.wav"),
  asset("../assets/audio/notes/n2.wav"),
  asset("../assets/audio/notes/n3.wav"),
  asset("../assets/audio/notes/n4.wav"),
  asset("../assets/audio/notes/n5.wav"),
  asset("../assets/audio/notes/n6.wav"),
  asset("../assets/audio/notes/n7.wav"),
  asset("../assets/audio/notes/n8.wav"),
  asset("../assets/audio/notes/n9.wav"),
  asset("../assets/audio/notes/n10.wav"),
  asset("../assets/audio/notes/n11.wav"),
]

const ASSET_GLASS = asset("../assets/audio/glass.wav")
const ASSET_SYNTH = asset("../assets/audio/synth.wav")
const ASSET_KALIMBA = asset("../assets/audio/kalimba.wav")
const ASSET_BASS = asset("../assets/audio/bass.wav")
const ASSET_CHORD = asset("../assets/audio/chord.wav")
const ASSET_DRONE = asset("../assets/audio/drone.wav")

class AetherSoundEngine {
  // High-precision game audio mixer (iOS & Desktop)
  private glass: Sound | null = null
  private synth: Sound | null = null
  private kalimba: Sound | null = null
  private bass: Sound | null = null
  private chord: Sound | null = null
  private drone: Sound | null = null
  private droneVoice: Voice | null = null

  // Cross-platform AudioPlayer fallback (Android & LeStore Web player where audio.supported === false)
  private fallbackNotes: AudioPlayer[] = []
  private fallbackBass: AudioPlayer | null = null
  private fallbackChord: AudioPlayer | null = null
  private fallbackDrone: AudioPlayer | null = null

  private _muted = false
  private _hrtf = false
  private _ready = false
  private _fallbackReady = false
  private _mood: MoodId = "aether"
  private _lastNoteTime = 0
  private _lastChordTime = 0

  async init(): Promise<void> {
    if (this._ready || this._fallbackReady) return

    if (audio.supported) {
      try {
        const [glass, synth, kalimba, bass, chord, drone] = await Promise.all([
          Sound.load(ASSET_GLASS),
          Sound.load(ASSET_SYNTH),
          Sound.load(ASSET_KALIMBA),
          Sound.load(ASSET_BASS),
          Sound.load(ASSET_CHORD, { stereo: true }),
          Sound.load(ASSET_DRONE, { stereo: true }),
        ])
        this.glass = glass
        this.synth = synth
        this.kalimba = kalimba
        this.bass = bass
        this.chord = chord
        this.drone = drone
        this._ready = true

        // Keep HRTF off by default so phone speakers stay crisp (opt-in headphones toggle)
        audio.hrtf = this._hrtf
        audio.hrtfVoices = 12
        this.applyMoodFX(this._mood)
        this.startDrone()
        return
      } catch (err) {
        console.warn("Game audio init failed, using fallback:", err)
      }
    }

    // Android & Web player path: pre-pitched melodic bank via AudioPlayer
    try {
      this.fallbackNotes = FALLBACK_NOTE_ASSETS.map((src) => new AudioPlayer(src))
      this.fallbackBass = new AudioPlayer(ASSET_BASS)
      this.fallbackChord = new AudioPlayer(ASSET_CHORD)
      this.fallbackDrone = new AudioPlayer(ASSET_DRONE)
      this.fallbackDrone.loop = true
      this.fallbackDrone.volume = 0.22
      this._fallbackReady = true
    } catch (err) {
      console.warn("Fallback audio init skipped:", err)
    }
  }

  get muted(): boolean {
    return this._muted
  }

  get hrtfEnabled(): boolean {
    return this._hrtf
  }

  get supportsSpatialMixer(): boolean {
    return audio.supported
  }

  setMuted(muted: boolean): void {
    this._muted = muted
    if (audio.supported) {
      audio.master.muted = muted
    }
    if (this.fallbackDrone) {
      if (muted) this.fallbackDrone.pause()
      else if (this._fallbackReady) this.fallbackDrone.play()
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted)
    return this._muted
  }

  toggleHrtf(): boolean {
    this._hrtf = !this._hrtf
    if (audio.supported) {
      audio.hrtf = this._hrtf
    }
    return this._hrtf
  }

  setMood(mood: MoodId): void {
    this._mood = mood
    if (audio.supported && this._ready) {
      this.applyMoodFX(mood)
    }
  }

  pauseAll(): void {
    if (audio.supported) {
      audio.master.muted = true
    }
    if (this.fallbackDrone?.playing) {
      this.fallbackDrone.pause()
    }
  }

  resumeAll(): void {
    if (audio.supported) {
      audio.master.muted = this._muted
    }
    if (!this._muted && this.fallbackDrone && this._fallbackReady) {
      this.fallbackDrone.play()
    }
  }

  private applyMoodFX(mood: MoodId): void {
    const synthBus = audio.bus("aether-notes")
    const ambBus = audio.bus("aether-amb")
    synthBus.volume = 0.94
    ambBus.volume = 0.24

    if (mood === "aether") {
      synthBus.reverb = { roomSize: 0.86, damping: 0.3, width: 1.0, mix: 0.4, preDelay: 0.022 }
      synthBus.echo = { delay: 0.28, decay: 0.36, mix: 0.2 }
    } else if (mood === "neon") {
      synthBus.reverb = { roomSize: 0.68, damping: 0.24, width: 0.95, mix: 0.28 }
      synthBus.echo = { delay: 0.2, decay: 0.44, mix: 0.28 }
    } else {
      synthBus.reverb = { roomSize: 0.56, damping: 0.5, width: 0.85, mix: 0.26, preDelay: 0.012 }
      synthBus.echo = { delay: 0.34, decay: 0.26, mix: 0.16 }
    }
    ambBus.reverb = "hall"
  }

  startDrone(): void {
    if (this._muted) return
    if (audio.supported && this.drone && !this.droneVoice?.playing) {
      this.droneVoice = audio.play(this.drone, {
        volume: 0.24,
        loop: true,
        fade: 1.2,
        bus: "aether-amb",
      })
    } else if (!audio.supported && this._fallbackReady && this.fallbackDrone && !this.fallbackDrone.playing) {
      this.fallbackDrone.volume = 0.2
      this.fallbackDrone.play()
    }
  }

  private pickLeadSound(): Sound | null {
    if (this._mood === "neon") return this.synth
    if (this._mood === "zen") return this.kalimba
    return this.glass
  }

  /**
   * Trigger a musical note + semantic haptic feedback from an impact.
   * Uses stereo-panned full-presence mix in 3D Studio, true world-space `audio.playAt` in AR,
   * and pre-pitched `AudioPlayer` bank on Android/Web hosts where `audio.supported` is false.
   */
  playImpact(
    kind: PieceKind,
    localPos: [number, number, number],
    speed: number,
    noteOverride?: number,
    inAR = false,
    arWorldPos?: [number, number, number],
  ): number {
    const now = Time.unscaledNow
    // Prevent harsh overlapping spikes within 22ms
    if (now - this._lastNoteTime < 0.022) return 0
    const isHarmonicCluster = now - this._lastNoteTime < 0.16
    this._lastNoteTime = now

    const theme = MOOD_THEMES[this._mood]
    const scale = theme.scaleSemitones
    const normY = Math.max(0, Math.min(0.999, (localPos[1] + 4.2) / 8.4))
    const normX = Math.max(0, Math.min(0.999, (localPos[0] + 3.2) / 6.4))
    const baseIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % scale.length
        : Math.min(scale.length - 1, Math.floor(normY * (scale.length - 2) + normX * 2.5))

    let semitones = scale[baseIdx] ?? 0
    if (kind === "bumper") semitones += 5
    if (kind === "splitter") semitones += 7
    if (kind === "ring") semitones += 12

    const pitch = Math.pow(2, semitones / 12)
    const velGain = Math.max(0.35, Math.min(0.96, speed / 8.6))
    const stereoPan = Math.max(-0.85, Math.min(0.85, localPos[0] / 3.1))

    if (!this._muted) {
      if (this._ready && audio.supported) {
        if (inAR && arWorldPos) {
          this.playSpatialVoice(kind, arWorldPos, pitch, semitones, velGain)
        } else {
          this.playStudioVoice(kind, stereoPan, pitch, semitones, velGain, isHarmonicCluster, now)
        }
      } else if (this._fallbackReady) {
        this.playFallbackVoice(kind, baseIdx, velGain)
      }
    }

    // Native semantic haptics tailored to physical weight
    if (kind === "bumper") device.vibrate("rigid")
    else if (kind === "ring") device.vibrate("medium")
    else if (kind === "splitter") device.vibrate("selection")
    else if (kind === "well") device.vibrate("soft")
    else device.vibrate("tick")

    return baseIdx / Math.max(1, scale.length - 1)
  }

  private playStudioVoice(
    kind: PieceKind,
    pan: number,
    pitch: number,
    semitones: number,
    velGain: number,
    isCluster: boolean,
    now: number,
  ): void {
    if (kind === "well") {
      if (this.bass) {
        audio.play(this.bass, {
          pitch: Math.pow(2, (semitones % 12) / 12),
          volume: velGain * 0.68,
          pan,
          bus: "aether-notes",
        })
      }
      return
    }
    const clip = this.pickLeadSound()
    if (clip) {
      audio.play(clip, {
        pitch,
        volume: velGain * 0.88,
        pan,
        bus: "aether-notes",
      })
      // Subtle fifth shimmer when two impacts form a musical chord
      if (isCluster && now - this._lastChordTime > 0.35 && kind !== "wall") {
        this._lastChordTime = now
        audio.play(clip, {
          pitch: Math.min(3.0, pitch * 1.498),
          volume: velGain * 0.24,
          pan: -pan * 0.6,
          bus: "aether-notes",
        })
      }
    }
    if ((kind === "bumper" || kind === "ring") && this.bass) {
      audio.play(this.bass, {
        pitch: Math.max(0.5, pitch * 0.5),
        volume: velGain * 0.4,
        pan: pan * 0.5,
        bus: "aether-notes",
      })
    }
  }

  private playSpatialVoice(
    kind: PieceKind,
    worldPos: [number, number, number],
    pitch: number,
    semitones: number,
    velGain: number,
  ): void {
    if (kind === "well") {
      if (this.bass) {
        audio.playAt(this.bass, worldPos, {
          pitch: Math.pow(2, (semitones % 12) / 12),
          volume: velGain * 0.72,
          bus: "aether-notes",
          minDistance: 0.45,
          maxDistance: 6.5,
        })
      }
      return
    }
    const clip = this.pickLeadSound()
    if (clip) {
      audio.playAt(clip, worldPos, {
        pitch,
        volume: velGain,
        bus: "aether-notes",
        minDistance: 0.5,
        maxDistance: 7.0,
      })
    }
    if ((kind === "bumper" || kind === "ring") && this.bass) {
      audio.playAt(this.bass, worldPos, {
        pitch: Math.max(0.5, pitch * 0.5),
        volume: velGain * 0.42,
        bus: "aether-notes",
        minDistance: 0.5,
        maxDistance: 6.5,
      })
    }
  }

  private playFallbackVoice(kind: PieceKind, baseIdx: number, velGain: number): void {
    if (kind === "well" && this.fallbackBass) {
      this.fallbackBass.time = 0
      this.fallbackBass.volume = velGain * 0.65
      this.fallbackBass.play()
      return
    }
    const len = this.fallbackNotes.length
    if (len > 0) {
      let idx = Math.floor((baseIdx / 15) * len)
      if (kind === "bumper") idx = Math.min(len - 1, idx + 2)
      if (kind === "ring") idx = Math.min(len - 1, idx + 3)
      const player = this.fallbackNotes[Math.max(0, Math.min(len - 1, idx))]
      player.time = 0
      player.volume = velGain * 0.85
      player.play()
    }
    if ((kind === "bumper" || kind === "ring") && this.fallbackBass) {
      this.fallbackBass.time = 0
      this.fallbackBass.volume = velGain * 0.35
      this.fallbackBass.play()
    }
  }

  playSpawn(localPos: [number, number, number]): void {
    if (this._muted) return
    const clip = this.pickLeadSound()
    if (this._ready && audio.supported && clip) {
      audio.play(clip, {
        pitch: 0.5,
        volume: 0.14,
        pan: Math.max(-0.7, Math.min(0.7, localPos[0] / 3.2)),
        bus: "aether-notes",
      })
    }
  }

  playVictory(): void {
    device.vibrate("success")
    if (this._muted) return
    if (this._ready && audio.supported && this.chord) {
      audio.play(this.chord, {
        volume: 0.88,
        bus: "aether-notes",
      })
    } else if (this._fallbackReady && this.fallbackChord) {
      this.fallbackChord.time = 0
      this.fallbackChord.volume = 0.85
      this.fallbackChord.play()
    }
  }

  playUiTick(): void {
    device.vibrate("selection")
  }
}

export const soundEngine = new AetherSoundEngine()
