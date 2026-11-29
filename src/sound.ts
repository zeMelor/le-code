import { PERF } from "./perf"
import {
  INSTRUMENT_ORDER,
  MOOD_THEMES,
  type InstrumentId,
  type MoodId,
  type PieceKind,
} from "./types"

const STORAGE_INSTRUMENT_KEY = "aether.instrument.v1"

// 5 studio-grade physical-modeled 8-note Cmaj9 Pentatonic instrument banks (G3, A3, C4, D4, E4, G4, A4, C5)
// Index 2 = C4 (261.63 Hz) also serves as the exact pitch-shifted studio Sound reference on iOS & Desktop!
const INSTRUMENT_BANKS: Record<InstrumentId, string[]> = {
  piano: [
    asset("../assets/audio/piano/n0.wav"),
    asset("../assets/audio/piano/n1.wav"),
    asset("../assets/audio/piano/n2.wav"),
    asset("../assets/audio/piano/n3.wav"),
    asset("../assets/audio/piano/n4.wav"),
    asset("../assets/audio/piano/n5.wav"),
    asset("../assets/audio/piano/n6.wav"),
    asset("../assets/audio/piano/n7.wav"),
  ],
  guitar: [
    asset("../assets/audio/guitar/n0.wav"),
    asset("../assets/audio/guitar/n1.wav"),
    asset("../assets/audio/guitar/n2.wav"),
    asset("../assets/audio/guitar/n3.wav"),
    asset("../assets/audio/guitar/n4.wav"),
    asset("../assets/audio/guitar/n5.wav"),
    asset("../assets/audio/guitar/n6.wav"),
    asset("../assets/audio/guitar/n7.wav"),
  ],
  harp: [
    asset("../assets/audio/harp/n0.wav"),
    asset("../assets/audio/harp/n1.wav"),
    asset("../assets/audio/harp/n2.wav"),
    asset("../assets/audio/harp/n3.wav"),
    asset("../assets/audio/harp/n4.wav"),
    asset("../assets/audio/harp/n5.wav"),
    asset("../assets/audio/harp/n6.wav"),
    asset("../assets/audio/harp/n7.wav"),
  ],
  synth: [
    asset("../assets/audio/synth/n0.wav"),
    asset("../assets/audio/synth/n1.wav"),
    asset("../assets/audio/synth/n2.wav"),
    asset("../assets/audio/synth/n3.wav"),
    asset("../assets/audio/synth/n4.wav"),
    asset("../assets/audio/synth/n5.wav"),
    asset("../assets/audio/synth/n6.wav"),
    asset("../assets/audio/synth/n7.wav"),
  ],
  bell: [
    asset("../assets/audio/bell/n0.wav"),
    asset("../assets/audio/bell/n1.wav"),
    asset("../assets/audio/bell/n2.wav"),
    asset("../assets/audio/bell/n3.wav"),
    asset("../assets/audio/bell/n4.wav"),
    asset("../assets/audio/bell/n5.wav"),
    asset("../assets/audio/bell/n6.wav"),
    asset("../assets/audio/bell/n7.wav"),
  ],
}

const ASSET_BASS = asset("../assets/audio/bass.wav")
const ASSET_CHORD = asset("../assets/audio/chord.wav")
const ASSET_DRONE = asset("../assets/audio/drone.wav")

// Ascending melodic motif contour over the 8-note Cmaj9 bank (keeps cascades musical, never chaotic)
const MELODY_MOTIF = [2, 4, 5, 4, 6, 5, 4, 7]

const PIECE_PRIORITY: Record<PieceKind, number> = {
  ring: 5,
  portal: 4,
  bumper: 3,
  splitter: 2,
  prism: 1,
  well: 1,
  wall: 0,
}

interface PendingNote {
  active: boolean
  priority: number
  kind: PieceKind
  noteIdx: number
  pitch: number
  chordRoot: number
  velGain: number
  pan: number
  inAR: boolean
  arX: number
  arY: number
  arZ: number
}

class AetherSoundEngine {
  // Native game audio mixer (iOS & Desktop)
  private nativeInstruments: Partial<Record<InstrumentId, Sound>> = {}
  private bass: Sound | null = null
  private chord: Sound | null = null
  private drone: Sound | null = null
  private droneVoice: Voice | null = null

