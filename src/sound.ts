import { MOOD_THEMES, type MoodId, type PieceKind } from "./types"

// Static asset references for cross-platform Android/Web AudioPlayer fallback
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
const ASSET_SOLAR = asset("../assets/audio/solar.wav")
const ASSET_BASS = asset("../assets/audio/bass.wav")
const ASSET_CHORD = asset("../assets/audio/chord.wav")
const ASSET_DRONE = asset("../assets/audio/drone.wav")

class AetherSoundEngine {
  // Native game audio mixer (iOS & Desktop)
  private glass: Sound | null = null
  private synth: Sound | null = null
  private kalimba: Sound | null = null
  private solar: Sound | null = null
  private bass: Sound | null = null
  private chord: Sound | null = null
  private drone: Sound | null = null
  private droneVoice: Voice | null = null

  // Cross-platform AudioPlayer fallback (Android & LeStore Web player)
  private fallbackNotes: AudioPlayer[] = []
  private fallbackBass: AudioPlayer | null = null
  private fallbackChord: AudioPlayer | null = null
  private fallbackDrone: AudioPlayer | null = null

  private _muted = false
  private _hrtf = false
  private _ready = false
  private _fallbackReady = false
  private _mood: MoodId = "aether"
  private _chordIndex = 0
  private _beatCounter = 0
  private _lastNoteTime = 0
  private _lastChordTime = 0
  private _lastBassTime = 0
  private _lastVibrateTime = 0
  private readonly _isAndroid = device.platform === "android"

  async init(): Promise<void> {
    if (this._ready || this._fallbackReady) return

    if (audio.supported) {
      try {
        const [glass, synth, kalimba, solar, bass, chord, drone] = await Promise.all([
          Sound.load(ASSET_GLASS),
          Sound.load(ASSET_SYNTH),
          Sound.load(ASSET_KALIMBA),
          Sound.load(ASSET_SOLAR),
          Sound.load(ASSET_BASS),
          Sound.load(ASSET_CHORD, { stereo: true }),
          Sound.load(ASSET_DRONE, { stereo: true }),
        ])
        this.glass = glass
        this.synth = synth
        this.kalimba = kalimba
        this.solar = solar
        this.bass = bass
        this.chord = chord
        this.drone = drone
        this._ready = true

        audio.hrtf = this._hrtf
        audio.hrtfVoices = 12
        this.applyMoodFX(this._mood)
        this.startDrone()
        return
      } catch (err) {
        console.warn("Game audio init failed, using fallback:", err)
      }
    }

    try {
      this.fallbackNotes = FALLBACK_NOTE_ASSETS.map((src) => new AudioPlayer(src))
      this.fallbackBass = new AudioPlayer(ASSET_BASS)
      this.fallbackChord = new AudioPlayer(ASSET_CHORD)
      this.fallbackDrone = new AudioPlayer(ASSET_DRONE)
      this.fallbackDrone.loop = true
      this.fallbackDrone.volume = 0.2
      this._fallbackReady = true
      try {
        this.startDrone()
      } catch {
        // Browsers may defer audio until first touch (handled in engine touchstart)
      }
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

  getCurrentChordName(): string {
    const theme = MOOD_THEMES[this._mood]
    return theme.chords[this._chordIndex % theme.chords.length]?.name ?? "Cmaj9"
  }

  getCurrentChordIndex(): number {
    return this._chordIndex
  }

  /** Called on each emitter beat; advances the 4-chord harmonic progression every 8 beats. */
  advanceBeat(): boolean {
    this._beatCounter++
    if (this._beatCounter % 8 !== 0) return false
    const theme = MOOD_THEMES[this._mood]
    this._chordIndex = (this._chordIndex + 1) % theme.chords.length
    const step = theme.chords[this._chordIndex]
    // Soft warm harmonic bass breath on chord transition
    if (!this._muted && this._ready && audio.supported && this.bass && step) {
      audio.play(this.bass, {
        pitch: Math.pow(2, step.root / 12),
        volume: 0.26,
        fade: 0.08,
        bus: "aether-notes",
      })
    } else if (!this._muted && this._fallbackReady && this.fallbackBass) {
      this.fallbackBass.time = 0
      this.fallbackBass.volume = 0.2
      this.fallbackBass.play()
    }
    return true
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
    this._chordIndex = 0
    this._beatCounter = 0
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
    ambBus.volume = 0.22

    if (mood === "aether") {
      synthBus.reverb = { roomSize: 0.88, damping: 0.28, width: 1.0, mix: 0.42, preDelay: 0.022 }
      synthBus.echo = { delay: 0.28, decay: 0.36, mix: 0.2 }
    } else if (mood === "neon") {
      synthBus.reverb = { roomSize: 0.68, damping: 0.24, width: 0.95, mix: 0.3 }
      synthBus.echo = { delay: 0.2, decay: 0.46, mix: 0.28 }
    } else if (mood === "solar") {
      synthBus.reverb = { roomSize: 0.9, damping: 0.34, width: 1.0, mix: 0.44, preDelay: 0.026 }
      synthBus.echo = { delay: 0.32, decay: 0.38, mix: 0.22 }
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
        volume: 0.22,
        loop: true,
        fade: 1.2,
        bus: "aether-amb",
      })
    } else if (!audio.supported && this._fallbackReady && this.fallbackDrone && !this.fallbackDrone.playing) {
      this.fallbackDrone.volume = 0.18
      this.fallbackDrone.play()
    }
  }

