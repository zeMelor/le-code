export type MoodId = "aether" | "neon" | "zen" | "solar"

export type InstrumentId = "piano" | "guitar" | "harp" | "synth" | "bell"

export const INSTRUMENT_ORDER: InstrumentId[] = ["piano", "guitar", "harp", "synth", "bell"]

export const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  piano: "Пианино",
  guitar: "Гитара",
  harp: "Арфа",
  synth: "Синт",
  bell: "Колокол",
}

export type PieceKind = "prism" | "bumper" | "well" | "splitter" | "ring" | "wall" | "portal"

export type GameMode = "harmony" | "generator" | "sandbox"

export type PuzzleRule = "flow" | "oneshot" | "keepalive" | "sequence"

export type PreviewMode = "full" | "short" | "aim"

export type AttemptPhase = "plan" | "running" | "failed" | "solved"

export interface PieceSpec {
  id: string
  kind: PieceKind
  x: number
  y: number
  /** Z-axis angle in degrees */
  angle: number
  /** Length/size multiplier (default 1) */
  size?: number
  /** Semitone offset or scale degree override */
  noteIndex?: number
  /** Locked pieces are part of a puzzle obstacle/goal and cannot be dragged or deleted */
  locked?: boolean
  /** For 'ring': how many sphere passes needed to awaken */
  targetHits?: number
  /** For 'ring' in sequence mode: 1-based activation order */
  order?: number
  /** For 'portal': linked partner portal id */
  pairId?: string
  /** For 'portal': visual polarity ("in" = cyan gate, "out" = golden gate; works both ways!) */
  portalRole?: "in" | "out"
}

export interface EmitterSpec {
  x: number
  y: number
  /** Launch angle in degrees (-90 = straight down, 0 = right) */
  angle: number
  speed: number
  bpm: number
}

export interface GuideTarget {
  pieceId: string
  x: number
  y: number
  angle: number
  size: number
}

export interface SolutionPlacement {
  id: string
  x: number
  y: number
  angle: number
}

export interface LevelDef {
  id: string
  index: number
  title: string
  hint: string
  mood: MoodId
  rule: PuzzleRule
  /** Arena half-size multiplier: 1.0 = classic, 1.35 = large hall, 1.6 = grand cathedral */
  arenaScale?: number
  /** Trajectory preview depth: full (2+ bounces), short (1st bounce), aim (short launch vector only) */
  previewMode?: PreviewMode
  /** Max spheres launched per attempt in oneshot / sequence / keepalive */
  shotBudget?: number
  /** Seconds spheres must remain in-bounds for keepalive */
  surviveSeconds?: number
  /** Optional charge decay in flow mode so steady streams are required */
  ringDecaySeconds?: number
  emitter: EmitterSpec
  pieces: PieceSpec[]
  guideTarget?: GuideTarget
  solution?: SolutionPlacement[]
}

export interface PresetDef {
  id: string
  title: string
  author: string
  mood: MoodId
  arenaScale?: number
  emitter: EmitterSpec
  pieces: PieceSpec[]
}

export interface ChordStep {
  name: string
  /** Bass root semitone offset (relative to C) */
  root: number
  /** Harmonic note palette across 2 octaves (semitone offsets relative to C) */
  tones: number[]
}

export interface MoodTheme {
  id: MoodId
  label: string
  subtitle: string
  skyHex: string
  floorHex: string
  primaryHex: string
  secondaryHex: string
  accentHex: string
  ringHex: string
  sphereEmissive: [number, number, number]
  prismEmissive: [number, number, number]
  bumperEmissive: [number, number, number]
  /** Semitone offsets relative to root sample (fallback / full scale) */
  scaleSemitones: number[]
  /** 4-chord evolving progression cycled every 8 beats for cinema-grade harmony */
  chords: ChordStep[]
}