  // Single-active-bank AudioPlayer pool (Android & Web) — stays <= 11 total MediaPlayers!
  private fallbackNotes: AudioPlayer[] = []
  private fallbackNoteBusyUntil: number[] = []
  private fallbackNoteLastVol: number[] = []
  private fallbackLoadedInst: InstrumentId | null = null
  private fallbackBass: AudioPlayer | null = null
  private fallbackBassBusyUntil = 0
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
  private _instrument: InstrumentId = "piano"
  private _chordIndex = 0
  private _beatCounter = 0
  private _lastFiredTime = 0
  private _lastChordTime = 0
  private _lastVibrateTime = 0
  private _motifStep = 0

  // 16th-note musical quantizer (zero allocations, locks physics bounces strictly into tempo!)
  private _gridAccum = 0
  private _currentStepSec = 60 / 92 / 4
  private _previewNotesRemaining = 0
  private _previewTimer = 0
  private _pending: PendingNote = {
    active: false,
    priority: -1,
    kind: "prism",
    noteIdx: 2,
    pitch: 1,
    chordRoot: 0,
    velGain: 0.6,
    pan: 0,
    inAR: false,
    arX: 0,
    arY: 0,
    arZ: 0,
  }

  constructor() {
    try {
      const saved = localStorage.getItem(STORAGE_INSTRUMENT_KEY) as InstrumentId | null
      if (saved && INSTRUMENT_ORDER.includes(saved)) {
        this._instrument = saved
      }
    } catch {
      // ignore storage errors
    }
  }

  get instrument(): InstrumentId {
    return this._instrument
  }

  get muted(): boolean {
    return this._muted
  }

  get hrtfEnabled(): boolean {
    return this._hrtf
  }

