import { generatePuzzle, type GeneratorDifficulty } from "./generator"
import {
  getCachedBumperDrum,
  getCachedCosmicShard,
  getCachedCrystalPrism,
  getCachedOctahedron,
  getCachedShockwaveTorus,
  getCachedSphere,
  getCachedTorus,
} from "./geometry"
import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { PERF } from "./perf"
import {
  BASE_GRAVITY_Y,
  MAX_SPHERE_SPEED,
  PRISM_BOUNCE,
  SPHERE_RADIUS,
  getArenaBounds,
  type ArenaBounds,
} from "./physics"
import { soundEngine } from "./sound"
import {
  MOOD_THEMES,
  type AttemptPhase,
  type EmitterSpec,
  type GameMode,
  type GuideTarget,
  type LevelDef,
  type MoodId,
  type PieceKind,
  type PieceSpec,
  type PreviewMode,
  type PuzzleRule,
  type SolutionPlacement,
} from "./types"
import { ResonatorCanvas } from "./visualizer"

const STORAGE_LEVEL_KEY = "aether.unlockedLevel.v1"
const STORAGE_SOLVED_KEY = "aether.solvedSet.v1"
const AR_SCALE = 0.08
const MAX_LIGHT_BRIDGES = 4

class AetherSimSystem extends System<"aetherSim"> {
  engine?: AetherEngine
  update(dt: number): void {
    this.engine?.step(dt)
  }
}

interface SphereSlot {
  id: number
  state: "free" | "active" | "draining"
  drainTimer: number
  justSpawned: boolean
  root: Node
  mesh: Mesh
  trail: Trail
  wake: Particles | null
  x: number
  y: number
  vx: number
  vy: number
  age: number
  splitGen: number
  bounces: number
  lastHitX: number
  lastHitY: number
  hitUntil: Map<string, number>
}

interface ShockwaveActor {
  mesh: Mesh
  age: number
  duration: number
  active: boolean
}

interface ConstellationBeam {
  mesh: Mesh
  age: number
  duration: number
  length: number
  active: boolean
}

interface LightBridgeSlot {
  id: string
  active: boolean
  x: number
  y: number
  angle: number
  halfLen: number
  age: number
  duration: number
  pulse: number
  root: Node
  mainMesh: Mesh
  tipL: Mesh
  tipR: Mesh
}

interface FloatingShard {
  mesh: Mesh
  basePos: [number, number, number]
  phase: number
  speed: number
}

interface PieceVisual {
  spec: PieceSpec
  root: Node
  mainMesh: Mesh
  baseScale: [number, number, number]
  glowMat: Material
  selectionRing: Node
  rotateHandle?: Mesh
  pulse: number
  ringSegments?: Mesh[]
  ringDimMat?: Material
  ringLitMat?: Material
  ringCoreMat?: Material
  ringSatellite?: Node
  orderPips?: Mesh[]
  hits: number
  lastHitAt: number
  orbitalA?: Node
  orbitalB?: Node
}

interface MoodMaterials {
  prism: Material
  wall: Material
  bumperDrum: Material
  bumperRim: Material
  bumperInnerRing: Material
  wellCore: Material
  wellRingA: Material
  wellRingB: Material
  splitter: Material
  ringCore: Material
  ringDim: Material
  ringLit: Material
  glow: Material
  cap: Material
  capLocked: Material
  edge: Material
  portalInOuter: Material
  portalInInner: Material
  portalInVoid: Material
  portalOutOuter: Material
  portalOutInner: Material
  portalOutVoid: Material
  selection: Material
  handle: Material
  floor: Material
  altarRing: Material
  pillar: Material
  neonTrim: Material
  cornerGold: Material
  eqA: Material
  eqB: Material
  astroA: Material
  astroB: Material
  astroC: Material
  shard: Material
  holoBase: Material
  emitterRing: Material
  emitterCore: Material
  emitterBeat: Material
  previewDefault: Material
  previewLock: Material
  ghost: Material
  beamPrimary: Material
  portalTether: Material
  bridgeBody: Material
  bridgeTip: Material
  shockwaves: Record<string, Material>
  comboSpheres: Material[]
}

export interface VictoryInfo {
  mode: GameMode
  levelIndex: number
  title: string
  rule: PuzzleRule
  attempts: number
  isFinal: boolean
}

export interface EngineCallbacks {
  onStateChange?: () => void
  onResonanceChange?: (pct: number, overdrive: boolean) => void
  onRingProgressChange?: (text: string) => void
  onSelectedAngleChange?: (kind: PieceKind, angle: number) => void
  onLevelComplete?: (info: VictoryInfo) => void
}

export class AetherEngine {
  mode: GameMode = "harmony"
  mood: MoodId = "aether"
  levelIndex = 0
  unlockedLevel = 0
  solvedLevels = new Set<number>()
  paused = false
  concertMode = false
  conductorMode = false
  gyroEnabled = false
  inAR = false

  // Puzzle rules, dynamic arena scale, camera zoom, and generator state
  activeRule: PuzzleRule = "flow"
  previewMode: PreviewMode = "full"
  attemptPhase: AttemptPhase = "running"
  arenaScale = 1.0
  arenaBounds: ArenaBounds = getArenaBounds(1.0)
  shotBudget = 1
  shotsFired = 0
  surviveTarget = 8
  surviveElapsed = 0
  ringDecaySeconds = 0
  sequenceIndex = 0
  attemptCount = 0
  activeHint = ""
  hintVisible = false
  cameraZoomed = false
  relayRunning = false

  genRule: PuzzleRule = "oneshot"
  genDifficulty: GeneratorDifficulty = 2
  genSeed = 1
  activeLevelDef: LevelDef | null = null
  private activeSolution: SolutionPlacement[] | null = null
  private shotQueueTimer = 0
  private relaunchTimer = 0
  private isDraggingPiece = false
  private isUserPanning = false
  private manualPanLockTimer = 0
  private panVelX = 0
  private panVelY = 0
  private dragEdgeScreenX = -1
  private dragEdgeScreenY = -1
  private statusNotifyAccum = 0

  emitter: EmitterSpec = { x: 0, y: 3.6, angle: -90, speed: 3.2, bpm: 92 }
  pieces: PieceSpec[] = []
  selectedPieceId: string | null = null
  levelSolved = false
  totalImpacts = 0
  activeTitle = ""
  resonanceCharge = 0
  overdriveTimer = 0

  private callbacks: EngineCallbacks = {}
  private activeScene: Scene | null = null
  private arContainer: Node | null = null
  private worldRoot: Node | null = null
  private stageScaleNode: Node | null = null
  private emitterNode: Node | null = null
  private emitterNozzle: Node | null = null
  private emitterHalo: Node | null = null
  private emitterCoreMesh: Mesh | null = null
  private emitterBeatRing: Mesh | null = null
  private beatPulse = 0
  private beatRingWasVisible = false

  // Cached stage references for zero-teardown in-place mood swaps
  private moodPaletteCache = new Map<MoodId, MoodMaterials>()
  private floorMesh: Mesh | null = null
  private altarRingMeshes: Mesh[] = []
  private neonTrimMeshes: Mesh[] = []
  private arBaseRingMesh: Mesh | null = null
  private rimLeftLight: Light | null = null
  private rimRightLight: Light | null = null
  private dustParticles: Particles | null = null

  private previewDots: Mesh[] = []
  private previewHitsRing = false
  private previewCdMap = new Map<string, number>()

  private guideNode: Node | null = null
  private guideTarget: GuideTarget | null = null
  private guidePieceSpec: PieceSpec | null = null

  private pieceVisuals = new Map<string, PieceVisual>()
  private pieceVisualList: PieceVisual[] = []
  private wellVisualList: PieceVisual[] = []
  private ringVisualList: PieceVisual[] = []

  // Zero-churn pre-allocated sphere + trail (+ wake) pool
  private spherePool: SphereSlot[] = []
  private activeSpheres: SphereSlot[] = []
  private nextSphereId = 1
  private nextPieceSeq = 100
  private spawnedTwinsScratch: Array<{ x: number; y: number; vx: number; vy: number }> = []

  // Zero-churn pre-allocated Conductor light-bridge pool
  private lightBridgePool: LightBridgeSlot[] = []
  private activeLightBridges: LightBridgeSlot[] = []
  private nextBridgeSeq = 1

  private resonator = new ResonatorCanvas()
  private burstPool: Particles[] = []
  private burstCursor = 0
  private shockwaves: ShockwaveActor[] = []
  private shockwaveCursor = 0
  private constellationBeams: ConstellationBeam[] = []
  private beamCursor = 0
  private astrolabeRings: Mesh[] = []
  private lastOverdriveBloom = -1
  private portalTethers = new Map<string, { mesh: Mesh; len: number }>()
  private lastNotifiedResonance = -1

  // Detachable flash lights (detached via setParent(null) when burned out per SDK guidance)
  private flashLights: Light[] = []
  private flashTimers: number[] = []
  private flashAttached: boolean[] = []

  private eqBarsL: Mesh[] = []
  private eqBarsR: Mesh[] = []
  private eqLevels = [0.2, 0.25, 0.2, 0.3, 0.22, 0.26, 0.18]
  private eqResting = [false, false, false, false, false, false, false]
  private floatingShards: FloatingShard[] = []

  private touchScene: Scene | null = null
  private touchHandler: ((ev: TouchStartEvent<Node | null>) => void) | null = null
  private resizeHandler: (() => void) | null = null
  private cachedAspect = 0.46

  private spawnTimer = 0
  private timeAccum = 0
  private introProgress = 0
  private victoryOrbitTimer = 0
  private camOrbitX = 0
  private camOrbitY = 0
  private targetOrbitX = 0
  private targetOrbitY = 0
  private camPanX = 0
  private camPanY = 0
  private targetPanX = 0
  private targetPanY = 0
  private curCamDist = 13.5

  constructor(callbacks?: EngineCallbacks) {
    if (callbacks) this.callbacks = callbacks
    const saved = localStorage.getItem(STORAGE_LEVEL_KEY)
    if (saved) {
      const parsed = parseInt(saved, 10)
      if (!Number.isNaN(parsed) && parsed >= 0) {
        this.unlockedLevel = Math.min(HARMONY_LEVELS.length - 1, parsed)
      }
    }
    const solvedRaw = localStorage.getItem(STORAGE_SOLVED_KEY)
    if (solvedRaw) {
      try {
        const arr = JSON.parse(solvedRaw) as number[]
        if (Array.isArray(arr)) {
          for (const n of arr) {
            if (typeof n === "number") this.solvedLevels.add(n)
          }
        }
      } catch {
        // ignore corrupt storage
      }
    }
  }

  setCallbacks(cb: EngineCallbacks): void {
    this.callbacks = cb
  }