export const MOOD_THEMES: Record<MoodId, MoodTheme> = {
  aether: {
    id: "aether",
    label: "Эфир",
    subtitle: "Стекло · Лидийская",
    skyHex: "#040714",
    floorHex: "#081024",
    primaryHex: "#38bdf8",
    secondaryHex: "#a855f7",
    accentHex: "#fbbf24",
    ringHex: "#fde047",
    sphereEmissive: [1.7, 3.1, 4.8],
    prismEmissive: [0.45, 1.55, 2.75],
    bumperEmissive: [2.2, 0.55, 2.5],
    scaleSemitones: [-12, -8, -5, -1, 0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 19],
    chords: [
      { name: "Cmaj9", root: 0, tones: [-12, -5, 0, 2, 4, 7, 11, 12, 14, 16, 19] },
      { name: "Am9", root: -3, tones: [-15, -8, -3, 0, 2, 4, 7, 9, 12, 14, 16] },
      { name: "Fmaj7#11", root: -7, tones: [-12, -7, -3, 0, 4, 6, 7, 9, 12, 16, 18] },
      { name: "G6/9", root: -5, tones: [-10, -5, -1, 2, 4, 7, 9, 11, 14, 16, 19] },
    ],
  },
  neon: {
    id: "neon",
    label: "Неон",
    subtitle: "Синт · Дорийская",
    skyHex: "#080314",
    floorHex: "#120726",
    primaryHex: "#f43f5e",
    secondaryHex: "#22d3ee",
    accentHex: "#a3e635",
    ringHex: "#38bdf8",
    sphereEmissive: [4.6, 1.3, 3.3],
    prismEmissive: [0.35, 2.15, 2.85],
    bumperEmissive: [3.0, 0.35, 1.5],
    scaleSemitones: [-10, -7, -3, 0, 2, 3, 5, 7, 10, 12, 14, 15, 17, 19, 22],
    chords: [
      { name: "Dm9", root: 2, tones: [-10, -3, 0, 2, 4, 5, 9, 12, 14, 16, 17] },
      { name: "Bbmaj7", root: -2, tones: [-10, -7, -2, 2, 5, 9, 10, 14, 17, 21] },
      { name: "Gm9", root: -5, tones: [-10, -5, -2, 2, 5, 7, 9, 10, 14, 17, 19] },
      { name: "A7sus", root: -3, tones: [-10, -5, -3, 2, 4, 7, 9, 12, 14, 16, 19] },
    ],
  },
  zen: {
    id: "zen",
    label: "Дзен",
    subtitle: "Калимба · Пентатоника",
    skyHex: "#06110e",
    floorHex: "#0c1e1a",
    primaryHex: "#34d399",
    secondaryHex: "#fb923c",
    accentHex: "#f472b6",
    ringHex: "#fcd34d",
    sphereEmissive: [3.6, 2.8, 1.4],
    prismEmissive: [0.32, 2.15, 1.4],
    bumperEmissive: [2.7, 1.25, 0.35],
    scaleSemitones: [-12, -9, -7, -5, -3, 0, 2, 4, 7, 9, 12, 14, 16, 19, 21],
    chords: [
      { name: "Fmaj9", root: -7, tones: [-12, -7, -3, 0, 4, 7, 9, 12, 16, 19, 21] },
      { name: "G6", root: -5, tones: [-10, -5, 0, 2, 4, 7, 9, 12, 14, 16, 19] },
      { name: "Em7", root: -8, tones: [-12, -8, -5, -1, 2, 4, 7, 11, 14, 16, 19] },
      { name: "Am9", root: -3, tones: [-12, -8, -3, 0, 2, 4, 7, 9, 12, 14, 16] },
    ],
  },
  solar: {
    id: "solar",
    label: "Солярис",
    subtitle: "Арфа · Ре-мажор 9",
    skyHex: "#120905",
    floorHex: "#20110a",
    primaryHex: "#f59e0b",
    secondaryHex: "#ec4899",
    accentHex: "#38bdf8",
    ringHex: "#fef08a",
    sphereEmissive: [4.6, 3.0, 1.0],
    prismEmissive: [2.6, 1.65, 0.35],
    bumperEmissive: [2.9, 0.55, 1.65],
    scaleSemitones: [-10, -6, -3, 1, 2, 4, 6, 9, 11, 13, 14, 16, 18, 21],
    chords: [
      { name: "Dmaj9", root: 2, tones: [-10, -3, 1, 2, 4, 6, 9, 13, 14, 16, 18] },
      { name: "Bm9", root: -1, tones: [-10, -6, -1, 1, 2, 6, 9, 11, 13, 14, 18] },
      { name: "Gmaj7", root: -5, tones: [-10, -5, -1, 2, 6, 7, 11, 14, 18, 19] },
      { name: "A6/9", root: -3, tones: [-10, -6, -3, 1, 4, 6, 9, 11, 13, 16, 18] },
    ],
  },
}