  async init(): Promise<void> {
    if (this._ready || this._fallbackReady) return

    if (audio.supported) {
      try {
        const [piano, guitar, harp, synth, bell, bass, chord, drone] = await Promise.all([
          Sound.load(INSTRUMENT_BANKS.piano[2]),
          Sound.load(INSTRUMENT_BANKS.guitar[2]),
          Sound.load(INSTRUMENT_BANKS.harp[2]),
          Sound.load(INSTRUMENT_BANKS.synth[2]),
          Sound.load(INSTRUMENT_BANKS.bell[2]),
          Sound.load(ASSET_BASS),
          Sound.load(ASSET_CHORD, { stereo: true }),
          Sound.load(ASSET_DRONE, { stereo: true }),
        ])
        this.nativeInstruments = { piano, guitar, harp, synth, bell }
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
      this.loadFallbackBank(this._instrument)
      this.fallbackBass = new AudioPlayer(ASSET_BASS)
      this.fallbackBass.addEventListener("completed", () => {
        this.fallbackBassBusyUntil = 0
      })
      this.fallbackChord = new AudioPlayer(ASSET_CHORD)
      this.fallbackDrone = new AudioPlayer(ASSET_DRONE)
      this.fallbackDrone.loop = true
      this.fallbackDrone.volume = 0.11
      this._fallbackReady = true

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

  private loadFallbackBank(inst: InstrumentId): void {
    if (this.fallbackLoadedInst === inst && this.fallbackNotes.length === 8) return
    for (const oldPlayer of this.fallbackNotes) {
      try {
        oldPlayer.stop()
      } catch {
        // ignore
      }
    }
    const assets = INSTRUMENT_BANKS[inst]
    this.fallbackNotes = assets.map((src, idx) => {
      const player = new AudioPlayer(src)
      player.addEventListener("completed", () => {
        this.fallbackNoteBusyUntil[idx] = 0
      })
      return player
    })
    this.fallbackNoteBusyUntil = this.fallbackNotes.map(() => 0)
    this.fallbackNoteLastVol = this.fallbackNotes.map(() => -1)
    this.fallbackLoadedInst = inst
  }

  setInstrument(inst: InstrumentId, playPreview = true): void {
    this._instrument = inst
    try {
      localStorage.setItem(STORAGE_INSTRUMENT_KEY, inst)
    } catch {
      // ignore
    }
    if (!audio.supported && this._fallbackReady) {
      this.loadFallbackBank(inst)
    }
    if (playPreview && !this._muted) {
      this.unlockAudio()
      this._previewNotesRemaining = 2
      this._previewTimer = 0.04
    }
  }

  cycleInstrument(): InstrumentId {
    const idx = INSTRUMENT_ORDER.indexOf(this._instrument)
    const next = INSTRUMENT_ORDER[(idx + 1) % INSTRUMENT_ORDER.length]
    this.setInstrument(next, true)
    return next
  }

  /** Call from first touchstart or UI button tap to reliably unlock Web Audio & start drone. */
  unlockAudio(): void {
    if (!this._webAudioUnlocked) {
      this._webAudioUnlocked = true
    }
    if (!this._droneStarted) {
      this.startDrone()
    }
  }

  getCurrentChordName(): string {
    const theme = MOOD_THEMES[this._mood]
    return theme.chords[this._chordIndex % theme.chords.length]?.name ?? "Cmaj9"
  }

  getCurrentChordIndex(): number {
    return this._chordIndex
  }

  /**
   * Called every frame from AetherEngine.step(dt).
   * Drives the 16th-note musical quantizer so all cascades lock strictly into tempo ("в такт")
   * and Android MediaPlayer never receives burst-seek stalls.
   */
  tick(dt: number, bpm: number): void {
    const safeBpm = Math.max(60, Math.min(180, bpm || 92))
    const stepSec = 60 / safeBpm / 4
    this._currentStepSec = stepSec
    this._gridAccum += dt

    if (this._previewNotesRemaining > 0) {
      this._previewTimer -= dt
      if (this._previewTimer <= 0) {
        const noteIdx = this._previewNotesRemaining === 2 ? 2 : 5 // C4 -> G4 fifth preview
        this._previewNotesRemaining--
        this._previewTimer = 0.145
        this.firePreviewNote(noteIdx)
      }
    }

    if (this._gridAccum >= stepSec) {
      this._gridAccum %= stepSec
      if (this._pending.active) {
        const p = this._pending
        p.active = false
        p.priority = -1
        this.emitNoteNow(p, Time.unscaledNow)
      }
    }
  }

  private firePreviewNote(noteIdx: number): void {
    if (this._muted) return
    const now = Time.unscaledNow
    const semitones = noteIdx === 2 ? 0 : 7
    if (this._ready && audio.supported) {
      const clip = this.nativeInstruments[this._instrument] ?? this.nativeInstruments.piano
      if (clip) {
        audio.play(clip, {
          pitch: Math.pow(2, semitones / 12),
          volume: 0.62,
          bus: "aether-notes",
        })
      }
    } else if (this._fallbackReady && this._webAudioUnlocked) {
      const player = this.fallbackNotes[noteIdx]
      if (player) {
        player.volume = 0.72
        this.fallbackNoteLastVol[noteIdx] = 0.72
        this.fallbackNoteBusyUntil[noteIdx] = now + 0.55
        player.time = 0
        player.play()
      }
    }
  }

  /** Called on each emitter beat; aligns musical clock & advances chord progression every 8 beats. */
  advanceBeat(): boolean {
    const now = Time.unscaledNow
    // Flush any queued note right on the downbeat before snapping phase!
    if (this._pending.active && !this._muted) {
      const p = this._pending
      p.active = false
      p.priority = -1
      this.emitNoteNow(p, now)
    }
    this._gridAccum = 0
    this._beatCounter++
    if (this._beatCounter % 8 !== 0) return false
    const theme = MOOD_THEMES[this._mood]
    this._chordIndex = (this._chordIndex + 1) % theme.chords.length
    const step = theme.chords[this._chordIndex]
    if (!this._muted && this._ready && audio.supported && this.bass && step) {
      audio.play(this.bass, {
        pitch: Math.pow(2, step.root / 12),
        volume: 0.24,
        fade: 0.08,
        bus: "aether-notes",
      })
    } else if (
      !this._muted &&
      this._fallbackReady &&
      this._webAudioUnlocked &&
      this.fallbackBass &&
      this.fallbackBassBusyUntil <= now &&
      now - this._lastFiredTime >= 0.08
    ) {
      this.playFallbackBass(0.22, now)
    }
    return true
  }

  private playFallbackBass(vol: number, now: number): void {
    if (!this.fallbackBass || this.fallbackBassBusyUntil > now) return
    if (Math.abs(vol - this.fallbackBassLastVol) > 0.04) {
      this.fallbackBass.volume = vol
      this.fallbackBassLastVol = vol
    }
    this.fallbackBassBusyUntil = now + 0.82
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
    ambBus.volume = 0.18

    if (mood === "aether") {
      synthBus.reverb = { roomSize: 0.88, damping: 0.42, width: 1.0, mix: 0.42, preDelay: 0.022 }
      synthBus.echo = { delay: 0.34, decay: 0.28, mix: 0.16 }
    } else if (mood === "neon") {
      synthBus.reverb = { roomSize: 0.72, damping: 0.38, width: 0.95, mix: 0.34 }
      synthBus.echo = { delay: 0.26, decay: 0.34, mix: 0.2 }
    } else if (mood === "solar") {
      synthBus.reverb = { roomSize: 0.9, damping: 0.44, width: 1.0, mix: 0.44, preDelay: 0.024 }
      synthBus.echo = { delay: 0.36, decay: 0.3, mix: 0.18 }
    } else {
      synthBus.reverb = { roomSize: 0.66, damping: 0.56, width: 0.88, mix: 0.32, preDelay: 0.014 }
      synthBus.echo = { delay: 0.38, decay: 0.22, mix: 0.12 }
    }
    ambBus.reverb = "hall"
  }

  startDrone(): void {
    if (this._muted) return
    if (audio.supported && this.drone && !this.droneVoice?.playing) {
      this.droneVoice = audio.play(this.drone, {
        volume: 0.13,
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
      this.fallbackDrone.volume = 0.11
      this.fallbackDrone.play()
      this._droneStarted = true
    }
  }

  private pickLeadSound(): Sound | null {
    return this.nativeInstruments[this._instrument] ?? this.nativeInstruments.piano ?? null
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
    const theme = MOOD_THEMES[this._mood]
    const chord = theme.chords[this._chordIndex % theme.chords.length]
    const palette = chord ? chord.tones : theme.scaleSemitones

    const normY = Math.max(0, Math.min(0.999, (localPos[1] + 4.8) / 9.6))
    const normX = Math.max(0, Math.min(0.999, (localPos[0] + 3.6) / 7.2))
    const baseIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % palette.length
        : Math.min(palette.length - 1, Math.floor(normY * (palette.length - 2) + normX * 2.0))

    // Map cleanly to our 8-note pure Cmaj9 pentatonic bank (0=G3 .. 7=C5) with musical motif flow
    const motifTarget = MELODY_MOTIF[this._motifStep % MELODY_MOTIF.length]
    let noteIdx =
      noteOverride !== undefined
        ? Math.abs(noteOverride) % 8
        : Math.round(normY * 4.5 + motifTarget * 0.42)
    if (kind === "ring") noteIdx = 7 // Radiant C5 octave shimmer
    else if (kind === "portal") noteIdx = 5 // Bright G4 fifth
    else if (kind === "splitter") noteIdx = 6 // Warm A4 sparkle
    else if (kind === "bumper") noteIdx = 0 // Deep G3 anchor
    else if (kind === "wall") noteIdx = 0
    noteIdx = Math.max(0, Math.min(7, noteIdx))

    let semitones = palette[baseIdx] ?? 0
    if (kind === "bumper") semitones = Math.min(12, semitones)
    if (kind === "splitter" || kind === "ring") semitones += 7
    if (kind === "portal") semitones += 5
    while (semitones > 16) semitones -= 12
    while (semitones < -12) semitones += 12

    const pitch = Math.pow(2, semitones / 12)
    const velGain =
      kind === "wall"
        ? 0.24
        : Math.max(0.38, Math.min(0.86, 0.34 + (speed / 10.5) * 0.52))
    const stereoPan = Math.max(-0.75, Math.min(0.75, localPos[0] / 3.5))

    if (!this._muted) {
      const priority = PIECE_PRIORITY[kind] ?? 1
      const stepSec = this._currentStepSec
      const sinceLast = now - this._lastFiredTime
      const nearBeat = this._gridAccum <= stepSec * 0.22 || this._gridAccum >= stepSec * 0.78
      const soloFresh = sinceLast >= stepSec * 1.35

      // Fire immediately if solo/quiet or already aligned on the beat; otherwise quantize to next 16th-note!
      if ((soloFresh || nearBeat) && sinceLast >= Math.max(0.085, stepSec * 0.72)) {
        if (soloFresh) this._gridAccum = 0
        const scratch = this._pending
        scratch.kind = kind
        scratch.noteIdx = noteIdx
        scratch.pitch = pitch
        scratch.chordRoot = chord?.root ?? 0
        scratch.velGain = velGain
        scratch.pan = stereoPan
        scratch.inAR = inAR
        scratch.arX = arWorldPos ? arWorldPos[0] : 0
        scratch.arY = arWorldPos ? arWorldPos[1] : 0
        scratch.arZ = arWorldPos ? arWorldPos[2] : 0
        scratch.active = false
        scratch.priority = -1
        this.emitNoteNow(scratch, now)
      } else if (!this._pending.active || priority >= this._pending.priority) {
        const p = this._pending
        p.active = true
        p.priority = priority
        p.kind = kind
        p.noteIdx = noteIdx
        p.pitch = pitch
        p.chordRoot = chord?.root ?? 0
        p.velGain = velGain
        p.pan = stereoPan
        p.inAR = inAR
        p.arX = arWorldPos ? arWorldPos[0] : 0
        p.arY = arWorldPos ? arWorldPos[1] : 0
        p.arZ = arWorldPos ? arWorldPos[2] : 0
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

    return noteIdx / 7
  }

  private emitNoteNow(p: PendingNote, now: number): void {
    this._lastFiredTime = now
    this._motifStep++
    const isCluster = now - this._lastChordTime > 0.45 && p.kind !== "wall"

    if (this._ready && audio.supported) {
      if (p.inAR) {
        this.playSpatialVoice(p.kind, [p.arX, p.arY, p.arZ], p.pitch, p.chordRoot, p.velGain)
      } else {
        this.playStudioVoice(p.kind, p.pan, p.pitch, p.chordRoot, p.velGain, isCluster, now)
      }
    } else if (this._fallbackReady && this._webAudioUnlocked) {
      this.playFallbackVoice(p.kind, p.noteIdx, p.velGain, now)
    }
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
          volume: velGain * 0.65,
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
      if (isCluster && kind === "ring") {
        this._lastChordTime = now
        audio.play(clip, {
          pitch: Math.min(3.2, pitch * 1.498),
          volume: velGain * 0.28,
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
          volume: velGain * 0.68,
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
        volume: velGain * 0.42,
        bus: "aether-notes",
        minDistance: 0.5,
        maxDistance: 6.5,
      })
    }
  }

  private playFallbackVoice(kind: PieceKind, desiredIdx: number, velGain: number, now: number): void {
    // Deep acoustic bass on bumpers & gravity lenses (gives real bass/kick foundation on Android!)
    if ((kind === "well" || kind === "bumper") && this.fallbackBass && this.fallbackBassBusyUntil <= now) {
      this.playFallbackBass(velGain * (kind === "bumper" ? 0.68 : 0.55), now)
      return
    }

    const len = this.fallbackNotes.length
    if (len === 0) return

    // Pick the desired note if idle; otherwise pick the nearest idle consonant note (ZERO mid-play seek stalls!)
    let chosen = -1
    if (this.fallbackNoteBusyUntil[desiredIdx] <= now) {
      chosen = desiredIdx
    } else {
      for (let offset = 1; offset < len; offset++) {
        const up = desiredIdx + offset
        if (up < len && this.fallbackNoteBusyUntil[up] <= now) {
          chosen = up
          break
        }
        const down = desiredIdx - offset
        if (down >= 0 && this.fallbackNoteBusyUntil[down] <= now) {
          chosen = down
          break
        }
      }
    }
    if (chosen < 0) return

    const player = this.fallbackNotes[chosen]
    const targetVol = velGain * 0.82
    if (Math.abs(targetVol - this.fallbackNoteLastVol[chosen]) > 0.04) {
      player.volume = targetVol
      this.fallbackNoteLastVol[chosen] = targetVol
    }
    // Note clips are 0.78s long -> reserve for 0.62s so completed voices reuse effortlessly without seek glitches
    this.fallbackNoteBusyUntil[chosen] = now + 0.62
    player.time = 0
    player.play()
  }

  playSpawn(localPos: [number, number, number]): void {
    if (this._muted) return
    const clip = this.pickLeadSound()
    if (this._ready && audio.supported && clip) {
      audio.play(clip, {
        pitch: 0.5,
        volume: 0.12,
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
        volume: 0.88,
        priority: 8,
        bus: "aether-notes",
      })
    } else if (this._fallbackReady && this._webAudioUnlocked && this.fallbackChord) {
      this.fallbackChord.time = 0
      this.fallbackChord.volume = 0.82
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