  private getPalette(mood: MoodId = this.mood): MoodMaterials {
    const cached = this.moodPaletteCache.get(mood)
    if (cached) return cached
    const theme = MOOD_THEMES[mood]

    const prism = Material.lit({
      color: theme.primaryHex,
      roughness: 0.1,
      metallic: 0.52,
      emissive: theme.prismEmissive,
    })
    const wall = Material.lit({
      color: "#475569",
      roughness: 0.32,
      metallic: 0.85,
      emissive: [0.24, 0.3, 0.44],
    })
    const bumperDrum = Material.lit({
      color: "#1e1035",
      roughness: 0.14,
      metallic: 0.84,
      emissive: [
        theme.bumperEmissive[0] * 0.24,
        theme.bumperEmissive[1] * 0.24,
        theme.bumperEmissive[2] * 0.24,
      ],
    })
    const bumperRim = Material.lit({
      color: theme.secondaryHex,
      roughness: 0.1,
      metallic: 0.85,
      emissive: [
        theme.bumperEmissive[0] * 1.15,
        theme.bumperEmissive[1] * 1.15,
        theme.bumperEmissive[2] * 1.15,
      ],
    })
    const bumperInnerRing = Material.lit({
      color: "#fef3c7",
      roughness: 0.12,
      metallic: 0.9,
      emissive: [1.4, 1.0, 1.8],
    })
    const wellCore = Material.lit({
      color: "#090418",
      roughness: 0.06,
      metallic: 0.94,
      emissive: [0.65, 0.22, 1.55],
    })
    const wellRingA = Material.lit({
      color: "#c4b5fd",
      roughness: 0.12,
      metallic: 0.78,
      emissive: [2.0, 1.05, 3.5],
    })
    const wellRingB = Material.lit({
      color: theme.primaryHex,
      roughness: 0.12,
      metallic: 0.78,
      emissive: theme.prismEmissive,
    })
    const splitter = Material.lit({
      color: theme.accentHex,
      roughness: 0.1,
      metallic: 0.52,
      emissive: [2.7, 2.0, 0.45],
    })
    const ringCore = Material.lit({
      color: "#fef08a",
      roughness: 0.08,
      emissive: [1.8, 1.4, 0.35],
    })
    const ringDim = Material.lit({
      color: "#475569",
      roughness: 0.2,
      metallic: 0.78,
      emissive: [0.18, 0.24, 0.38],
    })
    const ringLit = Material.lit({
      color: "#fef08a",
      roughness: 0.08,
      metallic: 0.65,
      emissive: [3.4, 2.65, 0.55],
    })
    const glow = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.5,
      emissive: [3.4, 3.1, 2.5],
    })
    const cap = Material.lit({
      color: "#fef3c7",
      roughness: 0.14,
      metallic: 0.94,
      emissive: [1.6, 1.25, 0.45],
    })
    const capLocked = Material.lit({
      color: "#475569",
      roughness: 0.14,
      metallic: 0.94,
      emissive: [0.06, 0.09, 0.15],
    })
    const edge = Material.lit({
      color: "#ffffff",
      roughness: 0.06,
      emissive: [2.0, 2.5, 3.2],
    })
    const portalInOuter = Material.lit({
      color: "#22d3ee",
      roughness: 0.1,
      metallic: 0.82,
      emissive: [0.6, 2.5, 3.6],
    })
    const portalInInner = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.7,
      emissive: [1.2, 3.1, 4.2],
    })
    const portalInVoid = Material.lit({
      color: "#050714",
      roughness: 0.05,
      metallic: 0.95,
      emissive: [0.1, 0.45, 0.75],
    })
    const portalOutOuter = Material.lit({
      color: "#f59e0b",
      roughness: 0.1,
      metallic: 0.82,
      emissive: [3.4, 2.2, 0.45],
    })
    const portalOutInner = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.7,
      emissive: [4.1, 3.0, 0.9],
    })
    const portalOutVoid = Material.lit({
      color: "#050714",
      roughness: 0.05,
      metallic: 0.95,
      emissive: [0.65, 0.35, 0.08],
    })
    const selection = Material.lit({
      color: "#38bdf8",
      roughness: 0.1,
      emissive: [1.2, 2.7, 3.9],
    })
    const handle = Material.lit({
      color: "#fde047",
      roughness: 0.08,
      metallic: 0.55,
      emissive: [3.4, 2.5, 0.4],
    })
    const floor = Material.lit({
      color: theme.floorHex,
      roughness: 0.18,
      metallic: 0.82,
    })
    const altarRing = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.7,
      emissive: [
        theme.prismEmissive[0] * 0.45,
        theme.prismEmissive[1] * 0.45,
        theme.prismEmissive[2] * 0.45,
      ],
    })
    const pillar = Material.lit({
      color: "#0f172a",
      roughness: 0.2,
      metallic: 0.92,
      emissive: [0.08, 0.12, 0.22],
    })
    const neonTrim = Material.lit({
      color: theme.primaryHex,
      roughness: 0.12,
      metallic: 0.55,
      emissive: [
        theme.prismEmissive[0] * 0.72,
        theme.prismEmissive[1] * 0.72,
        theme.prismEmissive[2] * 0.72,
      ],
    })
    const cornerGold = Material.lit({
      color: "#fef3c7",
      roughness: 0.12,
      metallic: 0.94,
      emissive: [1.35, 1.05, 0.35],
    })
    const eqA = Material.lit({
      color: theme.primaryHex,
      roughness: 0.1,
      emissive: [
        theme.prismEmissive[0] * 0.85,
        theme.prismEmissive[1] * 0.85,
        theme.prismEmissive[2] * 0.85,
      ],
    })
    const eqB = Material.lit({
      color: theme.secondaryHex,
      roughness: 0.1,
      emissive: [
        theme.bumperEmissive[0] * 0.75,
        theme.bumperEmissive[1] * 0.75,
        theme.bumperEmissive[2] * 0.75,
      ],
    })
    const astroA = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.85,
      emissive: [
        theme.prismEmissive[0] * 0.42,
        theme.prismEmissive[1] * 0.42,
        theme.prismEmissive[2] * 0.42,
      ],
    })
    const astroB = Material.lit({
      color: theme.secondaryHex,
      roughness: 0.14,
      metallic: 0.85,
      emissive: [
        theme.bumperEmissive[0] * 0.38,
        theme.bumperEmissive[1] * 0.38,
        theme.bumperEmissive[2] * 0.38,
      ],
    })
    const astroC = Material.lit({
      color: theme.accentHex,
      roughness: 0.14,
      metallic: 0.88,
      emissive: [1.05, 0.82, 0.24],
    })
    const shard = Material.lit({
      color: theme.primaryHex,
      roughness: 0.16,
      metallic: 0.78,
      emissive: [
        theme.prismEmissive[0] * 0.32,
        theme.prismEmissive[1] * 0.32,
        theme.prismEmissive[2] * 0.32,
      ],
    })
    const holoBase = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.65,
      emissive: theme.prismEmissive,
    })
    const emitterRing = Material.lit({
      color: "#fef3c7",
      roughness: 0.14,
      metallic: 0.9,
      emissive: [2.6, 2.0, 0.65],
    })
    const emitterCore = Material.lit({
      color: "#ffffff",
      roughness: 0.06,
      metallic: 0.15,
      emissive: theme.sphereEmissive,
    })
    const emitterBeat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.1,
      emissive: theme.prismEmissive,
    })
    const previewDefault = Material.lit({
      color: "#e2e8f0",
      roughness: 0.1,
      emissive: [1.1, 1.6, 2.3],
    })
    const previewLock = Material.lit({
      color: "#fef08a",
      roughness: 0.1,
      emissive: [3.2, 2.5, 0.45],
    })
    const ghost = Material.lit({
      color: "#fde047",
      roughness: 0.15,
      emissive: [1.6, 2.5, 3.1],
    })
    const beamPrimary = Material.lit({
      color: theme.primaryHex,
      roughness: 0.15,
      emissive: [
        theme.prismEmissive[0] * 0.55,
        theme.prismEmissive[1] * 0.55,
        theme.prismEmissive[2] * 0.55,
      ],
    })
    const portalTether = Material.lit({
      color: "#67e8f9",
      roughness: 0.1,
      metallic: 0.4,
      emissive: [0.65, 1.85, 2.35],
    })
    const bridgeBody = Material.lit({
      color: "#e0f2fe",
      roughness: 0.06,
      metallic: 0.4,
      emissive: [2.4, 3.3, 4.4],
    })
    const bridgeTip = Material.lit({
      color: "#fef08a",
      roughness: 0.06,
      emissive: [3.6, 2.8, 0.7],
    })
    const shockwaves: Record<string, Material> = {
      primary: Material.lit({ color: theme.primaryHex, roughness: 0.1, emissive: theme.prismEmissive }),
      secondary: Material.lit({ color: theme.secondaryHex, roughness: 0.1, emissive: theme.bumperEmissive }),
      accent: Material.lit({ color: theme.accentHex, roughness: 0.1, emissive: [3.2, 2.4, 0.6] }),
      ring: Material.lit({ color: theme.ringHex, roughness: 0.1, emissive: [3.6, 2.9, 0.65] }),
      well: Material.lit({ color: "#c084fc", roughness: 0.1, emissive: [2.0, 0.85, 3.4] }),
    }
    const comboSpheres: Material[] = [
      Material.lit({
        color: "#ffffff",
        roughness: 0.04,
        metallic: 0.15,
        emissive: theme.sphereEmissive,
      }),
      Material.lit({
        color: "#ffffff",
        roughness: 0.04,
        metallic: 0.18,
        emissive: [
          theme.prismEmissive[0] * 1.45,
          theme.prismEmissive[1] * 1.45,
          theme.prismEmissive[2] * 1.45,
        ],
      }),
      Material.lit({
        color: "#ffffff",
        roughness: 0.03,
        metallic: 0.2,
        emissive: [
          theme.bumperEmissive[0] * 1.45,
          theme.bumperEmissive[1] * 1.45,
          theme.bumperEmissive[2] * 1.45,
        ],
      }),
      Material.lit({
        color: "#fef9c3",
        roughness: 0.02,
        metallic: 0.25,
        emissive: [5.2, 4.3, 1.9],
      }),
    ]

    const pal: MoodMaterials = {
      prism,
      wall,
      bumperDrum,
      bumperRim,
      bumperInnerRing,
      wellCore,
      wellRingA,
      wellRingB,
      splitter,
      ringCore,
      ringDim,
      ringLit,
      glow,
      cap,
      capLocked,
      edge,
      portalInOuter,
      portalInInner,
      portalInVoid,
      portalOutOuter,
      portalOutInner,
      portalOutVoid,
      selection,
      handle,
      floor,
      altarRing,
      pillar,
      neonTrim,
      cornerGold,
      eqA,
      eqB,
      astroA,
      astroB,
      astroC,
      shard,
      holoBase,
      emitterRing,
      emitterCore,
      emitterBeat,
      previewDefault,
      previewLock,
      ghost,
      beamPrimary,
      portalTether,
      bridgeBody,
      bridgeTip,
      shockwaves,
      comboSpheres,
    }
    this.moodPaletteCache.set(mood, pal)
    return pal
  }

  private updateKeepAwake(): void {
    app.setKeepAwake(this.concertMode || this.gyroEnabled || this.inAR)
  }

  handleAppPause(): void {
    soundEngine.pauseAll()
    if (this.gyroEnabled && device.motion.enabled) {
      device.motion.stop()
    }
  }

  handleAppResume(): void {
    soundEngine.resumeAll()
    if (this.gyroEnabled && device.motion.available && !device.motion.enabled) {
      void device.motion.start({ frame: "world" })
    }
  }

  setConcertMode(on: boolean): void {
    this.concertMode = on
    this.updateKeepAwake()
    this.callbacks.onStateChange?.()
  }

  isPuzzleMode(): boolean {
    return this.mode === "harmony" || this.mode === "generator"
  }

  isPlannedRule(): boolean {
    return this.isPuzzleMode() && this.activeRule !== "flow"
  }

  private applyLevelDef(def: LevelDef, mode: "harmony" | "generator"): void {
    this.mode = mode
    this.activeLevelDef = def
    this.conductorMode = false
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = def.title
    this.activeHint = def.hint
    this.activeRule = def.rule
    this.previewMode = def.previewMode ?? "full"
    this.arenaScale = def.arenaScale ?? 1.0
    this.arenaBounds = getArenaBounds(this.arenaScale)
    this.shotBudget = def.shotBudget ?? 1
    this.shotsFired = 0
    this.shotQueueTimer = 0
    this.surviveTarget = def.surviveSeconds ?? 8
    this.surviveElapsed = 0
    this.ringDecaySeconds = def.ringDecaySeconds ?? 0
    this.sequenceIndex = 0
    this.attemptCount = 0
    this.relayRunning = false
    this.relaunchTimer = 0
    this.isDraggingPiece = false
    this.isUserPanning = false
    this.manualPanLockTimer = 0
    this.panVelX = 0
    this.panVelY = 0
    this.attemptPhase = this.isPlannedRule() ? "plan" : "running"
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p }))
    this.activeSolution = def.solution ? def.solution.map((s) => ({ ...s })) : null
    this.guideTarget = def.guideTarget ? { ...def.guideTarget } : null
    this.hintVisible = Boolean(def.guideTarget)
    this.focusCameraOnHall()
  }

  getPanLimits(): { maxX: number; maxY: number } {
    if (!this.cameraZoomed || this.arenaScale <= 1.24) {
      return { maxX: 0, maxY: 0 }
    }
    const extra = Math.max(0, this.arenaScale - 1.06)
    return {
      maxX: extra * 3.25,
      maxY: extra * 4.25,
    }
  }

  private focusCameraOnHall(): void {
    this.cameraZoomed = this.arenaScale >= 1.3 && !this.inAR
    const lim = this.getPanLimits()
    this.targetPanX = Math.max(-lim.maxX, Math.min(lim.maxX, this.emitter.x * 0.62))
    this.targetPanY = Math.max(-lim.maxY, Math.min(lim.maxY, this.emitter.y * 0.52))
    this.camPanX = this.targetPanX
    this.camPanY = this.targetPanY
    this.panVelX = 0
    this.panVelY = 0
  }

  /** Populate initial level state BEFORE mount() so shaders precompile with actual pieces & pools! */
  prepareInitialLevel(idx = 0): void {
    const safeIdx = Math.max(0, Math.min(HARMONY_LEVELS.length - 1, idx))
    const def = HARMONY_LEVELS[safeIdx]
    this.levelIndex = safeIdx
    this.applyLevelDef(def, "harmony")
    this.mood = def.mood
    soundEngine.setMood(def.mood)
    this.resonator.setMood(def.mood)
    this.spawnTimer = 0.14
    console.log(`AETHER:level=${def.id}`)
  }

  private refreshCachedAspect(): void {
    const w = device.width
    const h = device.height
    if (w > 0 && h > 0) {
      this.cachedAspect = w / h
      return
    }
    if (this.activeScene) {
      const [vw, vh] = this.activeScene.camera.displaySize
      if (vw > 0 && vh > 0) {
        this.cachedAspect = vw / vh
      }
    }
  }

  /** Attach the simulation to either the 3D Studio Scene or an ARScene */
  mount(scene: Scene, isAR: boolean, arContainer?: Node): void {
    this.unmount()
    this.activeScene = scene
    this.inAR = isAR
    this.arContainer = isAR ? (arContainer ?? null) : null

    const theme = MOOD_THEMES[this.mood]
    const pal = this.getPalette(this.mood)
    const s = isAR ? AR_SCALE : 1

    // Zero depth-reading effects (no depthFade/decals used) — skips entire opaque depth pre-pass (~12% frame time!)
    scene.setDepthEffects(false)

    if (!isAR) {
      scene.skybox = theme.skyHex
      scene.environmentIntensity = 17500
      scene.camera.exposureCompensation = 0.55
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: {
          intensity: PERF.studioBloomIntensity,
          levels: PERF.studioBloomLevels,
          quality: PERF.studioBloomQuality,
          threshold: true,
        },
        vignette: { midPoint: 0.48, feather: 0.58, roundness: 0.55 },
        contrast: 1.07,
        vibrance: 1.18,
        ...(PERF.enableHdr ? { hdr: { strength: 0.5, paperWhite: 1.35 } } : {}),
      })
    } else {
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: {
          intensity: PERF.arBloomIntensity,
          levels: PERF.arBloomLevels,
          quality: PERF.arBloomQuality,
          threshold: true,
        },
      })
    }

    const root = new Node()
    root.name = "aether-world-root"
    if (isAR && arContainer) {
      root.scale = AR_SCALE
      root.position = [0, 0.38, 0]
      arContainer.add(root)
    } else {
      scene.add(root)
    }
    this.worldRoot = root

    const shadowsQuality = isAR ? PERF.arShadowsQuality : PERF.studioShadowsQuality
    const sun = Light.sun({
      direction: [-0.32, -0.84, -0.52],
      intensity: isAR ? 34000 : 38000,
      color: "#e0f2fe",
      shadowsQuality,
      shadowDistance: isAR ? PERF.shadowDistanceAr : PERF.shadowDistanceStudio,
    })
    const rimRange = isAR ? 2.2 : PERF.rimRange
    const rimPower = isAR ? 130 : 2500

    const rimLeft = Light.point({
      intensity: rimPower,
      range: rimRange,
      color: theme.primaryHex,
      baked: false,
    })
    rimLeft.position = [-4.2, 2.2, 3.2]

    const rimRight = Light.point({
      intensity: rimPower * 0.9,
      range: rimRange,
      color: theme.secondaryHex,
      baked: false,
    })
    rimRight.position = [4.2, -1.8, 3.2]
    root.add(sun, rimLeft, rimRight)
    this.rimLeftLight = rimLeft
    this.rimRightLight = rimRight

    // Impact flash lights: detached between flashes via setParent(null) so idle lights cost 0 GPU light loops
    const flashRange = isAR ? 0.95 : PERF.isAndroid || PERF.isWeb ? 4.8 : 6.0
    const flashCount = PERF.flashCount
    this.flashTimers = Array.from({ length: flashCount }, () => 0)
    this.flashAttached = Array.from({ length: flashCount }, () => false)
    this.flashLights = Array.from({ length: flashCount }, () => {
      const fl = Light.point({
        intensity: 0,
        range: flashRange,
        color: theme.accentHex,
        baked: false,
      })
      fl.position = [0, 0, 0.85]
      return fl
    })

    if (!isAR) {
      this.buildStudioStage(root, pal)
    } else {
      this.buildArPedestal(root, pal)
    }

    // 3D Impact Shockwave Torus Pool (explicitly non-shadow-casting!)
    const swGeo = getCachedShockwaveTorus()
    const swCount = PERF.isAndroid || PERF.isWeb ? 4 : 6
    this.shockwaves = Array.from({ length: swCount }, () => {
      const mesh = Mesh.from(swGeo, {
        material: pal.shockwaves.primary,
        position: [0, 0, 0.06],
        castShadows: false,
        receiveShadows: false,
      })
      mesh.visible = false
      root.add(mesh)
      return { mesh, age: 0, duration: 0.36, active: false }
    })

    // 3D Gossamer Constellation Threads linking consecutive bounces (non-shadow-casting!)
    const beamCount = PERF.isAndroid || PERF.isWeb ? 6 : 8
    this.constellationBeams = Array.from({ length: beamCount }, () => {
      const mesh = Mesh.box({
        size: [1, 0.015, 0.015],
        material: pal.beamPrimary,
        position: [0, 0, -0.22],
        castShadows: false,
        receiveShadows: false,
      })
      mesh.visible = false
      root.add(mesh)
      return { mesh, age: 0, duration: 0.72, length: 1, active: false }
    })
    this.beamCursor = 0

    // Velocity-stretched spark bursts (`soft: true` = cheap circular radial falloff, NOT depth-buffer!)
    this.burstPool = Array.from({ length: PERF.burstSlots }, () => {
      const p = new Particles({
        space: "world",
        rate: 0,
        maxParticles: PERF.burstMaxParticles,
        render: "stretch",
        stretch: 0.085 * s,
        blend: "add",
        emissive: 3.4,
        soft: true,
        shape: { type: "sphere", radius: 0.06 * s },
        lifetime: { min: 0.22, max: 0.45 },
        size: curve(0.085 * s).from(1).to(0.1),
        opacity: curve(0.95).fade(0.04, 0.72),
        drag: 2.6,
        gravity: 2.0 * s,
        startVelocity: { speed: { min: 2.2 * s, max: 5.2 * s } },
        color: theme.accentHex,
      })
      root.add(p)
      return p
    })

    this.buildSpherePool(root, pal, isAR)
    this.buildLightBridgePool(root, pal)
    this.buildEmitterVisual(root, pal)
    this.applyArenaScale(this.arenaScale)
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
    this.updatePreviewDots()
    this.bindSceneTouch(scene)

    this.refreshCachedAspect()
    this.resizeHandler = () => this.refreshCachedAspect()
    device.addEventListener("resize", this.resizeHandler)

    if (!isAR) {
      this.updateCameraFrame(0)
    }

    scene.system(AetherSimSystem, { engine: this })
    this.updateKeepAwake()
    void scene.precompileShaders()
  }

  private buildSpherePool(root: Node, pal: MoodMaterials, isAR: boolean): void {
    const theme = MOOD_THEMES[this.mood]
    const s = isAR ? AR_SCALE : 1
    const sphereGeo = getCachedSphere(SPHERE_RADIUS, PERF.sphereSegW, PERF.sphereSegH)
    const poolSize = PERF.maxSpheres + PERF.sphereReserve
    const useWake = PERF.enableWakeParticles && !isAR
    const castSphereShadow = isAR && PERF.arShadowsQuality > 0

    this.spherePool = []
    this.activeSpheres = []
    for (let i = 0; i < poolSize; i++) {
      const holder = new Node()
      holder.position = [this.emitter.x, this.emitter.y, 0]
      root.add(holder)

      const mesh = Mesh.from(sphereGeo, {
        material: pal.comboSpheres[0],
        castShadows: castSphereShadow,
        receiveShadows: false,
      })
      mesh.visible = false
      holder.add(mesh)

      const trail = new Trail({
        time: PERF.trailTime,
        width: curve(0.32 * s).to(0),
        opacity: curve(0.95).to(0),
        minDistance: PERF.trailMinDistance * s,
        maxPoints: PERF.trailMaxPoints,
        smooth: PERF.trailSmooth,
        blend: "add",
        emissive: 3.6,
        color: theme.primaryHex,
      })
      holder.add(trail)
      trail.emitting = false

      let wake: Particles | null = null
      if (useWake) {
        wake = new Particles({
          space: "world",
          rate: 0,
          rateOverDistance: 0,
          maxParticles: PERF.wakeMaxParticles,
          render: "quad",
          smooth: PERF.isDesktop,
          blend: "add",
          emissive: 2.6,
          soft: true,
          lifetime: { min: 0.2, max: 0.34 },
          size: curve(0.26 * s).from(1).to(0.06),
          opacity: curve(0.62).to(0),
          color: theme.primaryHex,
        })
        holder.add(wake)
      }

      this.spherePool.push({
        id: 0,
        state: "free",
        drainTimer: 0,
        justSpawned: false,
        root: holder,
        mesh,
        trail,
        wake,
        x: 0,
        y: -20,
        vx: 0,
        vy: 0,
        age: 0,
        splitGen: 0,
        bounces: 0,
        lastHitX: 0,
        lastHitY: 0,
        hitUntil: new Map(),
      })
    }
  }

  private buildLightBridgePool(root: Node, pal: MoodMaterials): void {
    const unitBridgeGeo = getCachedCrystalPrism(0.92, 0.085, 0.14)
    const tipGeo = getCachedSphere(0.09, PERF.dotSegW, PERF.dotSegH)
    this.lightBridgePool = []
    this.activeLightBridges = []

    for (let i = 0; i < MAX_LIGHT_BRIDGES; i++) {
      const holder = new Node()
      holder.visible = false
      const mainMesh = Mesh.from(unitBridgeGeo, {
        material: pal.bridgeBody,
        castShadows: false,
        receiveShadows: false,
      })
      const tipL = Mesh.from(tipGeo, {
        position: [-1, 0, 0],
        material: pal.bridgeTip,
        castShadows: false,
        receiveShadows: false,
      })
      const tipR = Mesh.from(tipGeo, {
        position: [1, 0, 0],
        material: pal.bridgeTip,
        castShadows: false,
        receiveShadows: false,
      })
      holder.add(mainMesh, tipL, tipR)
      root.add(holder)
      this.lightBridgePool.push({
        id: `lb-slot-${i}`,
        active: false,
        x: 0,
        y: 0,
        angle: 0,
        halfLen: 1,
        age: 0,
        duration: 4.8,
        pulse: 0,
        root: holder,
        mainMesh,
        tipL,
        tipR,
      })
    }
  }

  unmount(): void {
    if (this.touchScene && this.touchHandler) {
      this.touchScene.removeEventListener("touchstart", this.touchHandler)
    }
    this.touchScene = null
    this.touchHandler = null

    if (this.resizeHandler) {
      device.removeEventListener("resize", this.resizeHandler)
      this.resizeHandler = null
    }

    if (this.activeScene) {
      this.activeScene.removeSystem(AetherSimSystem)
    }

    // Clean up any detached flash lights explicitly before destroying worldRoot
    for (let i = 0; i < this.flashLights.length; i++) {
      if (!this.flashAttached[i]) {
        this.flashLights[i].destroy()
      }
    }
    this.flashLights = []
    this.flashTimers = []
    this.flashAttached = []

    this.spherePool = []
    this.activeSpheres = []
    this.lightBridgePool = []
    this.activeLightBridges = []
    this.clearPortalTethers()
    this.pieceVisuals.clear()
    this.pieceVisualList = []
    this.wellVisualList = []
    this.ringVisualList = []
    this.previewDots = []
    this.burstPool = []
    this.shockwaves = []
    this.constellationBeams = []
    this.astrolabeRings = []
    this.eqBarsL = []
    this.eqBarsR = []
    this.floatingShards = []
    this.floorMesh = null
    this.altarRingMeshes = []
    this.neonTrimMeshes = []
    this.arBaseRingMesh = null
    this.rimLeftLight = null
    this.rimRightLight = null
    this.dustParticles = null
    this.guidePieceSpec = null

    if (this.guideNode) {
      this.guideNode.destroy()
      this.guideNode = null
    }
    if (this.worldRoot) {
      this.worldRoot.destroy()
      this.worldRoot = null
    }
    this.stageScaleNode = null
    this.emitterNode = null
    this.emitterNozzle = null
    this.emitterHalo = null
    this.emitterCoreMesh = null
    this.emitterBeatRing = null
    this.activeScene = null
  }

  private applyArenaScale(scale: number): void {
    const s = Math.max(1, Math.min(2.2, scale || 1))
    this.arenaScale = s
    this.arenaBounds = getArenaBounds(s)
    if (this.stageScaleNode) {
      this.stageScaleNode.scale = [s, s, 1]
    }
    if (this.dustParticles) {
      this.dustParticles.position = [0, -4.3 * s, -0.45]
      this.dustParticles.scale = [s, 1, 1]
    }
    if (this.rimLeftLight) {
      this.rimLeftLight.position = [-4.2 * s, 2.2 * s, 3.2 * s]
    }
    if (this.rimRightLight) {
      this.rimRightLight.position = [4.2 * s, -1.8 * s, 3.2 * s]
    }
    if (this.inAR && this.worldRoot) {
      this.worldRoot.scale = AR_SCALE / s
    }
  }

  private buildStudioStage(root: Node, pal: MoodMaterials): void {
    const theme = MOOD_THEMES[this.mood]
    const stage = new Node()
    stage.name = "studio-stage"
    root.add(stage)

    // Scalable architectural frame wrapper so large halls (1.35x) & cathedrals (1.6x) scale cleanly in O(1)
    const frame = new Node()
    frame.name = "studio-stage-scale"
    stage.add(frame)
    this.stageScaleNode = frame

    // Live Canvas-mapped Resonator Backplate (non-shadow-casting!)
    const backMat = Material.unlit({
      color: "#ffffff",
      map: this.resonator.canvas,
    })
    const backplate = Mesh.box({
      size: [6.56, 8.86, 0.08],
      position: [0, -0.2, -1.46],
      material: backMat,
      castShadows: false,
      receiveShadows: false,
    })
    frame.add(backplate)

    // Glossy obsidian mirror observatory floor + illuminated concentric sanctuary altar rings
    const floor = Mesh.box({
      size: [26, 0.24, 18],
      position: [0, -4.92, -1.6],
      material: pal.floor,
      castShadows: false,
      receiveShadows: PERF.studioShadowsQuality > 0,
    })
    const altarRingInner = Mesh.from(getCachedTorus(2.8, 0.024, 40, 8), {
      material: pal.altarRing,
      position: [0, -4.77, 0.1],
      eulerAngles: [90, 0, 0],
      castShadows: false,
      receiveShadows: false,
    })
    const altarRingOuter = Mesh.from(getCachedTorus(4.35, 0.018, 44, 8), {
      material: pal.altarRing,
      position: [0, -4.77, 0.1],
      eulerAngles: [90, 0, 0],
      castShadows: false,
      receiveShadows: false,
    })
    frame.add(floor, altarRingInner, altarRingOuter)
    this.floorMesh = floor
    this.altarRingMeshes = [altarRingInner, altarRingOuter]

    // Architectural dark titanium outer frame + glowing accent trim inlays + sculpted corner finials
    const trimL = Mesh.box({ size: [0.032, 8.86, 0.06], position: [-3.25, -0.2, -0.06], material: pal.neonTrim, castShadows: false, receiveShadows: false })
    const trimR = Mesh.box({ size: [0.032, 8.86, 0.06], position: [3.25, -0.2, -0.06], material: pal.neonTrim, castShadows: false, receiveShadows: false })
    const trimT = Mesh.box({ size: [6.56, 0.032, 0.06], position: [0, 4.2, -0.06], material: pal.neonTrim, castShadows: false, receiveShadows: false })
    const trimB = Mesh.box({ size: [6.56, 0.036, 0.08], position: [0, -4.59, -0.06], material: pal.neonTrim, castShadows: false, receiveShadows: false })
    this.neonTrimMeshes = [trimL, trimR, trimT, trimB]

    frame.add(
      Mesh.box({ size: [0.18, 9.15, 0.44], position: [-3.36, -0.2, -0.32], material: pal.pillar, castShadows: false, receiveShadows: false }),
      Mesh.box({ size: [0.18, 9.15, 0.44], position: [3.36, -0.2, -0.32], material: pal.pillar, castShadows: false, receiveShadows: false }),
      Mesh.box({ size: [6.88, 0.18, 0.44], position: [0, 4.3, -0.32], material: pal.pillar, castShadows: false, receiveShadows: false }),
      Mesh.box({ size: [7.35, 0.26, 0.72], position: [0, -4.72, -0.24], material: pal.pillar, castShadows: false, receiveShadows: false }),
      trimL,
      trimR,
      trimT,
      trimB,
    )

    // Four chamfered gold diamond finials crowning the frame corners
    const cornerGeo = getCachedOctahedron()
    for (const [cx, cy] of [
      [-3.34, 4.28],
      [3.34, 4.28],
      [-3.34, -4.64],
      [3.34, -4.64],
    ] as Array<[number, number]>) {
      frame.add(
        Mesh.from(cornerGeo, {
          position: [cx, cy, -0.06],
          scale: 0.36,
          material: pal.cornerGold,
          castShadows: false,
          receiveShadows: false,
        }),
      )
    }

    // Sleek recessed crystal equalizer pips mounted cleanly along the titanium pillars
    this.eqBarsL = []
    this.eqBarsR = []
    this.eqResting = this.eqLevels.map(() => false)
    for (let i = 0; i < this.eqLevels.length; i++) {
      const y = -3.1 + i * 1.0
      const mat = i % 2 === 0 ? pal.eqA : pal.eqB
      const barL = Mesh.box({ size: [0.065, 0.34, 0.09], position: [-3.48, y, -0.14], material: mat, castShadows: false, receiveShadows: false })
      const barR = Mesh.box({ size: [0.065, 0.34, 0.09], position: [3.48, y, -0.14], material: mat, castShadows: false, receiveShadows: false })
      frame.add(barL, barR)
      this.eqBarsL.push(barL)
      this.eqBarsR.push(barR)
    }

    // Recessed 3D Sacred Astrolabe cleanly framed INSIDE the sanctuary
    const astroInner = Mesh.from(getCachedTorus(1.85, 0.016, 40, 8), {
      material: pal.astroA,
      position: [0, -0.15, -0.82],
      castShadows: false,
      receiveShadows: false,
    })
    const astroMid = Mesh.from(getCachedTorus(2.48, 0.014, 44, 8), {
      material: pal.astroB,
      position: [0, -0.15, -0.94],
      castShadows: false,
      receiveShadows: false,
    })
    const astroOuter = Mesh.from(getCachedTorus(3.02, 0.012, 48, 8), {
      material: pal.astroC,
      position: [0, -0.15, -1.04],
      castShadows: false,
      receiveShadows: false,
    })
    frame.add(astroInner, astroMid, astroOuter)
    this.astrolabeRings = [astroInner, astroMid, astroOuter]

    // 4 Subtle Deep-Space Faceted Crystal Shards tucked gracefully inside viewport margins
    const shardGeo = getCachedCosmicShard()
    const shardSpecs: Array<[number, number, number, number]> = [
      [-4.15, 2.75, -2.4, 0.48],
      [4.15, 2.15, -2.6, 0.45],
      [-4.2, -1.95, -2.3, 0.52],
      [4.2, -2.45, -2.5, 0.48],
    ]
    this.floatingShards = shardSpecs.map(([x, y, z, sc], idx) => {
      const mesh = Mesh.from(shardGeo, {
        material: pal.shard,
        position: [x, y, z],
        scale: sc,
        castShadows: false,
        receiveShadows: false,
      })
      frame.add(mesh)
      return { mesh, basePos: [x, y, z], phase: idx * 1.1, speed: 0.45 + idx * 0.08 }
    })

    // Gentle upward cosmic stardust (`soft: true` = radial circular sprite, zero depth pass)
    // Added directly to already-attached `stage` (preserving Particles scene-attachment invariant!)
    const dust = new Particles({
      space: "world",
      rate: PERF.dustRate,
      maxParticles: PERF.dustMaxParticles,
      blend: "add",
      emissive: 1.8,
      soft: true,
      shape: { type: "box", min: [-3.0, -0.2, -0.2], max: [3.0, 0.2, 0.2] },
      lifetime: { min: 3.6, max: 6.2 },
      size: curve(0.065).from(0.45).to(0.95),
      opacity: curve(0.45).fade(0.22, 0.5),
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.28, max: 0.65 }, spread: 0.28 },
      color: theme.primaryHex,
    })
    dust.position = [0, -4.3, -0.45]
    stage.add(dust)
    this.dustParticles = dust
  }

  private buildArPedestal(root: Node, pal: MoodMaterials): void {
    const pedestal = new Node()
    pedestal.name = "ar-pedestal"

    const shadowDisc = Mesh.cylinder({
      radius: 4.8,
      edges: 28,
      scale: [1, 0.01, 1],
      position: [0, -4.72, 0],
      castShadows: false,
      receiveShadows: PERF.arShadowsQuality > 0,
      material: Material.shadow("#00000072"),
    })

    const baseRing = Mesh.from(getCachedTorus(3.25, 0.045, 40, 8), {
      material: pal.holoBase,
      position: [0, -4.65, 0],
      eulerAngles: [90, 0, 0],
      castShadows: false,
      receiveShadows: false,
    })
    this.arBaseRingMesh = baseRing

    pedestal.add(shadowDisc, baseRing)
    root.add(pedestal)
  }

  private buildEmitterVisual(root: Node, pal: MoodMaterials): void {
    const holder = new Node()
    holder.name = "emitter-root"
    holder.position = [this.emitter.x, this.emitter.y, 0]

    const core = Mesh.from(getCachedSphere(0.21, PERF.sphereSegW, PERF.sphereSegH), {
      material: pal.emitterCore,
      castShadows: false,
      receiveShadows: false,
    })
    const halo = Mesh.from(getCachedTorus(0.35, 0.036, 32, 8), {
      material: pal.emitterRing,
      castShadows: false,
      receiveShadows: false,
    })
    const beatRing = Mesh.from(getCachedTorus(0.46, 0.018, 28, 8), {
      material: pal.emitterBeat,
      castShadows: false,
      receiveShadows: false,
    })
    beatRing.visible = false

    const nozzle = new Node()
    const pointer = Mesh.capsule({
      radius: 0.048,
      length: 0.22,
      position: [0.36, 0, 0],
      eulerAngles: [0, 0, -90],
      material: pal.emitterRing,
      castShadows: false,
      receiveShadows: false,
    })
    nozzle.add(pointer)
    nozzle.eulerAngles = [0, 0, this.emitter.angle]

    holder.add(core, halo, beatRing, nozzle)
    root.add(holder)
    this.emitterNode = holder
    this.emitterNozzle = nozzle
    this.emitterHalo = halo
    this.emitterCoreMesh = core
    this.emitterBeatRing = beatRing
    this.beatRingWasVisible = false

    // Live 2-bounce physics trajectory preview pearls (low-poly cached spheres, ZERO shadow casting!)
    const dotGeo = getCachedSphere(1, PERF.dotSegW, PERF.dotSegH)
    this.previewDots = []
    this.previewHitsRing = false
    for (let i = 0; i < PERF.previewDotCount; i++) {
      const r = Math.max(0.022, 0.046 - i * 0.0011)
      const dot = Mesh.from(dotGeo, {
        scale: r,
        material: pal.previewDefault,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(dot)
      this.previewDots.push(dot)
    }
  }

  /**
   * Real-time deterministic physics raytrace for the luminous preview pearls:
   * shows actual prism bounces, bumper arcs, and gravity lens bending live as you drag!
   */
  private updatePreviewDots(): void {
    if (!this.previewDots.length) return
    const pal = this.getPalette(this.mood)
    const bounds = this.arenaBounds
    const mode = this.mode === "sandbox" ? "full" : this.previewMode
    const maxSteps = mode === "aim" ? 36 : 115
    const maxDots = mode === "aim" ? Math.min(7, this.previewDots.length) : this.previewDots.length

    const rad = this.emitter.angle * DEG2RAD
    let sx = this.emitter.x
    let sy = this.emitter.y
    let vx = Math.cos(rad) * this.emitter.speed
    let vy = Math.sin(rad) * this.emitter.speed
    const dt = 1 / 60
    const cd = this.previewCdMap
    cd.clear()
    let hitsRing = false
    let dotIdx = 0
    let simTime = 0
    let bounces = 0
    let postBounceSteps = 0

    for (let step = 1; step <= maxSteps && dotIdx < maxDots; step++) {
      if (mode === "short" && bounces >= 1) {
        postBounceSteps++
        if (postBounceSteps > 24) break
      }
      simTime += dt
      vy += BASE_GRAVITY_Y * dt

      for (const p of this.pieces) {
        if (p.kind !== "well") continue
        const dx = p.x - sx
        const dy = p.y - sy
        const dSq = dx * dx + dy * dy
        const maxR = 2.65 * (p.size ?? 1)
        if (dSq < maxR * maxR && dSq > 0.04) {
          const dist = Math.sqrt(dSq)
          const pull = (10.5 / Math.max(0.38, dSq)) * dt
          const swirl = (1.6 / Math.max(0.55, dist)) * dt
          vx += (dx / dist) * pull - (dy / dist) * swirl
          vy += (dy / dist) * pull + (dx / dist) * swirl
        }
      }

      sx += vx * dt
      sy += vy * dt

      if (sx < -bounds.halfW) {
        sx = -bounds.halfW
        vx = Math.abs(vx) * 0.88
      } else if (sx > bounds.halfW) {
        sx = bounds.halfW
        vx = -Math.abs(vx) * 0.88
      }
      if (sy > bounds.topY) {
        sy = bounds.topY
        vy = -Math.abs(vy) * 0.82
      }
      if (sy < bounds.floorKillY) break

      let collided = false
      for (const p of this.pieces) {
        if (p.kind === "well") continue
        if ((cd.get(p.id) ?? 0) > simTime) continue
        const size = p.size ?? 1.0
        if (p.kind === "prism" || p.kind === "wall") {
          const hx = (p.kind === "wall" ? 0.95 : 0.82) * size
          const hy = p.kind === "wall" ? 0.13 : 0.105
          const pr = p.angle * DEG2RAD
          const cos = Math.cos(-pr)
          const sin = Math.sin(-pr)
          const rx = sx - p.x
          const ry = sy - p.y
          const lx = rx * cos - ry * sin
          const ly = rx * sin + ry * cos
          const cx = Math.max(-hx, Math.min(hx, lx))
          const cy = Math.max(-hy, Math.min(hy, ly))
          const dx = lx - cx
          const dy = ly - cy
          const dSq = dx * dx + dy * dy
          if (dSq < SPHERE_RADIUS * SPHERE_RADIUS) {
            const dist = Math.sqrt(dSq)
            const lnx = dist > 0.0001 ? dx / dist : 0
            const lny = dist > 0.0001 ? dy / dist : 1
            const cw = Math.cos(pr)
            const sw = Math.sin(pr)
            const wnx = lnx * cw - lny * sw
            const wny = lnx * sw + lny * cw
            sx += wnx * (SPHERE_RADIUS - dist + 0.02)
            sy += wny * (SPHERE_RADIUS - dist + 0.02)
            const vn = vx * wnx + vy * wny
            if (vn < 0) {
              const b = p.kind === "wall" ? 0.78 : PRISM_BOUNCE
              vx = (vx - 2 * vn * wnx) * b
              vy = (vy - 2 * vn * wny) * b
              const spd = Math.hypot(vx, vy)
              if (p.kind === "prism" && spd < 3.4) {
                vx *= 3.4 / Math.max(0.1, spd)
                vy *= 3.4 / Math.max(0.1, spd)
              }
            }
            cd.set(p.id, simTime + 0.085)
            bounces++
            collided = true
          }
        } else if (p.kind === "bumper") {
          const rb = 0.42 * size + SPHERE_RADIUS
          const dx = sx - p.x
          const dy = sy - p.y
          const dSq = dx * dx + dy * dy
          if (dSq < rb * rb) {
            const dist = Math.max(0.001, Math.sqrt(dSq))
            const nx = dx / dist
            const ny = dy / dist
            sx = p.x + nx * (rb + 0.02)
            sy = p.y + ny * (rb + 0.02)
            const vn = vx * nx + vy * ny
            if (vn < 0) {
              vx -= 2 * vn * nx
              vy -= 2 * vn * ny
            }
            const cs = Math.max(0.2, Math.hypot(vx, vy))
            const ts = Math.min(9.4, Math.max(7.2, cs * 1.32))
            vx = (vx / cs) * ts
            vy = (vy / cs) * ts
            cd.set(p.id, simTime + 0.11)
            bounces++
            collided = true
          }
        } else if (p.kind === "splitter") {
          const rs = 0.36 * size + SPHERE_RADIUS
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rs * rs) {
            cd.set(p.id, simTime + 0.38)
            const sr = p.angle * DEG2RAD
            const c = Math.cos(sr)
            const s = Math.sin(sr)
            vx = -2.65 * c - 2.05 * s
            vy = -2.65 * s + 2.05 * c
            sx = p.x + vx * 0.05
            sy = p.y + vy * 0.05
            bounces++
            collided = true
          }
        } else if (p.kind === "portal" && p.pairId) {
          const rp = 0.48 * size
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rp * rp) {
            const partner = this.pieceVisuals.get(p.pairId)?.spec
            if (partner) {
              cd.set(p.id, simTime + 0.48)
              cd.set(partner.id, simTime + 0.48)
              const spd = Math.max(4.6, Math.min(9.0, Math.hypot(vx, vy) * 1.06))
              const outRad = partner.angle * DEG2RAD
              vx = Math.cos(outRad) * spd
              vy = Math.sin(outRad) * spd
              sx = partner.x + Math.cos(outRad) * 0.46
              sy = partner.y + Math.sin(outRad) * 0.46
              bounces++
              collided = true
            }
          }
        } else if (p.kind === "ring") {
          const rr = 0.58 * size
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rr * rr) {
            hitsRing = true
          }
        }
      }

      if (mode === "aim" && collided) break

      if (step % 5 === 0) {
        const dot = this.previewDots[dotIdx++]
        dot.visible = true
        dot.position = [sx, sy, -0.06]
      }
    }

    for (let j = dotIdx; j < this.previewDots.length; j++) {
      this.previewDots[j].visible = false
    }

    const lockHighlight = mode !== "aim" && hitsRing
    if (lockHighlight !== this.previewHitsRing) {
      this.previewHitsRing = lockHighlight
      const mat = lockHighlight ? pal.previewLock : pal.previewDefault
      for (const dot of this.previewDots) {
        dot.material = mat
      }
    }
  }

  private rebuildGuideVisual(): void {
    if (this.guideNode) {
      this.guideNode.destroy()
      this.guideNode = null
    }
    this.guidePieceSpec = null
    if (!this.worldRoot || !this.guideTarget || !this.isPuzzleMode() || this.levelSolved || !this.hintVisible) return

    const g = this.guideTarget
    const targetPiece = this.pieces.find((p) => p.id === g.pieceId) ?? null
    this.guidePieceSpec = targetPiece
    const pal = this.getPalette(this.mood)

    const holder = new Node()
    holder.name = "level-guide-ghost"
    holder.position = [g.x, g.y, -0.04]
    holder.eulerAngles = [0, 0, g.angle]

    if (!targetPiece || targetPiece.kind === "prism") {
      const halfW = 0.82 * g.size
      const halfH = 0.115
      holder.add(
        Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, halfH + 0.04, 0], material: pal.ghost, castShadows: false, receiveShadows: false }),
        Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, -(halfH + 0.04), 0], material: pal.ghost, castShadows: false, receiveShadows: false }),
        Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [-halfW, 0, 0], material: pal.ghost, castShadows: false, receiveShadows: false }),
        Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [halfW, 0, 0], material: pal.ghost, castShadows: false, receiveShadows: false }),
      )
    } else {
      holder.add(
        Mesh.from(getCachedTorus(0.56 * g.size, 0.03, 28, 8), {
          material: pal.ghost,
          castShadows: false,
          receiveShadows: false,
        }),
      )
    }

    this.worldRoot.add(holder)
    this.guideNode = holder
  }

  private updateGuideVisibility(): void {
    if (!this.guideNode || !this.guideTarget) return
    if (this.levelSolved || !this.guidePieceSpec || !this.hintVisible) {
      if (this.guideNode.visible) this.guideNode.visible = false
      return
    }
    const d = Math.hypot(this.guidePieceSpec.x - this.guideTarget.x, this.guidePieceSpec.y - this.guideTarget.y)
    const angDiff = Math.abs(this.guidePieceSpec.angle - this.guideTarget.angle)
    const hide = d < 0.42 && (this.guidePieceSpec.kind !== "prism" || angDiff < 7)
    if (this.guideNode.visible === hide) {
      this.guideNode.visible = !hide
    }
    if (!hide) {
      const pulse = 1 + Math.sin(this.timeAccum * 4.2) * 0.045
      this.guideNode.scale = [pulse, pulse, 1]
    }
  }

  toggleHint(): boolean {
    if (!this.isPuzzleMode()) return false
    if (this.hintVisible) {
      this.hintVisible = false
      this.rebuildGuideVisual()
      this.callbacks.onStateChange?.()
      return false
    }
    this.hintVisible = true
    if (this.activeSolution && this.activeSolution.length > 0) {
      let best: SolutionPlacement | null = null
      let bestScore = -1
      for (const sol of this.activeSolution) {
        const cur = this.pieces.find((p) => p.id === sol.id)
        if (!cur) continue
        const score = Math.hypot(cur.x - sol.x, cur.y - sol.y) + Math.abs(cur.angle - sol.angle) * 0.025
        if (score > bestScore) {
          bestScore = score
          best = sol
        }
      }
      if (best) {
        const cur = this.pieces.find((p) => p.id === best.id)
        this.guideTarget = {
          pieceId: best.id,
          x: best.x,
          y: best.y,
          angle: best.angle,
          size: cur?.size ?? 1.1,
        }
      }
    }
    this.rebuildGuideVisual()
    if (this.activeHint) toast(this.activeHint)
    this.callbacks.onStateChange?.()
    return true
  }

  toggleCameraZoom(): boolean {
    if (this.arenaScale <= 1.24 || this.inAR) return false
    this.cameraZoomed = !this.cameraZoomed
    this.panVelX = 0
    this.panVelY = 0
    if (!this.cameraZoomed) {
      this.targetPanX = 0
      this.targetPanY = 0
    } else {
      const lim = this.getPanLimits()
      this.targetPanX = Math.max(-lim.maxX, Math.min(lim.maxX, this.emitter.x * 0.62))
      this.targetPanY = Math.max(-lim.maxY, Math.min(lim.maxY, this.emitter.y * 0.52))
    }
    this.callbacks.onStateChange?.()
    return this.cameraZoomed
  }

  toggleSandboxHallSize(): number {
    if (this.mode !== "sandbox") return this.arenaScale
    const nextScale = this.arenaScale > 1.3 ? 1.0 : 1.85
    this.applyArenaScale(nextScale)
    // Scale emitter smoothly toward top of hall when expanding/shrinking sandbox
    const bounds = this.arenaBounds
    this.emitter.x = Math.max(-(bounds.halfW - 0.55), Math.min(bounds.halfW - 0.55, this.emitter.x))
    this.emitter.y = nextScale > 1.3 ? Math.min(bounds.topY - 0.55, 6.8) : Math.min(bounds.topY - 0.35, 3.75)
    for (const p of this.pieces) {
      p.x = Math.max(-(bounds.halfW - 0.45), Math.min(bounds.halfW - 0.45, p.x))
      p.y = Math.max(bounds.bottomY + 0.75, Math.min(bounds.topY - 0.75, p.y))
    }
    this.focusCameraOnHall()
    this.syncSceneState()
    toast(nextScale > 1.3 ? "Большой зал 2× — листай пальцем по фону" : "Компактный зал 1×")
    this.callbacks.onStateChange?.()
    return nextScale
  }

  launchAttempt(): void {
    soundEngine.unlockAudio()
    if (!this.isPlannedRule()) {
      this.spawnSphere()
      return
    }
    if (this.relayRunning) {
      this.relayRunning = false
      this.relaunchTimer = 0
      this.resetAttempt(false)
      return
    }
    this.relayRunning = true
    this.fireSingleShot()
  }

  private fireSingleShot(): void {
    this.clearSpheres()
    this.resetRingProgress()
    this.sequenceIndex = 0
    this.surviveElapsed = 0
    this.shotsFired = 0
    this.shotQueueTimer = 0
    this.relaunchTimer = 0
    this.levelSolved = false
    this.attemptCount++
    this.attemptPhase = "running"
    this.manualPanLockTimer = 0
    this.refreshSequenceVisuals()

    // Fire 1 single sphere (never spawns another until this one finishes/lands!)
    this.beatPulse = 1.0
    const chordChanged = soundEngine.advanceBeat()
    this.spawnSphere()
    this.shotsFired = 1
    this.shotQueueTimer = 0.38
    if (chordChanged && !this.inAR) {
      this.resonator.setChordIndex(soundEngine.getCurrentChordIndex())
    }

    console.log(`AETHER:launch=${this.activeRule}:${this.attemptCount}`)
    this.callbacks.onStateChange?.()
  }

  /**
   * Fixed-shot integrity: adjusting any piece mid-flight cancels the current sphere cleanly
   * (no mid-flight finger-juggling cheat!) and smoothly auto-drops a fresh sphere once you finish editing.
   */
  private onPieceEditDuringPlanned(keepDragging: boolean): void {
    if (!this.isPlannedRule()) return
    if (this.attemptPhase === "running" || this.activeSpheres.length > 0) {
      this.clearSpheres()
      this.resetRingProgress()
      this.sequenceIndex = 0
      this.surviveElapsed = 0
      this.shotsFired = 0
      this.shotQueueTimer = 0
      this.attemptPhase = "plan"
      this.refreshSequenceVisuals()
    }
    if (keepDragging) {
      this.isDraggingPiece = true
      this.relaunchTimer = 0
    } else if (this.relayRunning && !this.levelSolved) {
      this.relaunchTimer = 0.42
    }
    this.callbacks.onRingProgressChange?.(this.getRingProgressText())
  }

  private onPieceDragFinished(): void {
    this.isDraggingPiece = false
    this.dragEdgeScreenX = -1
    this.dragEdgeScreenY = -1
    if (this.isPlannedRule() && this.relayRunning && !this.levelSolved && this.attemptPhase !== "running") {
      this.relaunchTimer = 0.32
    }
  }

  resetAttempt(silent = true): void {
    this.clearSpheres()
    this.resetRingProgress()
    this.sequenceIndex = 0
    this.surviveElapsed = 0
    this.shotsFired = 0
    this.shotQueueTimer = 0
    this.relaunchTimer = 0
    this.levelSolved = false
    this.attemptPhase = this.isPlannedRule() ? "plan" : "running"
    this.refreshSequenceVisuals()
    if (!silent) soundEngine.playUiTick()
    this.callbacks.onStateChange?.()
  }

  private failAttempt(reason: string): void {
    this.clearSpheres()
    this.resetRingProgress()
    this.sequenceIndex = 0
    this.surviveElapsed = 0
    this.shotsFired = 0
    this.shotQueueTimer = 0
    this.attemptPhase = "plan"
    this.refreshSequenceVisuals()
    if (this.relayRunning) {
      this.relaunchTimer = 0.52
      this.callbacks.onRingProgressChange?.(this.getRingProgressText())
    } else {
      toast(reason)
      this.callbacks.onStateChange?.()
    }
  }

  private resetRingProgress(): void {
    for (const vis of this.ringVisualList) {
      vis.hits = 0
      vis.lastHitAt = 0
      this.updateRingSegments(vis)
    }
  }

  loadHarmonyLevel(idx: number): void {
    const safeIdx = Math.max(0, Math.min(HARMONY_LEVELS.length - 1, idx))
    const def = HARMONY_LEVELS[safeIdx]
    this.levelIndex = safeIdx
    this.applyLevelDef(def, "harmony")
    if (this.mood !== def.mood) {
      this.applyMoodInPlace(def.mood, false)
    } else {
      soundEngine.setMood(def.mood)
    }
    this.applyArenaScale(this.arenaScale)
    this.syncSceneState()
    console.log(`AETHER:level=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadGeneratedPuzzle(
    rule: PuzzleRule = this.genRule,
    difficulty: GeneratorDifficulty = this.genDifficulty,
    newSeed = true,
  ): void {
    this.genRule = rule
    this.genDifficulty = difficulty
    if (newSeed) {
      this.genSeed = (this.genSeed + 1 + Math.floor(Math.random() * 17)) % 99999
    }
    const def = generatePuzzle(this.genRule, this.genDifficulty, this.genSeed)
    this.applyLevelDef(def, "generator")
    if (this.mood !== def.mood) {
      this.applyMoodInPlace(def.mood, false)
    } else {
      soundEngine.setMood(def.mood)
    }
    this.applyArenaScale(this.arenaScale)
    this.syncSceneState()
    console.log(`AETHER:gen=${this.genRule}:d${this.genDifficulty}:s${this.genSeed}`)
    this.callbacks.onStateChange?.()
  }

  loadPreset(presetIndex: number): void {
    const def = SANDBOX_PRESETS[presetIndex % SANDBOX_PRESETS.length]
    this.mode = "sandbox"
    this.activeLevelDef = null
    this.activeRule = "flow"
    this.previewMode = "full"
    this.attemptPhase = "running"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = def.title
    this.activeHint = ""
    this.activeSolution = null
    this.hintVisible = false
    this.guideTarget = null
    this.cameraZoomed = false
    this.camPanX = 0
    this.camPanY = 0
    this.targetPanX = 0
    this.targetPanY = 0
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p, locked: false }))
    if (this.mood !== def.mood) {
      this.applyMoodInPlace(def.mood, false)
    } else {
      soundEngine.setMood(def.mood)
    }
    this.applyArenaScale(def.arenaScale ?? 1.0)
    this.syncSceneState()
    console.log(`AETHER:preset=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadCustomPatch(mood: MoodId, emitter: EmitterSpec, pieces: PieceSpec[], title = ""): void {
    this.mode = "sandbox"
    this.activeLevelDef = null
    this.activeRule = "flow"
    this.previewMode = "full"
    this.attemptPhase = "running"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = title
    this.activeHint = ""
    this.activeSolution = null
    this.hintVisible = false
    this.guideTarget = null
    this.cameraZoomed = false
    this.camPanX = 0
    this.camPanY = 0
    this.targetPanX = 0
    this.targetPanY = 0
    this.emitter = { ...emitter }
    this.pieces = pieces.map((p) => ({ ...p, locked: false }))
    if (this.mood !== mood) {
      this.applyMoodInPlace(mood, false)
    } else {
      soundEngine.setMood(mood)
    }
    this.applyArenaScale(1.0)
    this.syncSceneState()
    this.callbacks.onStateChange?.()
  }

  clearSandbox(): void {
    this.mode = "sandbox"
    this.activeLevelDef = null
    this.activeRule = "flow"
    this.previewMode = "full"
    this.attemptPhase = "running"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = "Чистый лист"
    this.activeHint = ""
    this.activeSolution = null
    this.hintVisible = false
    this.guideTarget = null
    this.pieces = []
    this.applyArenaScale(1.0)
    this.clearSpheres()
    this.clearLightBridges()
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
    this.updatePreviewDots()
    this.callbacks.onStateChange?.()
  }

  toggleConductor(): boolean {
    if (this.mode !== "sandbox") {
      this.conductorMode = false
      return false
    }
    this.conductorMode = !this.conductorMode
    if (this.conductorMode) {
      this.selectedPieceId = null
      this.refreshSelectionRings()
      toast("Режим Дирижёра: рисуй пальцем световые мосты!")
    }
    this.callbacks.onStateChange?.()
    return this.conductorMode
  }

  private clearLightBridges(): void {
    for (const lb of this.activeLightBridges) {
      lb.active = false
      lb.root.visible = false
    }
    this.activeLightBridges.length = 0
  }

  spawnLightBridge(x1: number, y1: number, x2: number, y2: number): void {
    if (!this.worldRoot || this.lightBridgePool.length === 0) return
    const dx = x2 - x1
    const dy = y2 - y1
    const rawLen = Math.hypot(dx, dy)
    if (rawLen < 0.42) return

    let slot = this.lightBridgePool.find((lb) => !lb.active)
    if (!slot) {
      slot = this.activeLightBridges.shift() ?? this.lightBridgePool[0]
    }

    const clampedHalf = Math.max(0.42, Math.min(1.42, rawLen * 0.5))
    const mx = Math.max(-2.6, Math.min(2.6, (x1 + x2) * 0.5))
    const my = Math.max(-3.6, Math.min(3.5, (y1 + y2) * 0.5))
    const angle = Math.atan2(dy, dx) * RAD2DEG

    this.nextBridgeSeq++
    slot.id = `lb-${this.nextBridgeSeq}`
    slot.active = true
    slot.x = mx
    slot.y = my
    slot.angle = angle
    slot.halfLen = clampedHalf
    slot.age = 0
    slot.duration = 4.8
    slot.pulse = 1.0

    slot.root.position = [mx, my, 0]
    slot.root.eulerAngles = [0, 0, angle]
    slot.mainMesh.scale = [clampedHalf, 1, 1]
    slot.tipL.position = [-clampedHalf, 0, 0]
    slot.tipR.position = [clampedHalf, 0, 0]
    slot.root.visible = true

    if (!this.activeLightBridges.includes(slot)) {
      this.activeLightBridges.push(slot)
    }

    const np = soundEngine.playImpact("prism", [mx, my, 0], 6.4, undefined, this.inAR, this.getArWorldPos(mx, my))
    this.triggerVisualImpact(mx, my, np, "#7dd3fc", "primary")
  }

  resetCurrent(): void {
    if (this.mode === "harmony") {
      this.loadHarmonyLevel(this.levelIndex)
    } else if (this.mode === "generator") {
      this.loadGeneratedPuzzle(this.genRule, this.genDifficulty, false)
    } else {
      this.loadPreset(0)
    }
  }

  /** Zero-teardown in-place mood switch (no unmount/mount, no LUT rebake, no shader stall!). */
  private applyMoodInPlace(mood: MoodId, rebuildPieces: boolean): void {
    this.mood = mood
    soundEngine.setMood(mood)
    this.resonator.setMood(mood)

    if (!this.activeScene || !this.worldRoot) return
    const theme = MOOD_THEMES[mood]
    const pal = this.getPalette(mood)

    if (!this.inAR) {
      this.activeScene.skybox = theme.skyHex
    }
    if (this.rimLeftLight) this.rimLeftLight.color = theme.primaryHex
    if (this.rimRightLight) this.rimRightLight.color = theme.secondaryHex
    for (const fl of this.flashLights) fl.color = theme.accentHex

    if (this.floorMesh) this.floorMesh.material = pal.floor
    for (const r of this.altarRingMeshes) r.material = pal.altarRing
    for (const t of this.neonTrimMeshes) t.material = pal.neonTrim
    for (let i = 0; i < this.eqBarsL.length; i++) {
      const m = i % 2 === 0 ? pal.eqA : pal.eqB
      this.eqBarsL[i].material = m
      if (this.eqBarsR[i]) this.eqBarsR[i].material = m
    }
    if (this.astrolabeRings.length === 3) {
      this.astrolabeRings[0].material = pal.astroA
      this.astrolabeRings[1].material = pal.astroB
      this.astrolabeRings[2].material = pal.astroC
    }
    for (const sh of this.floatingShards) sh.mesh.material = pal.shard
    if (this.dustParticles) this.dustParticles.color = theme.primaryHex
    if (this.arBaseRingMesh) this.arBaseRingMesh.material = pal.holoBase
    if (this.emitterCoreMesh) this.emitterCoreMesh.material = pal.emitterCore
    if (this.emitterBeatRing) this.emitterBeatRing.material = pal.emitterBeat
    for (const b of this.burstPool) b.color = theme.accentHex
    for (const bm of this.constellationBeams) bm.mesh.material = pal.beamPrimary

    for (const sp of this.activeSpheres) {
      const tier = Math.min(pal.comboSpheres.length - 1, sp.bounces)
      sp.mesh.material = sp.splitGen > 0 ? pal.comboSpheres[3] : pal.comboSpheres[tier]
      const col = sp.splitGen > 0 ? theme.accentHex : theme.primaryHex
      sp.trail.color = col
      if (sp.wake) sp.wake.color = col
    }

    if (rebuildPieces) {
      this.rebuildAllPieces()
      this.updatePreviewDots()
    }
  }

  setMood(mood: MoodId, rebuildStage = true): void {
    this.applyMoodInPlace(mood, rebuildStage)
    this.callbacks.onStateChange?.()
  }

  cycleBpm(): number {
    const steps = [84, 104, 128, 152]
    const next = steps.find((b) => b > this.emitter.bpm) ?? steps[0]
    this.emitter.bpm = next
    this.callbacks.onStateChange?.()
    return next
  }

  async toggleGyro(): Promise<boolean> {
    if (this.gyroEnabled) {
      device.motion.stop()
      this.gyroEnabled = false
      this.updateKeepAwake()
      this.callbacks.onStateChange?.()
      return false
    }
    if (!device.motion.available) {
      toast("Гироскоп недоступен на этом устройстве")
      return false
    }
    const ok = await device.motion.start({ frame: "world" })
    if (!ok) {
      toast("Доступ к датчикам наклона отклонён")
      return false
    }
    this.gyroEnabled = true
    this.updateKeepAwake()
    toast("Наклоняй телефон для гравитации!")
    this.callbacks.onStateChange?.()
    return true
  }

  /** Interactive AR/Studio burst: launches a dazzling 5-sphere arpeggio fan from the Emitter! */
  triggerArpeggioBurst(): void {
    soundEngine.unlockAudio()
    const baseRad = this.emitter.angle * DEG2RAD
    for (let k = -2; k <= 2; k++) {
      const a = baseRad + k * 0.19
      const spd = this.emitter.speed * (1 + Math.abs(k) * 0.08)
      this.spawnSphere(
        this.emitter.x + k * 0.14,
        this.emitter.y - Math.abs(k) * 0.05,
        Math.cos(a) * spd,
        Math.sin(a) * spd,
        k === 0 ? 0 : 1,
      )
    }
    const np = soundEngine.playImpact(
      "splitter",
      [this.emitter.x, this.emitter.y, 0],
      7.2,
      undefined,
      this.inAR,
      this.getArWorldPos(this.emitter.x, this.emitter.y),
    )
    this.triggerVisualImpact(this.emitter.x, this.emitter.y, np, MOOD_THEMES[this.mood].accentHex, "accent")
  }

  async captureAndShare(): Promise<void> {
    if (!this.activeScene) return
    soundEngine.playUiTick()
    try {
      const photo = await this.activeScene.capture()
      const label = this.activeTitle ? `«${this.activeTitle}»` : "Моя кинетическая скульптура"
      share(photo, `${label} — создано в AETHER на LeCodes`)
      toast("Снимок готов — можно поделиться!")
    } catch {
      toast("Снимок экрана доступен на устройстве")
    }
  }

  private rebuildPieceCaches(): void {
    this.pieceVisualList = []
    this.wellVisualList = []
    this.ringVisualList = []
    for (const vis of this.pieceVisuals.values()) {
      this.pieceVisualList.push(vis)
      if (vis.spec.kind === "well") this.wellVisualList.push(vis)
      else if (vis.spec.kind === "ring") this.ringVisualList.push(vis)
    }
    this.ringVisualList.sort((a, b) => (a.spec.order ?? 99) - (b.spec.order ?? 99))
  }

  addPiece(kind: PieceKind): PieceSpec {
    this.nextPieceSeq++
    if (kind === "portal") {
      const idA = `u${this.nextPieceSeq}a`
      const idB = `u${this.nextPieceSeq}b`
      const jitter = ((this.nextPieceSeq % 3) - 1) * 0.35
      const gateA: PieceSpec = {
        id: idA,
        kind: "portal",
        x: -1.2 + jitter,
        y: -1.55,
        angle: 0,
        size: 1.0,
        locked: false,
        pairId: idB,
        portalRole: "in",
      }
      const gateB: PieceSpec = {
        id: idB,
        kind: "portal",
        x: 1.2 - jitter,
        y: 1.85,
        angle: -110,
        size: 1.0,
        locked: false,
        pairId: idA,
        portalRole: "out",
      }
      this.pieces.push(gateA, gateB)
      this.selectedPieceId = idA
      if (this.worldRoot) {
        this.pieceVisuals.set(gateA.id, this.createPieceVisual(gateA))
        this.pieceVisuals.set(gateB.id, this.createPieceVisual(gateB))
        this.rebuildPieceCaches()
        this.syncPortalTethers()
        this.refreshSelectionRings()
        this.updatePreviewDots()
      }
      soundEngine.playImpact("portal", [gateA.x, gateA.y, 0], 6.8, undefined, this.inAR)
      this.spawnConstellationBeam(gateA.x, gateA.y, gateB.x, gateB.y, "accent", 1.3)
      this.callbacks.onStateChange?.()
      return gateA
    }

    const id = `u${this.nextPieceSeq}`
    const jitterX = ((this.nextPieceSeq % 5) - 2) * 0.42
    const jitterY = ((this.nextPieceSeq % 3) - 1) * 0.55
    const spec: PieceSpec = {
      id,
      kind,
      x: jitterX,
      y: jitterY,
      angle: kind === "prism" ? -20 : 0,
      size: kind === "prism" ? 1.1 : 1.0,
      locked: false,
      targetHits: kind === "ring" ? 4 : undefined,
    }
    this.pieces.push(spec)
    this.selectedPieceId = id
    if (this.worldRoot) {
      const vis = this.createPieceVisual(spec)
      this.pieceVisuals.set(spec.id, vis)
      this.rebuildPieceCaches()
      this.refreshSelectionRings()
      this.updatePreviewDots()
    }
    soundEngine.playImpact(kind, [spec.x, spec.y, 0], 6.0, undefined, this.inAR)
    this.callbacks.onStateChange?.()
    return spec
  }

  getSelectedPiece(): PieceSpec | null {
    if (!this.selectedPieceId) return null
    return this.pieceVisuals.get(this.selectedPieceId)?.spec ?? this.pieces.find((p) => p.id === this.selectedPieceId) ?? null
  }

  rotateSelected(deltaDeg: number): void {
    const p = this.getSelectedPiece()
    if (!p || p.locked) return
    this.onPieceEditDuringPlanned(false)
    p.angle = ((p.angle + deltaDeg + 180) % 360) - 180
    if (p.angle < -180) p.angle += 360
    const vis = this.pieceVisuals.get(p.id)
    if (vis) {
      vis.root.eulerAngles = [0, 0, p.angle]
    }
    this.updatePreviewDots()
    soundEngine.playUiTick()
    this.callbacks.onStateChange?.()
  }

  tuneSelectedNote(): void {
    const p = this.getSelectedPiece()
    if (!p) return
    const scaleLen = MOOD_THEMES[this.mood].scaleSemitones.length
    p.noteIndex = ((p.noteIndex ?? 4) + 2) % scaleLen
    soundEngine.playImpact(p.kind, [p.x, p.y, 0], 7.0, p.noteIndex, this.inAR)
    const vis = this.pieceVisuals.get(p.id)
    if (vis) vis.pulse = 1.0
    this.callbacks.onStateChange?.()
  }

  deleteSelected(): void {
    const p = this.getSelectedPiece()
    if (!p || p.locked) return
    const idsToDelete = new Set<string>([p.id])
    if (p.pairId) idsToDelete.add(p.pairId)
    for (const delId of idsToDelete) {
      const vis = this.pieceVisuals.get(delId)
      if (vis) {
        vis.root.destroy()
        this.pieceVisuals.delete(delId)
      }
    }
    this.pieces = this.pieces.filter((item) => !idsToDelete.has(item.id))
    this.rebuildPieceCaches()
    this.selectedPieceId = null
    this.syncPortalTethers()
    this.updatePreviewDots()
    soundEngine.playUiTick()
    this.callbacks.onStateChange?.()
  }

  private syncSceneState(): void {
    this.clearSpheres()
    this.clearLightBridges()
    this.spawnTimer = 0.14
    if (this.emitterNode) {
      this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
    }
    if (this.emitterNozzle) {
      this.emitterNozzle.eulerAngles = [0, 0, this.emitter.angle]
    }
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
    this.updatePreviewDots()
  }

  private clearPortalTethers(): void {
    for (const entry of this.portalTethers.values()) {
      entry.mesh.destroy()
    }
    this.portalTethers.clear()
  }

  private updateSinglePortalTether(p: PieceSpec): void {
    if (!p.pairId) return
    const partner = this.pieceVisuals.get(p.pairId)?.spec
    if (!partner) return
    const key = p.id < partner.id ? `${p.id}|${partner.id}` : `${partner.id}|${p.id}`
    const entry = this.portalTethers.get(key)
    if (!entry) return
    const dx = partner.x - p.x
    const dy = partner.y - p.y
    const dist = Math.hypot(dx, dy)
    const tetherLen = Math.max(0.08, dist - 0.88)
    entry.len = tetherLen
    entry.mesh.position = [(p.x + partner.x) * 0.5, (p.y + partner.y) * 0.5, -0.18]
    entry.mesh.eulerAngles = [0, 0, Math.atan2(dy, dx) * RAD2DEG]
    entry.mesh.scale = [tetherLen, 1, 1]
    entry.mesh.visible = dist > 0.96
  }

  private syncPortalTethers(): void {
    if (!this.worldRoot) {
      this.clearPortalTethers()
      return
    }
    const pal = this.getPalette(this.mood)
    const activeKeys = new Set<string>()
    for (const p of this.pieces) {
      if (p.kind !== "portal" || !p.pairId) continue
      const partner = this.pieceVisuals.get(p.pairId)?.spec
      if (!partner || partner.kind !== "portal") continue
      const key = p.id < partner.id ? `${p.id}|${partner.id}` : `${partner.id}|${p.id}`
      if (activeKeys.has(key)) continue
      activeKeys.add(key)

      const dx = partner.x - p.x
      const dy = partner.y - p.y
      const dist = Math.hypot(dx, dy)
      const tetherLen = Math.max(0.08, dist - 0.88)
      const mx = (p.x + partner.x) * 0.5
      const my = (p.y + partner.y) * 0.5
      const angle = Math.atan2(dy, dx) * RAD2DEG

      let entry = this.portalTethers.get(key)
      if (!entry) {
        const mesh = Mesh.box({
          size: [1, 0.014, 0.014],
          material: pal.portalTether,
          position: [mx, my, -0.18],
          castShadows: false,
          receiveShadows: false,
        })
        this.worldRoot.add(mesh)
        entry = { mesh, len: tetherLen }
        this.portalTethers.set(key, entry)
      }
      entry.len = tetherLen
      entry.mesh.position = [mx, my, -0.18]
      entry.mesh.eulerAngles = [0, 0, angle]
      entry.mesh.scale = [tetherLen, 1, 1]
      entry.mesh.visible = dist > 0.96
    }

    for (const [key, entry] of this.portalTethers.entries()) {
      if (!activeKeys.has(key)) {
        entry.mesh.destroy()
        this.portalTethers.delete(key)
      }
    }
  }

  private rebuildAllPieces(): void {
    for (const vis of this.pieceVisuals.values()) {
      vis.root.destroy()
    }
    this.pieceVisuals.clear()
    if (!this.worldRoot) {
      this.rebuildPieceCaches()
      return
    }
    for (const spec of this.pieces) {
      const vis = this.createPieceVisual(spec)
      this.pieceVisuals.set(spec.id, vis)
    }
    this.rebuildPieceCaches()
    this.syncPortalTethers()
    this.refreshSelectionRings()
    this.refreshSequenceVisuals()
  }

  private refreshSequenceVisuals(): void {
    if (!this.isPuzzleMode() || this.activeRule !== "sequence") return
    for (let i = 0; i < this.ringVisualList.length; i++) {
      const vis = this.ringVisualList[i]
      const isDone = i < this.sequenceIndex
      const isNext = i === this.sequenceIndex
      const sc = isNext ? 1.12 : isDone ? 1.0 : 0.92
      vis.root.scale = [sc, sc, sc]
      if (vis.orderPips && vis.ringLitMat && vis.ringDimMat) {
        const pipMat = isDone || isNext ? vis.ringLitMat : vis.ringDimMat
        for (const pip of vis.orderPips) {
          pip.material = pipMat
        }
      }
    }
  }

  private createPieceVisual(spec: PieceSpec): PieceVisual {
    const pal = this.getPalette(this.mood)
    const size = spec.size ?? 1.0
    const root = new Node()
    root.name = `piece-${spec.id}`
    root.position = [spec.x, spec.y, 0]
    root.eulerAngles = [0, 0, spec.angle]

    const heroCastsShadow = this.inAR ? PERF.arShadowsQuality > 0 : PERF.studioShadowsQuality > 0
    let mainMesh: Mesh
    let baseScale: [number, number, number] = [1, 1, 1]
    let ringSegments: Mesh[] | undefined
    let ringDimMat: Material | undefined
    let ringLitMat: Material | undefined
    let ringCoreMat: Material | undefined
    let ringSatellite: Node | undefined
    let orderPips: Mesh[] | undefined
    let orbitalA: Node | undefined
    let orbitalB: Node | undefined
    let rotateHandle: Mesh | undefined

    if (spec.kind === "prism" || spec.kind === "wall") {
      const halfW = (spec.kind === "wall" ? 0.95 : 0.82) * size
      const halfH = spec.kind === "wall" ? 0.13 : 0.11
      const prismGeo = getCachedCrystalPrism(halfW * 0.92, halfH, 0.2)
      mainMesh = Mesh.from(prismGeo, {
        material: spec.kind === "wall" ? pal.wall : pal.prism,
        castShadows: heroCastsShadow,
        receiveShadows: false,
      })
      const capMat = spec.locked ? pal.capLocked : pal.cap
      const leftCollar = Mesh.box({
        size: [0.075, halfH * 2.25, 0.44],
        position: [-halfW * 0.92, 0, 0],
        material: capMat,
        castShadows: false,
        receiveShadows: false,
      })
      const rightCollar = Mesh.box({
        size: [0.075, halfH * 2.25, 0.44],
        position: [halfW * 0.92, 0, 0],
        material: capMat,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh, leftCollar, rightCollar)

      if (spec.kind === "prism") {
        const topRail = Mesh.box({
          size: [halfW * 1.8, 0.028, 0.28],
          position: [0, halfH + 0.012, 0.06],
          material: pal.edge,
          castShadows: false,
          receiveShadows: false,
        })
        root.add(topRail)
      }
    } else if (spec.kind === "bumper") {
      const r = 0.42 * size
      mainMesh = Mesh.from(getCachedBumperDrum(r, 0.16, 18), {
        material: pal.bumperDrum,
        castShadows: heroCastsShadow,
        receiveShadows: false,
      })
      const bezel = Mesh.from(getCachedTorus(r * 1.01, 0.038, 32, 8), {
        material: pal.bumperRim,
        castShadows: false,
        receiveShadows: false,
      })
      const innerHalo = Mesh.from(getCachedTorus(r * 0.62, 0.018, 24, 8), {
        position: [0, 0, 0.15],
        material: pal.bumperInnerRing,
        castShadows: false,
        receiveShadows: false,
      })
      const core = Mesh.from(getCachedSphere(r * 0.26, PERF.dotSegW, PERF.dotSegH), {
        position: [0, 0, 0.16],
        material: pal.glow,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh, bezel, innerHalo, core)
    } else if (spec.kind === "well") {
      mainMesh = Mesh.from(getCachedSphere(0.23 * size, PERF.sphereSegW, PERF.sphereSegH), {
        material: pal.wellCore,
        castShadows: false,
        receiveShadows: false,
      })
      orbitalA = Mesh.from(getCachedTorus(0.47 * size, 0.025, 32, 8), {
        material: pal.wellRingA,
        castShadows: false,
        receiveShadows: false,
      })
      orbitalB = Mesh.from(getCachedTorus(0.65 * size, 0.02, 32, 8), {
        material: pal.wellRingB,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh, orbitalA, orbitalB)
    } else if (spec.kind === "splitter") {
      baseScale = [size, size, size]
      mainMesh = Mesh.from(getCachedOctahedron(), {
        scale: baseScale,
        material: pal.splitter,
        castShadows: heroCastsShadow,
        receiveShadows: false,
      })
      const halo = Mesh.from(getCachedTorus(0.48 * size, 0.026, 28, 8), {
        material: pal.glow,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh, halo)
    } else if (spec.kind === "portal") {
      const isIn = spec.portalRole !== "out"
      mainMesh = Mesh.from(getCachedTorus(0.45 * size, 0.036, 32, 8), {
        material: isIn ? pal.portalInOuter : pal.portalOutOuter,
        castShadows: heroCastsShadow,
        receiveShadows: false,
      })
      const innerMat = isIn ? pal.portalInInner : pal.portalOutInner
      orbitalA = Mesh.from(getCachedTorus(0.29 * size, 0.022, 24, 8), {
        material: innerMat,
        castShadows: false,
        receiveShadows: false,
      })
      const coreVoid = Mesh.from(getCachedSphere(0.15 * size, PERF.dotSegW, PERF.dotSegH), {
        material: isIn ? pal.portalInVoid : pal.portalOutVoid,
        castShadows: false,
        receiveShadows: false,
      })
      const exitTip = Mesh.from(getCachedOctahedron(), {
        position: [0.55 * size, 0, 0.04],
        scale: [0.34 * size, 0.16 * size, 0.16 * size],
        material: innerMat,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh, orbitalA, coreVoid, exitTip)
    } else {
      mainMesh = Mesh.from(getCachedSphere(0.14, PERF.dotSegW, PERF.dotSegH), {
        material: pal.ringCore,
        castShadows: false,
        receiveShadows: false,
      })
      root.add(mainMesh)
      ringSegments = []
      ringDimMat = pal.ringDim
      ringLitMat = pal.ringLit
      ringCoreMat = pal.ringCore
      const segCount = 12
      const ringR = 0.56 * size
      const startLit = this.mode === "sandbox"
      for (let i = 0; i < segCount; i++) {
        const a = (i / segCount) * Math.PI * 2
        const seg = Mesh.box({
          size: [0.22 * size, 0.075, 0.2],
          position: [Math.cos(a) * ringR, Math.sin(a) * ringR, 0],
          eulerAngles: [0, 0, (a * 180) / Math.PI + 90],
          material: startLit ? ringLitMat : ringDimMat,
          castShadows: false,
          receiveShadows: false,
        })
        root.add(seg)
        ringSegments.push(seg)
      }

      if (spec.order && spec.order >= 1) {
        orderPips = []
        const pipCount = Math.min(4, spec.order)
        const pipGeo = getCachedSphere(0.085 * size, PERF.dotSegW, PERF.dotSegH)
        const spacing = 0.22 * size
        const startX = -((pipCount - 1) * spacing) * 0.5
        for (let pi = 0; pi < pipCount; pi++) {
          const pip = Mesh.from(pipGeo, {
            position: [startX + pi * spacing, 0.86 * size, 0.1],
            material: spec.order === 1 ? ringLitMat : ringDimMat,
            castShadows: false,
            receiveShadows: false,
          })
          root.add(pip)
          orderPips.push(pip)
        }
      }

      ringSatellite = new Node()
      const satGeo = getCachedOctahedron()
      const satA = Mesh.from(satGeo, {
        position: [0.76 * size, 0, 0.08],
        scale: 0.22 * size,
        material: ringLitMat,
        castShadows: false,
        receiveShadows: false,
      })
      const satB = Mesh.from(satGeo, {
        position: [-0.76 * size, 0, -0.04],
        scale: 0.16 * size,
        material: pal.glow,
        castShadows: false,
        receiveShadows: false,
      })
      ringSatellite.add(satA, satB)
      root.add(ringSatellite)
    }

    const selRadius = spec.kind === "prism" ? 0.98 * size : 0.76 * size
    const selectionRing = Mesh.from(getCachedTorus(selRadius, 0.022, 32, 8), {
      material: pal.selection,
      position: [0, 0, -0.14],
      castShadows: false,
      receiveShadows: false,
    })
    selectionRing.visible = false
    root.add(selectionRing)

    if (!spec.locked && (spec.kind === "prism" || spec.kind === "splitter" || spec.kind === "portal")) {
      const handleOffset = spec.kind === "prism" ? 0.82 * size + 0.34 : 0.68 * size
      rotateHandle = Mesh.from(getCachedSphere(0.14, PERF.dotSegW, PERF.dotSegH), {
        position: [handleOffset, 0, 0.14],
        material: pal.handle,
        castShadows: false,
        receiveShadows: false,
      })
      rotateHandle.visible = false
      root.add(rotateHandle)
    }

    this.worldRoot?.add(root)
    return {
      spec,
      root,
      mainMesh,
      baseScale,
      glowMat: pal.glow,
      selectionRing,
      rotateHandle,
      pulse: 0,
      ringSegments,
      ringDimMat,
      ringLitMat,
      ringCoreMat,
      ringSatellite,
      orderPips,
      hits: 0,
      lastHitAt: 0,
      orbitalA,
      orbitalB,
    }
  }

  private refreshSelectionRings(): void {
    for (const vis of this.pieceVisualList) {
      const selected = vis.spec.id === this.selectedPieceId && !vis.spec.locked
      vis.selectionRing.visible = selected
      if (vis.rotateHandle) {
        vis.rotateHandle.visible = selected
      }
    }
  }

  private retireSphereSlot(slot: SphereSlot): void {
    slot.state = "draining"
    slot.drainTimer = PERF.trailTime + 0.06
    slot.justSpawned = false
    slot.mesh.visible = false
    slot.trail.emitting = false
    if (slot.wake) slot.wake.rateOverDistance = 0
  }

  spawnSphere(
    x = this.emitter.x,
    y = this.emitter.y,
    vx?: number,
    vy?: number,
    splitGen = 0,
  ): SphereSlot | null {
    if (!this.worldRoot || this.spherePool.length === 0) return null

    // Enforce active sphere cap by retiring oldest active sphere into graceful trail drain
    while (this.activeSpheres.length >= PERF.maxSpheres) {
      const oldest = this.activeSpheres.shift()
      if (oldest) this.retireSphereSlot(oldest)
    }

    // Acquire a clean free slot (or the oldest almost-finished draining slot under extreme burst)
    let slot: SphereSlot | undefined
    for (const candidate of this.spherePool) {
      if (candidate.state === "free") {
        slot = candidate
        break
      }
    }
    if (!slot) {
      let bestDrain: SphereSlot | undefined
      for (const candidate of this.spherePool) {
        if (candidate.state === "draining" && (!bestDrain || candidate.drainTimer < bestDrain.drainTimer)) {
          bestDrain = candidate
        }
      }
      slot = bestDrain
    }
    if (!slot) return null

    const theme = MOOD_THEMES[this.mood]
    const pal = this.getPalette(this.mood)
    const rad = this.emitter.angle * DEG2RAD
    const initVx = vx ?? Math.cos(rad) * this.emitter.speed
    const initVy = vy ?? Math.sin(rad) * this.emitter.speed
    const trailColor = splitGen > 0 ? theme.accentHex : theme.primaryHex

    slot.id = this.nextSphereId++
    slot.state = "active"
    slot.drainTimer = 0
    slot.justSpawned = true
    slot.x = x
    slot.y = y
    slot.vx = initVx
    slot.vy = initVy
    slot.age = 0
    slot.splitGen = splitGen
    slot.bounces = splitGen > 0 ? 1 : 0
    slot.lastHitX = x
    slot.lastHitY = y
    slot.hitUntil.clear()

    // Position BEFORE re-enabling trail.emitting on next tick so zero cross-screen streak occurs
    slot.trail.emitting = false
    slot.trail.color = trailColor
    if (slot.wake) {
      slot.wake.rateOverDistance = 0
      slot.wake.color = trailColor
    }
    slot.root.position = [x, y, 0]
    slot.mesh.scale = [1, 1, 1]
    slot.mesh.material = splitGen > 0 ? pal.comboSpheres[3] : pal.comboSpheres[0]
    slot.mesh.visible = true

    this.activeSpheres.push(slot)
    if (splitGen === 0) {
      soundEngine.playSpawn([x, y, 0])
    }
    return slot
  }

  private clearSpheres(): void {
    for (const sp of this.activeSpheres) {
      this.retireSphereSlot(sp)
    }
    this.activeSpheres.length = 0
  }

  private getArWorldPos(localX: number, localY: number): [number, number, number] | undefined {
    if (!this.inAR || !this.worldRoot) return undefined
    const rp = this.worldRoot.worldPosition
    return [rp.x + localX * AR_SCALE, rp.y + localY * AR_SCALE, rp.z]
  }

  private triggerVisualImpact(
    x: number,
    y: number,
    normPitch: number,
    hexColor?: string,
    waveKind: "primary" | "secondary" | "accent" | "ring" | "well" = "primary",
  ): void {
    if (!this.inAR) {
      this.resonator.addImpact(x, y, normPitch, hexColor, this.arenaScale)
    }

    // Spike corresponding 3D equalizer column bars!
    const eqIdx = Math.min(this.eqLevels.length - 1, Math.floor(normPitch * this.eqLevels.length))
    this.eqLevels[eqIdx] = 1.0
    this.eqResting[eqIdx] = false
    if (eqIdx > 0) {
      this.eqLevels[eqIdx - 1] = Math.max(this.eqLevels[eqIdx - 1], 0.62)
      this.eqResting[eqIdx - 1] = false
    }
    if (eqIdx < this.eqLevels.length - 1) {
      this.eqLevels[eqIdx + 1] = Math.max(this.eqLevels[eqIdx + 1], 0.62)
      this.eqResting[eqIdx + 1] = false
    }

    const pal = this.getPalette(this.mood)

    // Spawn expanding 3D torus shockwave ring right at impact point
    if (this.shockwaves.length > 0) {
      const sw = this.shockwaves[this.shockwaveCursor % this.shockwaves.length]
      this.shockwaveCursor++
      sw.active = true
      sw.age = 0
      sw.duration = waveKind === "ring" ? 0.52 : 0.36
      sw.mesh.material = pal.shockwaves[waveKind] ?? pal.shockwaves.primary
      sw.mesh.position = [x, y, 0.08]
      sw.mesh.scale = 0.35
      sw.mesh.visible = true
    }

    if (this.burstPool.length > 0) {
      const b = this.burstPool[this.burstCursor % this.burstPool.length]
      this.burstCursor++
      b.position = [x, y, 0.08]
      b.spawn(PERF.burstSpawnCount)
    }

    if (this.flashLights.length > 0 && this.worldRoot) {
      const fIdx = this.burstCursor % this.flashLights.length
      const fl = this.flashLights[fIdx]
      if (!this.flashAttached[fIdx]) {
        this.worldRoot.add(fl)
        this.flashAttached[fIdx] = true
      }
      fl.position = [x, y, 0.85]
      fl.intensity = this.inAR ? 180 : 3200
      this.flashTimers[fIdx] = 1.0
    }
  }

  private spawnConstellationBeam(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    waveKind: "primary" | "secondary" | "accent" | "ring" | "well" = "primary",
    duration = 0.68,
  ): void {
    if (this.constellationBeams.length === 0) return
    const len = Math.hypot(x2 - x1, y2 - y1)
    if (len < 0.65) return
    const pal = this.getPalette(this.mood)
    const beam = this.constellationBeams[this.beamCursor % this.constellationBeams.length]
    this.beamCursor++
    beam.active = true
    beam.age = 0
    beam.duration = duration
    beam.length = len
    beam.mesh.material = waveKind === "ring" ? pal.shockwaves.ring : pal.beamPrimary
    beam.mesh.position = [(x1 + x2) * 0.5, (y1 + y2) * 0.5, -0.22]
    beam.mesh.eulerAngles = [0, 0, Math.atan2(y2 - y1, x2 - x1) * RAD2DEG]
    beam.mesh.scale = [len, 1.15, 1.15]
    beam.mesh.visible = true
  }

  getSupernovaProgress(): number {
    if (this.overdriveTimer > 0) {
      return Math.max(0, Math.min(1, this.overdriveTimer / 6.5))
    }
    return Math.max(0, Math.min(1, this.resonanceCharge))
  }

  private notifyResonanceIfChanged(): void {
    const progress = this.getSupernovaProgress()
    const bucket = Math.round(progress * PERF.resonanceBuckets)
    if (bucket !== this.lastNotifiedResonance) {
      this.lastNotifiedResonance = bucket
      if (this.callbacks.onResonanceChange) {
        this.callbacks.onResonanceChange(Math.round(progress * 100), this.overdriveTimer > 0)
      } else {
        this.callbacks.onStateChange?.()
      }
    }
  }

  private addResonance(amount: number): void {
    if (this.overdriveTimer > 0) return
    this.resonanceCharge = Math.min(1, this.resonanceCharge + amount)
    if (this.resonanceCharge >= 1) {
      this.resonanceCharge = 0
      this.overdriveTimer = 6.5
      this.lastNotifiedResonance = PERF.resonanceBuckets
      if (PERF.enableHaptics) device.vibrate("success")
      this.triggerVisualImpact(0, -0.15, 0.95, "#fde047", "ring")
      this.callbacks.onStateChange?.()
    } else {
      this.notifyResonanceIfChanged()
    }
  }

  private onSphereChainHit(
    sp: SphereSlot,
    hitX: number,
    hitY: number,
    waveKind: "primary" | "secondary" | "accent" | "ring" | "well",
  ): void {
    this.spawnConstellationBeam(sp.lastHitX, sp.lastHitY, hitX, hitY, waveKind, waveKind === "ring" ? 1.55 : 0.95)
    sp.lastHitX = hitX
    sp.lastHitY = hitY
    sp.bounces++
    this.addResonance(sp.bounces >= 2 ? 0.13 : 0.065)
    const pal = this.getPalette(this.mood)
    const tier = Math.min(pal.comboSpheres.length - 1, sp.bounces)
    sp.mesh.material = pal.comboSpheres[tier]
    const grow = 1 + Math.min(3, sp.bounces) * 0.08
    sp.mesh.scale = [grow, grow, grow]
  }

  step(rawDt: number): void {
    if (!this.activeScene || !this.worldRoot) return
    const dt = Math.min(0.033, Math.max(0.001, rawDt))
    this.timeAccum += dt
    if (this.introProgress < 1) {
      this.introProgress = Math.min(1, this.introProgress + dt * 0.9)
    }
    if (this.victoryOrbitTimer > 0) {
      this.victoryOrbitTimer = Math.max(0, this.victoryOrbitTimer - dt)
    }

    // Advance draining sphere slots back to free once trails finish aging out
    for (const slot of this.spherePool) {
      if (slot.state === "draining") {
        slot.drainTimer -= dt
        if (slot.drainTimer <= 0) {
          slot.state = "free"
          slot.drainTimer = 0
        }
      }
    }

    if (!this.paused) {
      soundEngine.tick(dt, this.emitter.bpm)
      let gx = 0
      let gy = BASE_GRAVITY_Y
      if (this.gyroEnabled && device.motion.enabled) {
        const mg = device.motion.gravity
        if (Math.abs(mg.x) + Math.abs(mg.y) + Math.abs(mg.z) > 0.01) {
          gx = Math.max(-4.8, Math.min(4.8, mg.x * 5.6))
          gy = Math.max(-7.2, Math.min(-1.6, -mg.y * 5.6))
        }
      }

      if (!this.isPlannedRule()) {
        const beatInterval = 60 / Math.max(40, this.emitter.bpm)
        this.spawnTimer -= dt
        if (this.spawnTimer <= 0) {
          this.spawnTimer = beatInterval
          this.beatPulse = 1.0
          const chordChanged = soundEngine.advanceBeat()
          this.spawnSphere()
          if (chordChanged && !this.inAR) {
            this.resonator.setChordIndex(soundEngine.getCurrentChordIndex())
          }
        }
        if (this.isPuzzleMode() && this.ringDecaySeconds > 0 && !this.levelSolved) {
          let decayed = false
          for (const vis of this.ringVisualList) {
            const target = vis.spec.targetHits ?? 3
            if (vis.hits > 0 && vis.hits < target && this.timeAccum - vis.lastHitAt >= this.ringDecaySeconds) {
              vis.hits = Math.max(0, vis.hits - 1)
              vis.lastHitAt = this.timeAccum
              this.updateRingSegments(vis)
              decayed = true
            }
          }
          if (decayed && this.callbacks.onRingProgressChange) {
            this.callbacks.onRingProgressChange(this.getRingProgressText())
          }
        }
      } else if (this.attemptPhase === "running") {
        if (this.shotsFired < this.shotBudget) {
          this.shotQueueTimer -= dt
          if (this.shotQueueTimer <= 0) {
            this.shotQueueTimer = 0.38
            this.beatPulse = 1.0
            const chordChanged = soundEngine.advanceBeat()
            this.spawnSphere()
            this.shotsFired++
            if (chordChanged && !this.inAR) {
              this.resonator.setChordIndex(soundEngine.getCurrentChordIndex())
            }
          }
        }
      } else if (this.relayRunning && !this.levelSolved && !this.isDraggingPiece) {
        this.relaunchTimer -= dt
        if (this.relaunchTimer <= 0) {
          this.fireSingleShot()
        }
      }

      this.stepSpheres(dt, gx, gy)

      if (this.isPlannedRule() && this.attemptPhase === "running" && !this.levelSolved) {
        if (this.activeRule === "keepalive" && this.activeSpheres.length > 0) {
          this.surviveElapsed += dt
          this.statusNotifyAccum += dt
          if (this.statusNotifyAccum >= 0.12) {
            this.statusNotifyAccum = 0
            this.callbacks.onRingProgressChange?.(this.getRingProgressText())
          }
          if (this.surviveElapsed >= this.surviveTarget) {
            this.checkHarmonyCompletion()
          }
        } else if (this.shotsFired >= this.shotBudget && this.activeSpheres.length === 0) {
          this.failAttempt(
            this.activeRule === "sequence"
              ? "Мимо — поправь углы и жми ПУСК"
              : "Мимо — сдвинь призмы и жми ПУСК",
          )
        }
      }
    }

    // Emitter halo + live beat ring breathing (skip idle writes!)
    if (this.emitterHalo) {
      this.emitterHalo.eulerAngles = [0, 0, this.timeAccum * 36]
    }
    if (this.emitterBeatRing) {
      if (this.beatPulse > 0.005) {
        this.beatPulse = Math.max(0, this.beatPulse - dt * 3.0)
        const show = this.beatPulse > 0.08
        if (show) {
          const bs = 1 + (1 - this.beatPulse) * 0.45
          this.emitterBeatRing.scale = [bs, bs, 1]
        }
        if (show !== this.beatRingWasVisible) {
          this.emitterBeatRing.visible = show
          this.beatRingWasVisible = show
        }
      } else if (this.beatRingWasVisible) {
        this.emitterBeatRing.visible = false
        this.beatRingWasVisible = false
      }
    }

    // Animate 3D impact shockwaves
    for (const sw of this.shockwaves) {
      if (!sw.active) continue
      sw.age += dt
      const t = sw.age / sw.duration
      if (t >= 1) {
        sw.active = false
        sw.mesh.visible = false
      } else {
        const eased = 1 - Math.pow(1 - t, 3)
        const xyScale = 0.35 + eased * 2.15
        const zScale = Math.max(0.05, 1 - t)
        sw.mesh.scale = [xyScale, xyScale, zScale]
      }
    }

    // Animate 3D luminous constellation beams fading cleanly in mid-air
    for (const bm of this.constellationBeams) {
      if (!bm.active) continue
      bm.age += dt
      const t = bm.age / bm.duration
      if (t >= 1) {
        bm.active = false
        bm.mesh.visible = false
      } else {
        const fade = Math.max(0.04, (1 - t) * (1 - t) * 1.45)
        bm.mesh.scale = [bm.length, fade, fade]
      }
    }

    // Overdrive timer & resonance decay
    const wasOverdrive = this.overdriveTimer > 0
    if (this.overdriveTimer > 0) {
      this.overdriveTimer = Math.max(0, this.overdriveTimer - dt)
      if (this.overdriveTimer === 0 && wasOverdrive) {
        this.lastNotifiedResonance = 0
        this.callbacks.onStateChange?.()
      } else {
        this.notifyResonanceIfChanged()
      }
    } else if (this.resonanceCharge > 0) {
      this.resonanceCharge = Math.max(0, this.resonanceCharge - dt * 0.055)
      this.notifyResonanceIfChanged()
    }
    const odRatio = Math.min(1, this.overdriveTimer / 1.5)
    for (const entry of this.portalTethers.values()) {
      const pulse = 0.85 + Math.sin(this.timeAccum * 4.4) * 0.25 + odRatio * 0.55
      entry.mesh.scale = [entry.len, pulse, pulse]
    }
    if (!this.inAR) {
      this.resonator.setOverdrive(odRatio)
      if (PERF.dynamicOverdriveBloom) {
        const targetBloom = Math.round((PERF.studioBloomIntensity + odRatio * 0.12) * 50) / 50
        if (targetBloom !== this.lastOverdriveBloom && this.activeScene) {
          this.lastOverdriveBloom = targetBloom
          this.activeScene.postProcessing.apply({ bloom: { intensity: targetBloom } })
        }
      }
    }

    if (this.astrolabeRings.length === 3) {
      const spinMult = 1 + odRatio * 1.4
      const beatLift = 1 + this.beatPulse * 0.025 + (this.victoryOrbitTimer > 0 ? 0.04 : 0) + odRatio * 0.035
      this.astrolabeRings[0].eulerAngles = [
        5 + Math.sin(this.timeAccum * 0.5) * 4,
        Math.cos(this.timeAccum * 0.4) * 5,
        this.timeAccum * 14 * spinMult,
      ]
      this.astrolabeRings[0].scale = beatLift
      this.astrolabeRings[1].eulerAngles = [
        -4 + Math.cos(this.timeAccum * 0.35) * 4,
        Math.sin(this.timeAccum * 0.3) * 4,
        -this.timeAccum * 9 * spinMult,
      ]
      this.astrolabeRings[1].scale = 1 + this.beatPulse * 0.015 + odRatio * 0.02
      this.astrolabeRings[2].eulerAngles = [
        3 * Math.sin(this.timeAccum * 0.25),
        -3 * Math.cos(this.timeAccum * 0.2),
        this.timeAccum * 5 * spinMult,
      ]
    }

    // Animate pooled Conductor Light Bridges (zero destroy/create!)
    for (let i = this.activeLightBridges.length - 1; i >= 0; i--) {
      const lb = this.activeLightBridges[i]
      lb.age += dt
      if (lb.pulse > 0.01) lb.pulse = Math.max(0, lb.pulse - dt * 4.5)
      if (lb.age >= lb.duration) {
        this.triggerVisualImpact(lb.x, lb.y, 0.7, "#7dd3fc", "primary")
        lb.active = false
        lb.root.visible = false
        this.activeLightBridges.splice(i, 1)
      } else {
        const remain = lb.duration - lb.age
        const fade = remain < 0.85 ? Math.max(0.08, remain / 0.85) : 1
        const pulseScale = 1 + lb.pulse * 0.24
        lb.mainMesh.scale = [lb.halfLen, fade * pulseScale, fade * pulseScale]
      }
    }

    // Animate contraption pulses, astrolabe tori, portals, ring satellites & diamond splitters
    for (const vis of this.pieceVisualList) {
      if (vis.pulse > 0.005) {
        vis.pulse = Math.max(0, vis.pulse - dt * 4.2)
        if (vis.pulse <= 0.005) {
          vis.pulse = 0
          vis.mainMesh.scale = vis.baseScale
        } else {
          const f = 1 + vis.pulse * 0.2
          vis.mainMesh.scale = [vis.baseScale[0] * f, vis.baseScale[1] * f, vis.baseScale[2] * f]
        }
      }
      if (vis.orbitalA && vis.orbitalB) {
        vis.orbitalA.eulerAngles = [58, this.timeAccum * 95, this.timeAccum * 40]
        vis.orbitalB.eulerAngles = [-54, -this.timeAccum * 75, this.timeAccum * 110]
      } else if (vis.orbitalA && vis.spec.kind === "portal") {
        const dir = vis.spec.portalRole === "out" ? -1 : 1
        vis.orbitalA.eulerAngles = [22 * Math.sin(this.timeAccum * 1.8), 22 * Math.cos(this.timeAccum * 1.5), this.timeAccum * 145 * dir]
      }
      if (vis.ringSatellite) {
        const target = vis.spec.targetHits ?? 4
        const charge = this.mode === "sandbox" ? 1 : Math.min(1, vis.hits / target)
        const spinSpeed = 55 + charge * 195
        const curZ = (this.timeAccum * spinSpeed) % 360
        vis.ringSatellite.eulerAngles = [Math.sin(this.timeAccum * 1.4) * 16, Math.cos(this.timeAccum * 1.1) * 14, curZ]
      }
      if (vis.spec.kind === "splitter") {
        vis.mainMesh.eulerAngles = [24, this.timeAccum * 82, 12]
      }
    }

    // Animate 3D audio-reactive equalizer crystal pips (skip idle bridge writes!)
    for (let i = 0; i < this.eqLevels.length; i++) {
      if (this.eqResting[i]) continue
      const nextLvl = Math.max(0.16, this.eqLevels[i] * Math.pow(0.14, dt))
      this.eqLevels[i] = nextLvl
      const scX = 0.75 + nextLvl * 1.45
      const scY = 0.75 + nextLvl * 0.75
      if (this.eqBarsL[i]) this.eqBarsL[i].scale = [scX, scY, 1]
      if (this.eqBarsR[i]) this.eqBarsR[i].scale = [scX, scY, 1]
      if (nextLvl <= 0.161) this.eqResting[i] = true
    }

    for (const sh of this.floatingShards) {
      const bob = Math.sin(this.timeAccum * sh.speed + sh.phase) * 0.32
      sh.mesh.position = [sh.basePos[0], sh.basePos[1] + bob, sh.basePos[2]]
      sh.mesh.eulerAngles = [this.timeAccum * 12 + sh.phase * 25, this.timeAccum * 24, sh.phase * 15]
    }

    this.updateGuideVisibility()

    const maxFlash = this.inAR ? 180 : 3200
    for (let i = 0; i < this.flashLights.length; i++) {
      if (this.flashTimers[i] > 0) {
        this.flashTimers[i] = Math.max(0, this.flashTimers[i] - dt * 6.5)
        if (this.flashTimers[i] <= 0) {
          this.flashLights[i].intensity = 0
          if (this.flashAttached[i]) {
            this.flashLights[i].setParent(null)
            this.flashAttached[i] = false
          }
        } else {
          this.flashLights[i].intensity = this.flashTimers[i] * maxFlash
        }
      }
    }

    if (!this.inAR) {
      this.resonator.step(dt)
      this.updateCameraFrame(dt)
    }
  }

  private stepSpheres(dt: number, gx: number, gy: number): void {
    const theme = MOOD_THEMES[this.mood]
    const bounds = this.arenaBounds
    const s = this.inAR ? AR_SCALE : 1
    const now = this.timeAccum
    const spawnedTwins = this.spawnedTwinsScratch
    spawnedTwins.length = 0
    let keepaliveDropped = false

    for (let i = this.activeSpheres.length - 1; i >= 0; i--) {
      const sp = this.activeSpheres[i]
      sp.age += dt

      // Enable trail 1 tick after positioning/teleporting so ribbon never streaks across the screen
      if (sp.justSpawned) {
        sp.justSpawned = false
        sp.trail.emitting = true
        if (sp.wake) sp.wake.rateOverDistance = PERF.wakeRateOverDist / s
      }

      let sx = sp.x
      let sy = sp.y
      let vx = sp.vx + gx * dt
      let vy = sp.vy + gy * dt

      for (const vis of this.wellVisualList) {
        const dx = vis.spec.x - sx
        const dy = vis.spec.y - sy
        const dSq = dx * dx + dy * dy
        const maxR = 2.65 * (vis.spec.size ?? 1)
        if (dSq < maxR * maxR && dSq > 0.04) {
          const dist = Math.sqrt(dSq)
          const pull = (10.5 / Math.max(0.38, dSq)) * dt
          const swirl = (1.6 / Math.max(0.55, dist)) * dt
          vx += (dx / dist) * pull - (dy / dist) * swirl
          vy += (dy / dist) * pull + (dx / dist) * swirl

          if (dist < 0.72 && (sp.hitUntil.get(vis.spec.id) ?? 0) <= now) {
            sp.hitUntil.set(vis.spec.id, now + 0.45)
            vis.pulse = 0.85
            const np = soundEngine.playImpact(
              "well",
              [sx, sy, 0],
              Math.hypot(vx, vy),
              vis.spec.noteIndex,
              this.inAR,
              this.getArWorldPos(vis.spec.x, vis.spec.y),
            )
            this.triggerVisualImpact(vis.spec.x, vis.spec.y, np, "#a855f7", "well")
            this.onSphereChainHit(sp, vis.spec.x, vis.spec.y, "well")
            this.totalImpacts++
          }
        }
      }

      sx += vx * dt
      sy += vy * dt

      if (sx < -bounds.halfW) {
        sx = -bounds.halfW
        vx = Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex, "primary")
      } else if (sx > bounds.halfW) {
        sx = bounds.halfW
        vx = -Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex, "primary")
      }

      if (sy > bounds.topY) {
        sy = bounds.topY
        vy = -Math.abs(vy) * 0.82
      }

      for (const vis of this.pieceVisualList) {
        const p = vis.spec
        if (p.kind === "well") continue
        if ((sp.hitUntil.get(p.id) ?? 0) > now) continue

        const size = p.size ?? 1.0
        if (p.kind === "prism" || p.kind === "wall") {
          const hx = (p.kind === "wall" ? 0.95 : 0.82) * size
          const hy = p.kind === "wall" ? 0.13 : 0.105
          const rad = p.angle * DEG2RAD
          const cos = Math.cos(-rad)
          const sin = Math.sin(-rad)
          const relX = sx - p.x
          const relY = sy - p.y
          const lx = relX * cos - relY * sin
          const ly = relX * sin + relY * cos

          const cx = Math.max(-hx, Math.min(hx, lx))
          const cy = Math.max(-hy, Math.min(hy, ly))
          const dx = lx - cx
          const dy = ly - cy
          const dSq = dx * dx + dy * dy

          if (dSq < SPHERE_RADIUS * SPHERE_RADIUS) {
            let lnx = 0
            let lny = 1
            const dist = Math.sqrt(dSq)
            if (dist > 0.0001) {
              lnx = dx / dist
              lny = dy / dist
            } else {
              const penX = hx - Math.abs(lx)
              const penY = hy - Math.abs(ly)
              if (penX < penY) lnx = lx >= 0 ? 1 : -1
              else lny = ly >= 0 ? 1 : -1
            }

            const cosW = Math.cos(rad)
            const sinW = Math.sin(rad)
            const wnx = lnx * cosW - lny * sinW
            const wny = lnx * sinW + lny * cosW

            const push = SPHERE_RADIUS - dist + 0.02
            sx += wnx * push
            sy += wny * push

            const vn = vx * wnx + vy * wny
            if (vn < 0) {
              const bounce = p.kind === "wall" ? 0.78 : PRISM_BOUNCE
              vx = (vx - 2 * vn * wnx) * bounce
              vy = (vy - 2 * vn * wny) * bounce
              const spd = Math.hypot(vx, vy)
              if (p.kind === "prism" && spd < 3.4) {
                const boost = 3.4 / Math.max(0.1, spd)
                vx *= boost
                vy *= boost
              }
            }

            sp.hitUntil.set(p.id, now + 0.085)
            vis.pulse = 1.0
            const np = soundEngine.playImpact(p.kind, [sx, sy, 0], Math.hypot(vx, vy), p.noteIndex, this.inAR, this.getArWorldPos(sx, sy))
            this.triggerVisualImpact(sx, sy, np, p.kind === "wall" ? "#64748b" : theme.primaryHex, "primary")
            if (p.kind === "prism") this.onSphereChainHit(sp, sx, sy, "primary")
            this.totalImpacts++
          }
        } else if (p.kind === "bumper") {
          const rb = 0.42 * size + SPHERE_RADIUS
          const dx = sx - p.x
          const dy = sy - p.y
          const dSq = dx * dx + dy * dy
          if (dSq < rb * rb) {
            const dist = Math.max(0.001, Math.sqrt(dSq))
            const nx = dx / dist
            const ny = dy / dist
            sx = p.x + nx * (rb + 0.02)
            sy = p.y + ny * (rb + 0.02)

            const vn = vx * nx + vy * ny
            if (vn < 0) {
              vx -= 2 * vn * nx
              vy -= 2 * vn * ny
            }
            const curSpd = Math.max(0.2, Math.hypot(vx, vy))
            const targetSpd = Math.min(9.4, Math.max(7.2, curSpd * 1.32))
            vx = (vx / curSpd) * targetSpd
            vy = (vy / curSpd) * targetSpd

            sp.hitUntil.set(p.id, now + 0.11)
            vis.pulse = 1.25
            const np = soundEngine.playImpact("bumper", [sx, sy, 0], targetSpd, p.noteIndex, this.inAR, this.getArWorldPos(sx, sy))
            this.triggerVisualImpact(sx, sy, np, theme.secondaryHex, "secondary")
            this.onSphereChainHit(sp, sx, sy, "secondary")
            this.totalImpacts++
          }
        } else if (p.kind === "splitter") {
          const rs = 0.36 * size + SPHERE_RADIUS
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rs * rs) {
            sp.hitUntil.set(p.id, now + 0.38)
            vis.pulse = 1.2
            const rad = p.angle * DEG2RAD
            const cos = Math.cos(rad)
            const sin = Math.sin(rad)
            const outSpdX = 2.65
            const outSpdY = 2.05

            vx = -outSpdX * cos - outSpdY * sin
            vy = -outSpdX * sin + outSpdY * cos
            sx = p.x + vx * 0.05
            sy = p.y + vy * 0.05

            if (sp.splitGen < 2) {
              const rvx = outSpdX * cos - outSpdY * sin
              const rvy = outSpdX * sin + outSpdY * cos
              spawnedTwins.push({
                x: p.x + rvx * 0.05,
                y: p.y + rvy * 0.05,
                vx: rvx,
                vy: rvy,
              })
            }
            const np = soundEngine.playImpact("splitter", [p.x, p.y, 0], 6.8, p.noteIndex, this.inAR, this.getArWorldPos(p.x, p.y))
            this.triggerVisualImpact(p.x, p.y, np, theme.accentHex, "accent")
            this.onSphereChainHit(sp, p.x, p.y, "accent")
            this.totalImpacts++
          }
        } else if (p.kind === "portal" && p.pairId) {
          const rp = 0.48 * size
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rp * rp) {
            const partnerVis = this.pieceVisuals.get(p.pairId)
            if (partnerVis) {
              const partner = partnerVis.spec
              sp.hitUntil.set(p.id, now + 0.5)
              sp.hitUntil.set(partner.id, now + 0.5)
              vis.pulse = 1.35
              partnerVis.pulse = 1.35
              const spd = Math.max(4.6, Math.min(9.0, Math.hypot(vx, vy) * 1.06))
              const outRad = partner.angle * DEG2RAD
              vx = Math.cos(outRad) * spd
              vy = Math.sin(outRad) * spd
              sx = partner.x + Math.cos(outRad) * 0.46
              sy = partner.y + Math.sin(outRad) * 0.46
              // Pause trail across the warp jump (golden portal beam spans the jump cleanly!)
              sp.trail.emitting = false
              sp.justSpawned = true
              const np = soundEngine.playImpact("portal", [partner.x, partner.y, 0], spd, p.noteIndex, this.inAR, this.getArWorldPos(partner.x, partner.y))
              this.triggerVisualImpact(p.x, p.y, np, "#22d3ee", "primary")
              this.triggerVisualImpact(partner.x, partner.y, np, "#f59e0b", "accent")
              this.spawnConstellationBeam(p.x, p.y, partner.x, partner.y, "ring", 1.15)
              sp.lastHitX = partner.x
              sp.lastHitY = partner.y
              sp.bounces++
              this.addResonance(0.14)
              this.totalImpacts++
            }
          }
        } else if (p.kind === "ring") {
          const rr = 0.58 * size
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rr * rr) {
            sp.hitUntil.set(p.id, now + 0.45)
            if (this.isPuzzleMode() && this.activeRule === "sequence") {
              const expected = this.ringVisualList[this.sequenceIndex]
              if (expected && expected.spec.id === p.id) {
                vis.pulse = 1.25
                vis.hits++
                vis.lastHitAt = now
                this.sequenceIndex++
                this.updateRingSegments(vis)
                this.refreshSequenceVisuals()
                const np = soundEngine.playImpact("ring", [p.x, p.y, 0], Math.hypot(vx, vy), p.noteIndex, this.inAR, this.getArWorldPos(p.x, p.y))
                this.triggerVisualImpact(p.x, p.y, np, theme.ringHex, "ring")
                this.onSphereChainHit(sp, p.x, p.y, "ring")
                this.totalImpacts++
                this.checkHarmonyCompletion()
              } else if (vis.hits === 0) {
                vis.pulse = 0.65
                const np = soundEngine.playImpact("wall", [p.x, p.y, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(p.x, p.y))
                this.triggerVisualImpact(p.x, p.y, np, "#94a3b8", "primary")
              }
            } else {
              vis.pulse = 1.25
              vis.hits++
              vis.lastHitAt = now
              this.updateRingSegments(vis)
              const np = soundEngine.playImpact("ring", [p.x, p.y, 0], Math.hypot(vx, vy), p.noteIndex, this.inAR, this.getArWorldPos(p.x, p.y))
              this.triggerVisualImpact(p.x, p.y, np, theme.ringHex, "ring")
              this.onSphereChainHit(sp, p.x, p.y, "ring")
              this.totalImpacts++
              this.checkHarmonyCompletion()
            }
          }
        }
      }

      // Conductor Mode: collide spheres crisply with pooled ephemeral Light Bridges!
      for (const lb of this.activeLightBridges) {
        if ((sp.hitUntil.get(lb.id) ?? 0) > now) continue
        const hx = lb.halfLen
        const hy = 0.09
        const rad = lb.angle * DEG2RAD
        const cos = Math.cos(-rad)
        const sin = Math.sin(-rad)
        const relX = sx - lb.x
        const relY = sy - lb.y
        const lx = relX * cos - relY * sin
        const ly = relX * sin + relY * cos
        const cx = Math.max(-hx, Math.min(hx, lx))
        const cy = Math.max(-hy, Math.min(hy, ly))
        const dx = lx - cx
        const dy = ly - cy
        const dSq = dx * dx + dy * dy
        if (dSq < SPHERE_RADIUS * SPHERE_RADIUS) {
          const dist = Math.sqrt(dSq)
          const lnx = dist > 0.0001 ? dx / dist : 0
          const lny = dist > 0.0001 ? dy / dist : 1
          const cw = Math.cos(rad)
          const sw = Math.sin(rad)
          const wnx = lnx * cw - lny * sw
          const wny = lnx * sw + lny * cw
          sx += wnx * (SPHERE_RADIUS - dist + 0.02)
          sy += wny * (SPHERE_RADIUS - dist + 0.02)
          const vn = vx * wnx + vy * wny
          if (vn < 0) {
            vx = (vx - 2 * vn * wnx) * 1.02
            vy = (vy - 2 * vn * wny) * 1.02
            const spd = Math.hypot(vx, vy)
            if (spd < 3.9) {
              vx *= 3.9 / Math.max(0.1, spd)
              vy *= 3.9 / Math.max(0.1, spd)
            }
          }
          sp.hitUntil.set(lb.id, now + 0.09)
          lb.pulse = 1.15
          const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
          this.triggerVisualImpact(sx, sy, np, "#7dd3fc", "primary")
          this.onSphereChainHit(sp, sx, sy, "primary")
          this.addResonance(0.12)
          this.totalImpacts++
        }
      }

      const totalSpd = Math.hypot(vx, vy)
      if (totalSpd > MAX_SPHERE_SPEED) {
        vx = (vx / totalSpd) * MAX_SPHERE_SPEED
        vy = (vy / totalSpd) * MAX_SPHERE_SPEED
      }

      const fellOut = sy < bounds.floorKillY
      if (fellOut || (this.activeRule !== "keepalive" && sp.age > 14)) {
        this.retireSphereSlot(sp)
        this.activeSpheres.splice(i, 1)
        if (fellOut && this.isPuzzleMode() && this.activeRule === "keepalive" && this.attemptPhase === "running" && !this.levelSolved) {
          keepaliveDropped = true
        }
        continue
      }

      sp.x = sx
      sp.y = sy
      sp.vx = vx
      sp.vy = vy
      sp.root.position = [sx, sy, 0]
    }

    if (keepaliveDropped) {
      this.failAttempt("Сфера упала — дострой петлю и жми ПУСК")
      return
    }

    for (const tw of spawnedTwins) {
      const twin = this.spawnSphere(tw.x, tw.y, tw.vx, tw.vy, 1)
      if (twin) {
        for (const p of this.pieces) {
          if (p.kind === "splitter") twin.hitUntil.set(p.id, now + 0.35)
        }
      }
    }
  }

  private updateRingSegments(vis: PieceVisual): void {
    const segs = vis.ringSegments
    if (!segs || !vis.ringLitMat || !vis.ringDimMat) return
    const target = vis.spec.targetHits ?? 1
    const ratio = this.mode === "sandbox" ? 1 : Math.min(1, vis.hits / target)
    const litCount = Math.round(ratio * segs.length)
    for (let i = 0; i < segs.length; i++) {
      segs[i].material = i < litCount ? vis.ringLitMat : vis.ringDimMat
    }
    if (ratio >= 1) {
      vis.mainMesh.material = vis.glowMat
    } else if (vis.ringCoreMat) {
      vis.mainMesh.material = vis.ringCoreMat
    }
  }

  private checkHarmonyCompletion(): void {
    if (!this.isPuzzleMode() || this.levelSolved) return
    const rings = this.ringVisualList
    const allRingsHit = rings.length === 0 || rings.every((r) => r.hits >= (r.spec.targetHits ?? 1))

    let solvedNow = false
    if (this.activeRule === "keepalive") {
      solvedNow = this.surviveElapsed >= this.surviveTarget && allRingsHit
    } else if (this.activeRule === "sequence") {
      solvedNow = rings.length > 0 && this.sequenceIndex >= rings.length
    } else {
      solvedNow = rings.length > 0 && allRingsHit
    }

    if (!solvedNow) {
      if (this.callbacks.onRingProgressChange) {
        this.callbacks.onRingProgressChange(this.getRingProgressText())
      } else {
        this.callbacks.onStateChange?.()
      }
      return
    }

    this.levelSolved = true
    this.attemptPhase = "solved"
    this.relayRunning = false
    this.relaunchTimer = 0
    this.victoryOrbitTimer = 1.6
    if (this.mode === "harmony") {
      if (!this.solvedLevels.has(this.levelIndex)) {
        this.solvedLevels.add(this.levelIndex)
        localStorage.setItem(STORAGE_SOLVED_KEY, JSON.stringify([...this.solvedLevels]))
      }
      if (this.levelIndex + 1 > this.unlockedLevel && this.levelIndex + 1 < HARMONY_LEVELS.length) {
        this.unlockedLevel = this.levelIndex + 1
        localStorage.setItem(STORAGE_LEVEL_KEY, String(this.unlockedLevel))
      }
    }
    soundEngine.playVictory()
    for (let idx = 0; idx < rings.length; idx++) {
      const r = rings[idx]
      this.triggerVisualImpact(r.spec.x, r.spec.y, 0.95, "#e8c56b", "ring")
      const prev = idx === 0 ? { x: this.emitter.x, y: this.emitter.y } : rings[idx - 1].spec
      this.spawnConstellationBeam(prev.x, prev.y, r.spec.x, r.spec.y, "ring", 2.4)
    }
    console.log(
      this.mode === "generator"
        ? `AETHER:solved=gen:${this.activeRule}:${this.genSeed}`
        : `AETHER:solved=${this.levelIndex + 1}`,
    )
    this.callbacks.onStateChange?.()
    this.callbacks.onLevelComplete?.({
      mode: this.mode,
      levelIndex: this.levelIndex,
      title: this.activeTitle,
      rule: this.activeRule,
      attempts: Math.max(1, this.attemptCount),
      isFinal: this.mode === "harmony" && this.levelIndex >= HARMONY_LEVELS.length - 1,
    })
  }

  getRingProgressText(): string {
    const rings = this.ringVisualList
    const awake = rings.filter((r) => r.hits >= (r.spec.targetHits ?? 1)).length
    if (this.activeRule === "keepalive") {
      const cur = Math.min(this.surviveTarget, this.surviveElapsed).toFixed(1)
      const ringSuffix = rings.length > 0 ? ` · ${awake}/${rings.length}` : ""
      return `${cur} / ${this.surviveTarget} с${ringSuffix}`
    }
    if (this.activeRule === "sequence") {
      return `Порядок ${this.sequenceIndex}/${rings.length}`
    }
    if (this.activeRule === "oneshot") {
      if (this.attemptPhase === "plan") {
        return `${this.shotBudget} сфера · ${rings.length} ${rings.length === 1 ? "кольцо" : rings.length < 5 ? "кольца" : "колец"}`
      }
      return `Кольца ${awake}/${rings.length}`
    }
    if (rings.length === 1) {
      const r = rings[0]
      const target = r.spec.targetHits ?? 3
      return `Поток ${Math.min(target, r.hits)}/${target}`
    }
    return rings.length > 0 ? `Кольца ${awake}/${rings.length}` : ""
  }

  private updateCameraFrame(dt: number): void {
    if (!this.activeScene) return
    const cam = this.activeScene.camera
    const aspect = this.cachedAspect

    const scale = this.arenaScale
    const unitDist =
      aspect < 0.65
        ? 6.72 / Math.max(0.38, aspect)
        : aspect > 1.2
          ? 14.4
          : 11.2
    const overviewDist = Math.min(38.0, Math.max(10.6, unitDist * scale))
    // Close-up scrollable mode stays at full comfortable ~1.12x piece scale even inside a 2.0x cathedral!
    const closeDist = Math.min(overviewDist, Math.max(10.6, unitDist * 1.12))
    const targetDist = this.cameraZoomed ? closeDist : overviewDist

    if (dt <= 0) {
      this.curCamDist = targetDist
    } else {
      this.curCamDist += (targetDist - this.curCamDist) * Math.min(1, dt * 7.5)
    }
    const dist = this.curCamDist

    if (this.concertMode) {
      const swayA = Math.sin(this.timeAccum * 0.44) * 0.44
      const swayB = Math.cos(this.timeAccum * 0.28) * 0.2
      const cx = Math.sin(swayA) * (overviewDist * 0.9)
      const cz = Math.cos(swayA) * (overviewDist * 0.9)
      const cy = 0.25 + swayB * 2.2
      cam.position = [cx, cy, cz]
      cam.lookAt([0, -0.15 * scale, 0])
      return
    }

    const lim = this.getPanLimits()

    if (this.manualPanLockTimer > 0 && !this.isUserPanning) {
      this.manualPanLockTimer = Math.max(0, this.manualPanLockTimer - dt)
    }

    // Edge auto-pan while carrying a piece across a giant zoomed-in hall!
    if (this.isDraggingPiece && this.cameraZoomed && lim.maxX > 0.05 && this.dragEdgeScreenX >= 0) {
      const w = device.width || 360
      const h = device.height || 780
      const panSpeed = 5.4 * dt
      if (this.dragEdgeScreenX < 44) this.targetPanX -= panSpeed
      else if (this.dragEdgeScreenX > w - 44) this.targetPanX += panSpeed
      if (this.dragEdgeScreenY < 135) this.targetPanY += panSpeed
      else if (this.dragEdgeScreenY > h - 165) this.targetPanY -= panSpeed
    } else if (!this.isUserPanning && this.cameraZoomed && (Math.abs(this.panVelX) > 0.02 || Math.abs(this.panVelY) > 0.02)) {
      // Silky native inertial scroll glide after releasing a background pan
      this.targetPanX += this.panVelX * dt
      this.targetPanY += this.panVelY * dt
      const damp = Math.exp(-6.5 * dt)
      this.panVelX *= damp
      this.panVelY *= damp
    } else if (
      this.cameraZoomed &&
      lim.maxX > 0.05 &&
      !this.isUserPanning &&
      !this.isDraggingPiece &&
      this.manualPanLockTimer <= 0 &&
      this.isPlannedRule() &&
      this.attemptPhase === "running" &&
      this.activeSpheres.length > 0
    ) {
      // Smoothly track the active sphere across the giant cathedral!
      const lead = this.activeSpheres[0]
      this.targetPanX += (lead.x * 0.72 - this.targetPanX) * Math.min(1, dt * 4.5)
      this.targetPanY += (lead.y * 0.72 - this.targetPanY) * Math.min(1, dt * 4.5)
    }

    this.targetPanX = Math.max(-lim.maxX, Math.min(lim.maxX, this.targetPanX))
    this.targetPanY = Math.max(-lim.maxY, Math.min(lim.maxY, this.targetPanY))

    this.camOrbitX += (this.targetOrbitX - this.camOrbitX) * Math.min(1, dt * 8)
    this.camOrbitY += (this.targetOrbitY - this.camOrbitY) * Math.min(1, dt * 8)
    const panSmooth = this.isUserPanning ? 26 : 10
    this.camPanX += (this.targetPanX - this.camPanX) * Math.min(1, dt * panSmooth)
    this.camPanY += (this.targetPanY - this.camPanY) * Math.min(1, dt * panSmooth)

    const introEase = 1 - Math.pow(1 - this.introProgress, 3)
    const introOffX = (1 - introEase) * 2.8
    const introOffY = (1 - introEase) * 1.6
    const introOffZ = (1 - introEase) * 1.8

    const vicX = this.victoryOrbitTimer > 0 ? Math.sin(this.victoryOrbitTimer * 4.0) * 1.6 * (this.victoryOrbitTimer / 1.6) : 0
    const idleX = this.cameraZoomed ? 0 : Math.sin(this.timeAccum * 0.48) * 0.2
    const idleY = this.cameraZoomed ? 0 : Math.cos(this.timeAccum * 0.36) * 0.12

    const lookX = this.camPanX
    const lookY = -0.18 * scale + this.camPanY

    cam.position = [
      lookX + this.camOrbitX * 2.5 + idleX + introOffX + vicX,
      lookY + 0.12 + this.camOrbitY * 1.8 + idleY + introOffY,
      dist + introOffZ,
    ]
    cam.lookAt([lookX, lookY, 0])
  }

  private screenToWorldXY(scene: Scene, clientX: number, clientY: number): [number, number] | null {
    const ray = scene.camera.getRay(clientX, clientY)
    if (Math.abs(ray.dir.z) < 0.0001) return null
    const t = -ray.origin.z / ray.dir.z
    if (t <= 0) return null
    return [ray.origin.x + ray.dir.x * t, ray.origin.y + ray.dir.y * t]
  }

  private bindSceneTouch(scene: Scene): void {
    if (this.inAR) return

    const handler = (ev: TouchStartEvent<Node | null>) => {
      soundEngine.unlockAudio()

      const pt = this.screenToWorldXY(scene, ev.clientX, ev.clientY)
      if (!pt) return
      const [wx, wy] = pt

      const grabScale = this.cameraZoomed ? 1.05 : Math.sqrt(this.arenaScale)
      const bounds = this.arenaBounds

      // 1. Direct Rotate Handle on selected prism/splitter/portal
      if (this.selectedPieceId) {
        const selVis = this.pieceVisuals.get(this.selectedPieceId)
        if (selVis && selVis.rotateHandle && selVis.rotateHandle.visible && !selVis.spec.locked) {
          const offset = selVis.spec.kind === "prism" ? 0.82 * (selVis.spec.size ?? 1) + 0.34 : 0.68 * (selVis.spec.size ?? 1)
          const rad = selVis.spec.angle * DEG2RAD
          const hx = selVis.spec.x + Math.cos(rad) * offset
          const hy = selVis.spec.y + Math.sin(rad) * offset
          if (Math.hypot(wx - hx, wy - hy) < 0.54 * grabScale) {
            this.onPieceEditDuringPlanned(true)
            let lastStep = Math.round(selVis.spec.angle / 10)
            let lastPreviewAt = 0
            ev.track({
              onMove: (m) => {
                const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
                if (!mpt) return
                const deg = Math.round(Math.atan2(mpt[1] - selVis.spec.y, mpt[0] - selVis.spec.x) * RAD2DEG)
                selVis.spec.angle = deg
                selVis.root.eulerAngles = [0, 0, deg]
                const now = Time.unscaledNow
                if (now - lastPreviewAt >= PERF.dragPreviewInterval) {
                  lastPreviewAt = now
                  this.updatePreviewDots()
                }
                const step = Math.round(deg / 10)
                if (step !== lastStep) {
                  lastStep = step
                  soundEngine.playUiTick()
                }
                if (this.callbacks.onSelectedAngleChange) {
                  this.callbacks.onSelectedAngleChange(selVis.spec.kind, deg)
                } else {
                  this.callbacks.onStateChange?.()
                }
              },
              onEnd: () => {
                this.updatePreviewDots()
                this.onPieceDragFinished()
              },
              onCancel: () => {
                this.onPieceDragFinished()
              },
            })
            return
          }
        }
      }

      // 2. Sandbox Emitter drag-to-move / tap-to-aim
      if (this.mode === "sandbox") {
        const edx = wx - this.emitter.x
        const edy = wy - this.emitter.y
        if (edx * edx + edy * edy < (0.56 * grabScale) ** 2) {
          this.selectedPieceId = null
          this.refreshSelectionRings()
          this.callbacks.onStateChange?.()
          let dragMoved = 0
          let prevX = ev.clientX
          let prevY = ev.clientY
          let lastPreviewAt = 0
          ev.track({
            onMove: (m) => {
              dragMoved += Math.hypot(m.clientX - prevX, m.clientY - prevY)
              prevX = m.clientX
              prevY = m.clientY
              const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
              if (!mpt) return
              this.emitter.x = Math.max(-(bounds.halfW - 0.42), Math.min(bounds.halfW - 0.42, mpt[0]))
              this.emitter.y = Math.max(0.8, Math.min(bounds.topY - 0.22, mpt[1]))
              if (this.emitterNode) {
                this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
              }
              const now = Time.unscaledNow
              if (now - lastPreviewAt >= PERF.dragPreviewInterval) {
                lastPreviewAt = now
                this.updatePreviewDots()
              }
            },
            onEnd: () => {
              if (dragMoved < 10) {
                const angles = [-108, -90, -72]
                const nextA = angles.find((a) => a > this.emitter.angle) ?? angles[0]
                this.emitter.angle = nextA
                if (this.emitterNozzle) this.emitterNozzle.eulerAngles = [0, 0, nextA]
                soundEngine.playUiTick()
              }
              this.updatePreviewDots()
            },
          })
          return
        }
      }

      // 3. Pick closest unlocked piece (full-bar segment distance for prisms so outer tips grab effortlessly!)
      let picked: PieceVisual | null = null
      let bestDist = Math.min(1.22, 0.82 * grabScale)
      for (const vis of this.pieceVisualList) {
        if (vis.spec.locked) continue
        let d: number
        if (vis.spec.kind === "prism") {
          const rad = -vis.spec.angle * DEG2RAD
          const rx = wx - vis.spec.x
          const ry = wy - vis.spec.y
          const lx = rx * Math.cos(rad) - ry * Math.sin(rad)
          const ly = rx * Math.sin(rad) + ry * Math.cos(rad)
          const hx = 0.85 * (vis.spec.size ?? 1.0)
          const clampedX = Math.max(-hx, Math.min(hx, lx))
          d = Math.hypot(lx - clampedX, ly)
        } else {
          d = Math.hypot(wx - vis.spec.x, wy - vis.spec.y)
        }
        if (d < bestDist) {
          bestDist = d
          picked = vis
        }
      }

      if (picked) {
        this.onPieceEditDuringPlanned(true)
        const targetVis = picked
        const grabOffsetX = targetVis.spec.x - wx
        const grabOffsetY = targetVis.spec.y - wy
        this.selectedPieceId = targetVis.spec.id
        targetVis.pulse = 0.72
        this.refreshSelectionRings()
        soundEngine.playUiTick()
        this.callbacks.onStateChange?.()

        const minX = -(bounds.halfW - 0.34)
        const maxX = bounds.halfW - 0.34
        const minY = bounds.bottomY + 0.65
        const maxY = bounds.topY - 0.65
        let lastPreviewAt = 0
        ev.track({
          onMove: (m) => {
            this.dragEdgeScreenX = m.clientX
            this.dragEdgeScreenY = m.clientY
            const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
            if (!mpt) return
            const nx = Math.max(minX, Math.min(maxX, mpt[0] + grabOffsetX))
            const ny = Math.max(minY, Math.min(maxY, mpt[1] + grabOffsetY))
            targetVis.spec.x = nx
            targetVis.spec.y = ny
            targetVis.root.position = [nx, ny, 0]
            if (targetVis.spec.kind === "portal") {
              this.updateSinglePortalTether(targetVis.spec)
            }
            const now = Time.unscaledNow
            if (now - lastPreviewAt >= PERF.dragPreviewInterval) {
              lastPreviewAt = now
              this.updatePreviewDots()
            }
          },
          onEnd: () => {
            this.updatePreviewDots()
            this.onPieceDragFinished()
          },
          onCancel: () => {
            this.onPieceDragFinished()
          },
        })
        return
      }

      // 4. Empty space: 1:1 fingertip scrolling with momentum on large halls; subtle orbit on 1x; Sandbox tap/swipe
      let movedDist = 0
      let prevX = ev.clientX
      let prevY = ev.clientY
      let prevMoveTime = Time.unscaledNow
      let endWx = wx
      let endWy = wy
      const startTime = Time.unscaledNow
      const lim = this.getPanLimits()
      const canScrollHall = this.cameraZoomed && !this.conductorMode && (lim.maxX > 0.05 || lim.maxY > 0.05)

      if (canScrollHall) {
        this.isUserPanning = true
        this.panVelX = 0
        this.panVelY = 0
      }

      if (this.selectedPieceId !== null) {
        this.selectedPieceId = null
        this.refreshSelectionRings()
        this.callbacks.onStateChange?.()
      }

      const relaxOrbit = () => {
        this.isUserPanning = false
        this.targetOrbitX *= 0.25
        this.targetOrbitY *= 0.25
      }

      ev.track({
        onMove: (m) => {
          const dx = m.clientX - prevX
          const dy = m.clientY - prevY
          const now = Time.unscaledNow
          const segDt = Math.max(0.008, now - prevMoveTime)
          prevMoveTime = now
          movedDist += Math.hypot(dx, dy)

          if (canScrollHall) {
            // Exact 1:1 world-plane delta under fingertip (world sticks to your thumb like Google Maps!)
            const p0 = this.screenToWorldXY(scene, prevX, prevY)
            const p1 = this.screenToWorldXY(scene, m.clientX, m.clientY)
            if (p0 && p1) {
              const dWx = p0[0] - p1[0]
              const dWy = p0[1] - p1[1]
              this.targetPanX = Math.max(-lim.maxX, Math.min(lim.maxX, this.targetPanX + dWx))
              this.targetPanY = Math.max(-lim.maxY, Math.min(lim.maxY, this.targetPanY + dWy))
              this.panVelX = Math.max(-18, Math.min(18, dWx / segDt))
              this.panVelY = Math.max(-18, Math.min(18, dWy / segDt))
              this.manualPanLockTimer = 1.8
              endWx = p1[0]
              endWy = p1[1]
            }
          } else {
            const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
            if (mpt) {
              endWx = mpt[0]
              endWy = mpt[1]
            }
            this.targetOrbitX = Math.max(-0.9, Math.min(0.9, this.targetOrbitX - dx * 0.0045))
            this.targetOrbitY = Math.max(-0.7, Math.min(0.7, this.targetOrbitY + dy * 0.0045))
          }
          prevX = m.clientX
          prevY = m.clientY
        },
        onEnd: () => {
          relaxOrbit()
          if (this.mode !== "sandbox") return
          const elapsed = Math.max(0.03, Time.unscaledNow - startTime)
          const speedPx = movedDist / elapsed

          if (movedDist < 16) {
            const cx = Math.max(-(bounds.halfW - 0.24), Math.min(bounds.halfW - 0.24, wx))
            const cy = Math.max(bounds.bottomY + 0.9, Math.min(bounds.topY - 0.24, wy))
            this.spawnSphere(cx, cy, 0, -1.2, 0)
            const np = soundEngine.playImpact("prism", [cx, cy, 0], 5.5)
            this.triggerVisualImpact(cx, cy, np, MOOD_THEMES[this.mood].primaryHex, "primary")
          } else if (this.conductorMode && movedDist > 26 && !canScrollHall) {
            this.spawnLightBridge(wx, wy, endWx, endWy)
          } else if (movedDist > 42 && speedPx > 340 && !canScrollHall) {
            const sdx = endWx - wx
            const sdy = endWy - wy
            const len = Math.max(0.25, Math.hypot(sdx, sdy))
            const baseVx = Math.max(-5.5, Math.min(5.5, (sdx / len) * 4.2))
            const baseVy = Math.max(-4.5, Math.min(5.5, (sdy / len) * 4.2))
            for (let k = 0; k < 3; k++) {
              const frac = k / 2
              const sx = Math.max(-(bounds.halfW - 0.28), Math.min(bounds.halfW - 0.28, wx + sdx * frac * 0.55))
              const sy = Math.max(bounds.bottomY + 1.0, Math.min(bounds.topY - 0.35, wy + sdy * frac * 0.55))
              this.spawnSphere(sx, sy, baseVx + (k - 1) * 0.65, baseVy + 0.5, 1)
            }
            const np = soundEngine.playImpact("splitter", [wx, wy, 0], 7.0)
            this.triggerVisualImpact(wx, wy, np, MOOD_THEMES[this.mood].accentHex, "accent")
          }
        },
        onCancel: relaxOrbit,
      })
    }

    this.touchScene = scene
    this.touchHandler = handler
    scene.addEventListener("touchstart", handler)
  }
}