  private pickLeadSound(): Sound | null {
    if (this._mood === "neon") return this.synth
    if (this._mood === "zen") return this.kalimba
    if (this._mood === "solar") return this.solar ?? this.glass
    return this.glass
  }

  playImpact(
    kind: PieceKind,
    localPos: [number, number, number],
    speed: number,
    noteOverride?: number,
    inAR = false,
    arWorldPos?: [number, number, number],
  ): number {
    const now = Time.unscaledNow
    const minInterval = audio.supported ? 0.022 : 0.09
    if (now - this._lastNoteTime < minInterval) return 0
    const isHarmonicCluster = now - this._lastNoteTime < 0.17
    this._lastNoteTime = now

    const theme = MOOD_THEMES[this._mood]
    const chord = theme.chords[this._chordIndex % theme.chords.length]
    const palette = chord ? chord.tones : theme.scaleSemitones
    const normY = Math.max(0, Math.min(0.999, (localPos[1] + 4.2) / 8.4))
    const normX = Math.max(0, Math.min(0.999, (localPos[0] + 3.2) / 6.4))
    const baseIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % palette.length
        : Math.min(palette.length - 1, Math.floor(normY * (palette.length - 2) + normX * 2.2))

    let semitones = palette[baseIdx] ?? 0
    if (kind === "bumper") semitones += 7
    if (kind === "splitter") semitones += 12
    if (kind === "ring") semitones += 12
    if (kind === "portal") semitones += 5

    const pitch = Math.pow(2, semitones / 12)
    const velGain = Math.max(0.36, Math.min(0.96, speed / 8.5))
    const stereoPan = Math.max(-0.85, Math.min(0.85, localPos[0] / 3.1))

    if (!this._muted) {
      if (this._ready && audio.supported) {
        if (inAR && arWorldPos) {
          this.playSpatialVoice(kind, arWorldPos, pitch, chord?.root ?? 0, velGain)
        } else {
          this.playStudioVoice(kind, stereoPan, pitch, chord?.root ?? 0, velGain, isHarmonicCluster, now)
        }
      } else if (this._fallbackReady) {
        this.playFallbackVoice(kind, baseIdx + this._chordIndex, velGain)
      }
    }

    if (!this._isAndroid || now - this._lastVibrateTime >= 0.07) {
      this._lastVibrateTime = now
      if (kind === "bumper") device.vibrate("rigid")
      else if (kind === "ring" || kind === "portal") device.vibrate("medium")
      else if (kind === "splitter") device.vibrate("selection")
      else if (kind === "well") device.vibrate("soft")
      else device.vibrate("tick")
    }

    return baseIdx / Math.max(1, palette.length - 1)
  }

  private playStudioVoice(
    kind: PieceKind,
    pan: number,
    pitch: number,
    chordRoot: number,
    velGain: number,
    isCluster: boolean,
    now: number,
  ): void {
    if (kind === "well") {
      if (this.bass) {
        audio.play(this.bass, {
          pitch: Math.pow(2, chordRoot / 12),
          volume: velGain * 0.7,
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
      // Subtle stereo fifth shimmer when rapid impacts weave a live chord
      if (isCluster && now - this._lastChordTime > 0.34 && kind !== "wall") {
        this._lastChordTime = now
        audio.play(clip, {
          pitch: Math.min(3.2, pitch * 1.498),
          volume: velGain * 0.24,
          pan: -pan * 0.6,
          bus: "aether-notes",
        })
      }
    }
    if ((kind === "bumper" || kind === "ring" || kind === "portal") && this.bass) {
      audio.play(this.bass, {
        pitch: Math.pow(2, chordRoot / 12),
        volume: velGain * 0.42,
        pan: pan * 0.45,
        bus: "aether-notes",
      })
    }
  }

  private playSpatialVoice(
    kind: PieceKind,
    worldPos: [number, number, number],
    pitch: number,
    chordRoot: number,
    velGain: number,
  ): void {
    if (kind === "well") {
      if (this.bass) {
        audio.playAt(this.bass, worldPos, {
          pitch: Math.pow(2, chordRoot / 12),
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
    if ((kind === "bumper" || kind === "ring" || kind === "portal") && this.bass) {
      audio.playAt(this.bass, worldPos, {
        pitch: Math.pow(2, chordRoot / 12),
        volume: velGain * 0.44,
        bus: "aether-notes",
        minDistance: 0.5,
        maxDistance: 6.5,
      })
    }
  }

  private playFallbackVoice(kind: PieceKind, degree: number, velGain: number): void {
    const now = Time.unscaledNow
    if (kind === "well" && this.fallbackBass) {
      if (now - this._lastBassTime >= 0.24) {
        this._lastBassTime = now
        this.fallbackBass.time = 0
        this.fallbackBass.volume = velGain * 0.65
        this.fallbackBass.play()
      }
      return
    }
    const len = this.fallbackNotes.length
    if (len > 0) {
      let idx = Math.abs(degree) % len
      if (kind === "portal") idx = Math.min(len - 1, idx + 1)
      if (kind === "bumper") idx = Math.min(len - 1, idx + 2)
      if (kind === "ring") idx = Math.min(len - 1, idx + 3)
      const player = this.fallbackNotes[idx]
      player.time = 0
      player.volume = velGain * 0.85
      player.play()
    }
    if ((kind === "bumper" || kind === "ring" || kind === "portal") && this.fallbackBass && now - this._lastBassTime >= 0.3) {
      this._lastBassTime = now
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
        volume: 0.13,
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
        volume: 0.9,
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
