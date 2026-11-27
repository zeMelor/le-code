export type MoodId = "aether" | "neon" | "zen"

export type PieceKind = "prism" | "bumper" | "well" | "splitter" | "ring" | "wall"

export type GameMode = "harmony" | "sandbox"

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
}

export interface EmitterSpec {
  x: number
  y: number
  /** Launch angle in degrees (-90 = straight down, 0 = right) */
  angle: number
  speed: number
  bpm: number
}

export interface LevelDef {
  id: string
  index: number
  title: string
  subtitle: string
  hint: string
  mood: MoodId
  emitter: EmitterSpec
  pieces: PieceSpec[]
}

export interface PresetDef {
  id: string
  title: string
  author: string
  mood: MoodId
  emitter: EmitterSpec
  pieces: PieceSpec[]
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
  /** Semitone offsets relative to root sample */
  scaleSemitones: number[]
}

export const MOOD_THEMES: Record<MoodId, MoodTheme> = {
  aether: {
    id: "aether",
    label: "Эфир",
    subtitle: "Стекло · Лидийская",
    skyHex: "#050814",
    floorHex: "#090e1f",
    primaryHex: "#38bdf8",
    secondaryHex: "#a855f7",
    accentHex: "#fbbf24",
    ringHex: "#fde047",
    sphereEmissive: [1.8, 3.2, 4.8],
    // C Lydian shimmer across 2 octaves
    scaleSemitones: [-12, -8, -5, -1, 0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 19],
  },
  neon: {
    id: "neon",
    label: "Неон",
    subtitle: "Синт · Дорийская",
    skyHex: "#090414",
    floorHex: "#120724",
    primaryHex: "#f43f5e",
    secondaryHex: "#22d3ee",
    accentHex: "#a3e635",
    ringHex: "#38bdf8",
    sphereEmissive: [4.6, 1.4, 3.4],
    // D Dorian / Minor 9th synthwave intervals
    scaleSemitones: [-10, -7, -3, 0, 2, 3, 5, 7, 10, 12, 14, 15, 17, 19, 22],
  },
  zen: {
    id: "zen",
    label: "Дзен",
    subtitle: "Калимба · Пентатоника",
    skyHex: "#081210",
    floorHex: "#0d1c19",
    primaryHex: "#34d399",
    secondaryHex: "#fb923c",
    accentHex: "#f472b6",
    ringHex: "#fcd34d",
    sphereEmissive: [3.8, 2.8, 1.5],
    // Warm Major Pentatonic across 2 octaves
    scaleSemitones: [-12, -9, -7, -5, -3, 0, 2, 4, 7, 9, 12, 14, 16, 19, 21],
  },
}
