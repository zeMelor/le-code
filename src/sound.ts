import { PERF } from "./perf"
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
  private fallbackNoteBusyUntil: number[] = []
  private fallbackNoteLastVol: number[] = []
  private fallbackBass: AudioPlayer | null = null
  private fallbackBassLastVol = -1
  private fallbackChord: AudioPlayer | null = null
  private fallbackDrone: AudioPlayer | null = null
  private _webAudioUnlocked = !PERF.isWeb
  private _droneStarted = false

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
  private _melodyCursor = 4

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
        audio.hrtfVoices = PERF.hrtfVoices
        this.applyMoodFX(this._mood)
        this.startDrone()
        return
      } catch (err) {
        console.warn("Game audio init failed, using fallback:", err)
      }
    }

    try {
      this.fallbackNotes = FALLBACK_NOTE_ASSETS.map((src, idx) => {
        const player = new AudioPlayer(src)
        player.addEventListener("completed", () => {
          this.fallbackNoteBusyUntil[idx] = 0
        })
        return player
      })
      this.fallbackNoteBusyUntil = this.fallbackNotes.map(() => 0)
      this.fallbackNoteLastVol = this.fallbackNotes.map(() => -1)
      this.fallbackBass = new AudioPlayer(ASSET_BASS)
      this.fallbackChord = new AudioPlayer(ASSET_CHORD)
      this.fallbackDrone = new AudioPlayer(ASSET_DRONE)
      this.fallbackDrone.loop = true
      this.fallbackDrone.volume = 0.18
      this._fallbackReady = true

      // On Web browsers, defer drone.play() until first user gesture so autoplay lock doesn't stick `playing = true`
      if (!PERF.isWeb) {
        try {
          this.startDrone()
        } catch {
          // Will retry on first touch
        }
      }
    } catch (err) {
      console.warn("Fallback audio init skipped:", err)
    }
  }

  /** Call from first touchstart or UI button tap to reliably unlock browser Web Audio & start drone. */
  unlockAudio(): void {
    if (!this._webAudioUnlocked) {
      this._webAudioUnlocked = true
    }
    if (!this._droneStarted) {
      this.startDrone()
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
    const now = Time.unscaledNow
    // Soft warm harmonic bass breath on chord transition
    if (!this._muted && this._ready && audio.supported && this.bass && step) {
      audio.play(this.bass, {
        pitch: Math.pow(2, step.root / 12),
        volume: 0.26,
        fade: 0.08,
        bus: "aether-notes",
      })
    } else if (
      !this._muted &&
      this._fallbackReady &&
      this._webAudioUnlocked &&
      this.fallbackBass &&
      now - this._lastBassTime >= 0.45 &&
      now - this._lastNoteTime >= 0.06
    ) {
      this._lastBassTime = now
      this.playFallbackBass(0.2)
    }
    return true
  }

  private playFallbackBass(vol: number): void {
    if (!this.fallbackBass) return
    if (Math.abs(vol - this.fallbackBassLastVol) > 0.04) {
      this.fallbackBass.volume = vol
      this.fallbackBassLastVol = vol
    }
    this.fallbackBass.time = 0
    this.fallbackBass.play()
  }

  setMuted(muted: boolean): void {
    this._muted = muted
    if (audio.supported) {
      audio.master.muted = muted
    }
    if (this.fallbackDrone) {
      if (muted) {
        this.fallbackDrone.pause()
      } else if (this._fallbackReady && this._webAudioUnlocked) {
        this.fallbackDrone.play()
        this._droneStarted = true
      }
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
    if (!this._muted && this.fallbackDrone && this._fallbackReady && this._webAudioUnlocked) {
      this.fallbackDrone.play()
      this._droneStarted = true
    }
  }

  private applyMoodFX(mood: MoodId): void {
    const synthBus = audio.bus("aether-notes")
    const ambBus = audio.bus("aether-amb")
    synthBus.volume = 0.94
    ambBus.volume = 0.22

    if (mood === "aether") {
      synthBus.reverb = { roomSize: 0.9, damping: 0.42, width: 1.0, mix: 0.46, preDelay: 0.024 }
      synthBus.echo = { delay: 0.34, decay: 0.32, mix: 0.18 }
    } else if (mood === "neon") {
      synthBus.reverb = { roomSize: 0.74, damping: 0.38, width: 0.95, mix: 0.36 }
      synthBus.echo = { delay: 0.26, decay: 0.38, mix: 0.22 }
    } else if (mood === "solar") {
      synthBus.reverb = { roomSize: 0.92, damping: 0.44, width: 1.0, mix: 0.48, preDelay: 0.028 }
      synthBus.echo = { delay: 0.36, decay: 0.34, mix: 0.2 }
    } else {
      synthBus.reverb = { roomSize: 0.68, damping: 0.56, width: 0.88, mix: 0.34, preDelay: 0.016 }
      synthBus.echo = { delay: 0.38, decay: 0.24, mix: 0.14 }
    }
    ambBus.reverb = "hall"
  }

  startDrone(): void {
    if (this._muted) return
    if (audio.supported && this.drone && !this.droneVoice?.playing) {
      this.droneVoice = audio.play(this.drone, {
        volume: 0.16,
        loop: true,
        fade: 1.4,
        priority: 10,
        bus: "aether-amb",
      })
      this._droneStarted = true
    } else if (
      !audio.supported &&
      this._fallbackReady &&
      this._webAudioUnlocked &&
      this.fallbackDrone &&
      (!this._droneStarted || !this.fallbackDrone.playing)
    ) {
      this.fallbackDrone.volume = 0.13
      this.fallbackDrone.play()
      this._droneStarted = true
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
    const minInterval = audio.supported ? 0.055 : Math.max(0.095, PERF.fallbackNoteInterval)
    if (now - this._lastNoteTime < minInterval) return 0
    const isHarmonicCluster = now - this._lastNoteTime < 0.22
    this._lastNoteTime = now

    const theme = MOOD_THEMES[this._mood]
    const chord = theme.chords[this._chordIndex % theme.chords.length]
    const palette = chord ? chord.tones : theme.scaleSemitones
    const normY = Math.max(0, Math.min(0.999, (localPos[1] + 4.2) / 8.4))
    const normX = Math.max(0, Math.min(0.999, (localPos[0] + 3.2) / 6.4))
    const baseIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % palette.length
        : Math.min(palette.length - 1, Math.floor(normY * (palette.length - 2) + normX * 2.0))

    // Keep all notes inside the lush, warm velvety sweet spot (C3..E5, never shrill high whistles!)
    let semitones = palette[baseIdx] ?? 0
    if (kind === "bumper") semitones = Math.min(12, semitones)
    if (kind === "splitter") semitones += 7
    if (kind === "ring") semitones += 7
    if (kind === "portal") semitones += 5
    while (semitones > 16) semitones -= 12
    while (semitones < -12) semitones += 12

    const pitch = Math.pow(2, semitones / 12)
    const velGain = Math.max(0.28, Math.min(0.76, 0.24 + (speed / 10.5) * 0.52))
    const stereoPan = Math.max(-0.75, Math.min(0.75, localPos[0] / 3.3))

    if (!this._muted) {
      if (this._ready && audio.supported) {
        if (inAR && arWorldPos) {
          this.playSpatialVoice(kind, arWorldPos, pitch, chord?.root ?? 0, velGain)
        } else {
          this.playStudioVoice(kind, stereoPan, pitch, chord?.root ?? 0, velGain, isHarmonicCluster, now)
        }
      } else if (this._fallbackReady && this._webAudioUnlocked) {
        this.playFallbackVoice(kind, baseIdx + this._chordIndex, velGain, now)
      }
    }

    if (PERF.enableHaptics && now - this._lastVibrateTime >= PERF.hapticInterval) {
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

  private playFallbackVoice(kind: PieceKind, degree: number, velGain: number, now: number): void {
    // Never fire two MediaPlayer seeks in the same frame — avoids Android AudioFlinger binder stalls
    if (kind === "well" && this.fallbackBass) {
      if (now - this._lastBassTime >= 0.28) {
        this._lastBassTime = now
        this.playFallbackBass(velGain * 0.65)
      }
      return
    }

    const len = this.fallbackNotes.length
    if (len === 0) return

    // Count concurrently playing note players to stay well within Android MediaPlayer pool limits
    let activeCount = 0
    for (let i = 0; i < len; i++) {
      if (this.fallbackNoteBusyUntil[i] > now) activeCount++
    }
    if (activeCount >= PERF.fallbackMaxVoices) return

    // Step smoothly along warm melodic intervals so rapid bounces sing a real phrase instead of random jumps
    const targetIdx = Math.abs(degree) % len
    const delta = targetIdx - this._melodyCursor
    const step = delta === 0 ? (kind === "ring" ? 2 : 1) : Math.max(-2, Math.min(2, delta))
    let idx = Math.max(1, Math.min(len - 2, this._melodyCursor + step))
    if (kind === "portal") idx = Math.min(len - 1, idx + 1)
    if (kind === "ring") idx = Math.min(len - 1, idx + 2)
    if (kind === "bumper") idx = Math.max(0, idx - 2)
    this._melodyCursor = idx

    // Prefer a nearby idle harmonic player over interrupting an actively decoding MediaPlayer
    if (this.fallbackNoteBusyUntil[idx] > now) {
      const altA = (idx + 2) % len
      const altB = (idx - 2 + len) % len
      if (this.fallbackNoteBusyUntil[altA] <= now) idx = altA
      else if (this.fallbackNoteBusyUntil[altB] <= now) idx = altB
      else return
    }

    const player = this.fallbackNotes[idx]
    const targetVol = velGain * 0.72
    if (Math.abs(targetVol - this.fallbackNoteLastVol[idx]) > 0.04) {
      player.volume = targetVol
      this.fallbackNoteLastVol[idx] = targetVol
    }
    this.fallbackNoteBusyUntil[idx] = now + 0.72
    player.time = 0
    player.play()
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
    if (PERF.enableHaptics) device.vibrate("success")
    if (this._muted) return
    if (this._ready && audio.supported && this.chord) {
      audio.play(this.chord, {
        volume: 0.9,
        priority: 8,
        bus: "aether-notes",
      })
    } else if (this._fallbackReady && this._webAudioUnlocked && this.fallbackChord) {
      this.fallbackChord.time = 0
      this.fallbackChord.volume = 0.85
      this.fallbackChord.play()
    }
  }

  playUiTick(): void {
    this.unlockAudio()
    if (!PERF.enableHaptics) return
    const now = Time.unscaledNow
    if (now - this._lastVibrateTime >= PERF.hapticInterval) {
      this._lastVibrateTime = now
      device.vibrate("selection")
    }
  }
}

export const soundEngine = new AetherSoundEngine()
