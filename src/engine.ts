import {
  createBumperDrumGeometry,
  createCrystalPrismGeometry,
  getCachedCosmicShard,
  getCachedOctahedron,
  getCachedShockwaveTorus,
  getCachedTorus,
} from "./geometry"
import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { soundEngine } from "./sound"
import {
  MOOD_THEMES,
  type EmitterSpec,
  type GameMode,
  type GuideTarget,
  type MoodId,
  type PieceKind,
  type PieceSpec,
} from "./types"
import { ResonatorCanvas } from "./visualizer"

const STORAGE_LEVEL_KEY = "aether.unlockedLevel.v1"
const STORAGE_SOLVED_KEY = "aether.solvedSet.v1"
const IS_ANDROID = device.platform === "android"
const MAX_SPHERES = IS_ANDROID ? 10 : 16
const SPHERE_RADIUS = 0.18
const BASE_GRAVITY_Y = -5.6
const PRISM_BOUNCE = 0.88
const AR_SCALE = 0.08
const PREVIEW_DOT_COUNT = IS_ANDROID ? 18 : 22

class AetherSimSystem extends System<"aetherSim"> {
  engine?: AetherEngine
  update(dt: number): void {
    this.engine?.step(dt)
  }
}

interface SphereActor {
  id: number
  node: Mesh
  x: number
  y: number
  vx: number
  vy: number
  age: number
  splitGen: number
  bounces: number
  lastHitX: number
  lastHitY: number
  hitCooldowns: Map<string, number>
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

interface LightBridgeActor {
  id: string
  x: number
  y: number
  angle: number
  halfLen: number
  age: number
  duration: number
  pulse: number
  root: Node
  mainMesh: Mesh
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
  baseMat: Material
  glowMat: Material
  selectionRing: Node
  rotateHandle?: Mesh
  pulse: number
  ringSegments?: Mesh[]
  ringDimMat?: Material
  ringLitMat?: Material
  ringSatellite?: Node
  hits: number
  orbitalA?: Node
  orbitalB?: Node
}

export interface EngineCallbacks {
  onStateChange?: () => void
  onResonanceChange?: (pct: number, overdrive: boolean) => void
  onLevelComplete?: (levelIndex: number, isFinal: boolean) => void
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
  private emitterNode: Node | null = null
  private emitterNozzle: Node | null = null
  private emitterHalo: Node | null = null
  private emitterBeatRing: Mesh | null = null
  private beatPulse = 0

  private previewDots: Mesh[] = []
  private previewDefaultMat: Material | null = null
  private previewLockMat: Material | null = null
  private previewHitsRing = false

  private guideNode: Node | null = null
  private guideTarget: GuideTarget | null = null

  private pieceVisuals = new Map<string, PieceVisual>()
  private spheres: SphereActor[] = []
  private nextSphereId = 1
  private nextPieceSeq = 100

  private resonator = new ResonatorCanvas()
  private burstPool: Particles[] = []
  private burstCursor = 0
  private shockwaves: ShockwaveActor[] = []
  private shockwaveCursor = 0
  private shockwaveMats: Record<string, Material> = {}
  private constellationBeams: ConstellationBeam[] = []
  private beamCursor = 0
  private comboSphereMats: Material[] = []
  private astrolabeRings: Mesh[] = []
  private lightBridges: LightBridgeActor[] = []
  private nextBridgeSeq = 1
  private lastOverdriveBloom = -1
  private portalTethers = new Map<string, { mesh: Mesh; len: number }>()
  private portalTetherMat: Material | null = null
  private lastNotifiedResonance = -1

  private flashLights: Light[] = []
  private flashTimers = [0, 0]
  private eqBarsL: Mesh[] = []
  private eqBarsR: Mesh[] = []
  private eqLevels = [0.2, 0.25, 0.2, 0.3, 0.22, 0.26, 0.18]
  private floatingShards: FloatingShard[] = []

  private touchScene: Scene | null = null
  private touchHandler: ((ev: TouchStartEvent<Node | null>) => void) | null = null

  private spawnTimer = 0
  private timeAccum = 0
  private introProgress = 0
  private victoryOrbitTimer = 0
  private camOrbitX = 0
  private camOrbitY = 0
  private targetOrbitX = 0
  private targetOrbitY = 0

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

  /** Attach the simulation to either the 3D Studio Scene or an ARScene */
  mount(scene: Scene, isAR: boolean, arContainer?: Node): void {
    this.unmount()
    this.activeScene = scene
    this.inAR = isAR
    this.arContainer = isAR ? (arContainer ?? null) : null

    const theme = MOOD_THEMES[this.mood]
    const s = isAR ? AR_SCALE : 1

    if (IS_ANDROID) {
      scene.setDepthEffects(false)
    }

    if (!isAR) {
      scene.skybox = theme.skyHex
      scene.environmentIntensity = 17500
      scene.camera.exposureCompensation = 0.55
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: {
          intensity: IS_ANDROID ? 0.42 : 0.46,
          levels: IS_ANDROID ? 4 : 6,
          quality: IS_ANDROID ? "low" : "medium",
          threshold: true,
        },
        vignette: { midPoint: 0.48, feather: 0.58, roundness: 0.55 },
        contrast: 1.07,
        vibrance: 1.18,
      })
    } else {
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: {
          intensity: IS_ANDROID ? 0.34 : 0.38,
          levels: IS_ANDROID ? 3 : 5,
          quality: IS_ANDROID ? "low" : "medium",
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

    const sun = Light.sun({
      direction: [-0.32, -0.84, -0.52],
      intensity: isAR ? 34000 : 38000,
      color: "#e0f2fe",
      shadowsQuality: isAR ? 1 : IS_ANDROID ? 0 : 1,
      shadowDistance: isAR ? 3.5 : 26,
    })
    const rimRange = isAR ? 2.2 : IS_ANDROID ? 9.5 : 16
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

    const flashRange = isAR ? 0.95 : IS_ANDROID ? 4.8 : 6.5
    const flashCount = IS_ANDROID ? 1 : 2
    this.flashTimers = Array.from({ length: flashCount }, () => 0)
    this.flashLights = Array.from({ length: flashCount }, () => {
      const fl = Light.point({
        intensity: 0,
        range: flashRange,
        color: theme.accentHex,
        baked: false,
      })
      fl.position = [0, 0, 0.85]
      root.add(fl)
      return fl
    })

    if (!isAR) {
      this.buildStudioStage(root)
    } else {
      this.buildArPedestal(root)
    }

    // 3D Impact Shockwave Torus Pool (smooth expanding glowing rings on every impact!)
    this.shockwaveMats = {
      primary: Material.lit({ color: theme.primaryHex, roughness: 0.1, emissive: theme.prismEmissive }),
      secondary: Material.lit({ color: theme.secondaryHex, roughness: 0.1, emissive: theme.bumperEmissive }),
      accent: Material.lit({ color: theme.accentHex, roughness: 0.1, emissive: [3.2, 2.4, 0.6] }),
      ring: Material.lit({ color: theme.ringHex, roughness: 0.1, emissive: [3.6, 2.9, 0.65] }),
      well: Material.lit({ color: "#c084fc", roughness: 0.1, emissive: [2.0, 0.85, 3.4] }),
    }
    const swGeo = getCachedShockwaveTorus()
    this.shockwaves = [0, 1, 2, 3, 4, 5].map(() => {
      const mesh = Mesh.from(swGeo, {
        material: this.shockwaveMats.primary,
        position: [0, 0, 0.06],
      })
      mesh.visible = false
      root.add(mesh)
      return { mesh, age: 0, duration: 0.36, active: false }
    })

    // 3D Gossamer Constellation Threads linking consecutive bounces softly behind the trails
    const beamMatPrimary = Material.lit({
      color: theme.primaryHex,
      roughness: 0.15,
      emissive: [
        theme.prismEmissive[0] * 0.55,
        theme.prismEmissive[1] * 0.55,
        theme.prismEmissive[2] * 0.55,
      ],
    })
    this.constellationBeams = Array.from({ length: 8 }, () => {
      const mesh = Mesh.box({
        size: [1, 0.015, 0.015],
        material: beamMatPrimary,
        position: [0, 0, -0.22],
      })
      mesh.visible = false
      root.add(mesh)
      return { mesh, age: 0, duration: 0.72, length: 1, active: false }
    })
    this.beamCursor = 0

    // Cached combo-evolving sphere HDR materials (tier 0 -> 1 -> 2 -> supernova gold)
    this.comboSphereMats = [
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

    // Velocity-stretched spark bursts (scaled cleanly for AR & lightweight on Android)
    const burstSlots = IS_ANDROID ? [0, 1, 2] : [0, 1, 2, 3]
    this.burstPool = burstSlots.map(() => {
      const p = new Particles({
        space: "world",
        rate: 0,
        maxParticles: IS_ANDROID ? 32 : 72,
        render: "stretch",
        stretch: 0.085 * s,
        blend: "add",
        emissive: 3.4,
        soft: !IS_ANDROID,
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

    this.buildEmitterVisual(root)
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
    this.updatePreviewDots()
    this.bindSceneTouch(scene)

    if (!isAR) {
      this.updateCameraFrame(0)
    }

    scene.system(AetherSimSystem, { engine: this })
    this.updateKeepAwake()
    void scene.precompileShaders()
  }

  unmount(): void {
    if (this.touchScene && this.touchHandler) {
      this.touchScene.removeEventListener("touchstart", this.touchHandler)
    }
    this.touchScene = null
    this.touchHandler = null

    if (this.activeScene) {
      this.activeScene.removeSystem(AetherSimSystem)
    }

    this.clearSpheres()
    this.clearLightBridges()
    this.clearPortalTethers()
    this.pieceVisuals.clear()
    this.portalTetherMat = null
    this.previewDots = []
    this.burstPool = []
    this.shockwaves = []
    this.constellationBeams = []
    this.comboSphereMats = []
    this.astrolabeRings = []
    this.flashLights = []
    this.eqBarsL = []
    this.eqBarsR = []
    this.floatingShards = []
    if (this.guideNode) {
      this.guideNode.destroy()
      this.guideNode = null
    }
    if (this.worldRoot) {
      this.worldRoot.destroy()
      this.worldRoot = null
    }
    this.emitterNode = null
    this.emitterNozzle = null
    this.emitterHalo = null
    this.emitterBeatRing = null
    this.activeScene = null
  }

  private buildStudioStage(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const stage = new Node()
    stage.name = "studio-stage"

    // Live 512x512 Canvas-mapped Resonator Backplate (recessed deep behind astrolabe so nothing clips!)
    const backMat = Material.unlit({
      color: "#ffffff",
      map: this.resonator.canvas,
    })
    const backplate = Mesh.box({
      size: [6.56, 8.86, 0.08],
      position: [0, -0.2, -1.46],
      material: backMat,
    })
    stage.add(backplate)

    // Glossy obsidian mirror observatory floor + illuminated concentric sanctuary altar rings
    const floorMat = Material.lit({
      color: theme.floorHex,
      roughness: 0.18,
      metallic: 0.82,
    })
    const floor = Mesh.box({
      size: [22, 0.24, 16],
      position: [0, -4.92, -1.6],
      material: floorMat,
      receiveShadows: true,
    })
    const altarRingMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.7,
      emissive: [
        theme.prismEmissive[0] * 0.45,
        theme.prismEmissive[1] * 0.45,
        theme.prismEmissive[2] * 0.45,
      ],
    })
    const altarRingInner = Mesh.from(getCachedTorus(2.8, 0.024, 48, 8), {
      material: altarRingMat,
      position: [0, -4.77, 0.1],
      eulerAngles: [90, 0, 0],
    })
    const altarRingOuter = Mesh.from(getCachedTorus(4.35, 0.018, 56, 8), {
      material: altarRingMat,
      position: [0, -4.77, 0.1],
      eulerAngles: [90, 0, 0],
    })
    stage.add(floor, altarRingInner, altarRingOuter)

    // Architectural dark titanium outer frame + glowing accent trim inlays + sculpted corner finials
    const pillarMat = Material.lit({
      color: "#0f172a",
      roughness: 0.2,
      metallic: 0.92,
      emissive: [0.08, 0.12, 0.22],
    })
    const neonTrimMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.12,
      metallic: 0.55,
      emissive: [
        theme.prismEmissive[0] * 0.72,
        theme.prismEmissive[1] * 0.72,
        theme.prismEmissive[2] * 0.72,
      ],
    })
    const cornerGoldMat = Material.lit({
      color: "#fef3c7",
      roughness: 0.12,
      metallic: 0.94,
      emissive: [1.35, 1.05, 0.35],
    })

    stage.add(
      Mesh.box({ size: [0.18, 9.15, 0.44], position: [-3.36, -0.2, -0.32], material: pillarMat }),
      Mesh.box({ size: [0.18, 9.15, 0.44], position: [3.36, -0.2, -0.32], material: pillarMat }),
      Mesh.box({ size: [6.88, 0.18, 0.44], position: [0, 4.3, -0.32], material: pillarMat }),
      Mesh.box({ size: [7.35, 0.26, 0.72], position: [0, -4.72, -0.24], material: pillarMat }),
      Mesh.box({ size: [0.032, 8.86, 0.06], position: [-3.25, -0.2, -0.06], material: neonTrimMat }),
      Mesh.box({ size: [0.032, 8.86, 0.06], position: [3.25, -0.2, -0.06], material: neonTrimMat }),
      Mesh.box({ size: [6.56, 0.032, 0.06], position: [0, 4.2, -0.06], material: neonTrimMat }),
      Mesh.box({ size: [6.56, 0.036, 0.08], position: [0, -4.59, -0.06], material: neonTrimMat }),
    )
    // Four chamfered gold diamond finials crowning the frame corners
    const cornerGeo = getCachedOctahedron()
    for (const [cx, cy] of [
      [-3.34, 4.28],
      [3.34, 4.28],
      [-3.34, -4.64],
      [3.34, -4.64],
    ] as Array<[number, number]>) {
      stage.add(Mesh.from(cornerGeo, { position: [cx, cy, -0.06], scale: 0.36, material: cornerGoldMat }))
    }

    // Sleek recessed crystal equalizer pips mounted cleanly along the titanium pillars
    this.eqBarsL = []
    this.eqBarsR = []
    const eqMatA = Material.lit({
      color: theme.primaryHex,
      roughness: 0.1,
      emissive: [
        theme.prismEmissive[0] * 0.85,
        theme.prismEmissive[1] * 0.85,
        theme.prismEmissive[2] * 0.85,
      ],
    })
    const eqMatB = Material.lit({
      color: theme.secondaryHex,
      roughness: 0.1,
      emissive: [
        theme.bumperEmissive[0] * 0.75,
        theme.bumperEmissive[1] * 0.75,
        theme.bumperEmissive[2] * 0.75,
      ],
    })
    for (let i = 0; i < this.eqLevels.length; i++) {
      const y = -3.1 + i * 1.0
      const mat = i % 2 === 0 ? eqMatA : eqMatB
      const barL = Mesh.box({ size: [0.065, 0.34, 0.09], position: [-3.48, y, -0.14], material: mat })
      const barR = Mesh.box({ size: [0.065, 0.34, 0.09], position: [3.48, y, -0.14], material: mat })
      stage.add(barL, barR)
      this.eqBarsL.push(barL)
      this.eqBarsR.push(barR)
    }

    // Recessed 3D Sacred Astrolabe cleanly framed INSIDE the sanctuary (in front of z=-1.25 backplate, zero edge clipping!)
    const astroMatA = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.85,
      emissive: [
        theme.prismEmissive[0] * 0.42,
        theme.prismEmissive[1] * 0.42,
        theme.prismEmissive[2] * 0.42,
      ],
    })
    const astroMatB = Material.lit({
      color: theme.secondaryHex,
      roughness: 0.14,
      metallic: 0.85,
      emissive: [
        theme.bumperEmissive[0] * 0.38,
        theme.bumperEmissive[1] * 0.38,
        theme.bumperEmissive[2] * 0.38,
      ],
    })
    const astroMatC = Material.lit({
      color: theme.accentHex,
      roughness: 0.14,
      metallic: 0.88,
      emissive: [1.05, 0.82, 0.24],
    })
    const astroInner = Mesh.from(getCachedTorus(1.85, 0.016, 48, 8), {
      material: astroMatA,
      position: [0, -0.15, -0.82],
    })
    const astroMid = Mesh.from(getCachedTorus(2.48, 0.014, 56, 8), {
      material: astroMatB,
      position: [0, -0.15, -0.94],
    })
    const astroOuter = Mesh.from(getCachedTorus(3.02, 0.012, 64, 8), {
      material: astroMatC,
      position: [0, -0.15, -1.04],
    })
    stage.add(astroInner, astroMid, astroOuter)
    this.astrolabeRings = [astroInner, astroMid, astroOuter]

    // 4 Subtle Deep-Space Faceted Crystal Shards tucked gracefully inside viewport margins
    const shardGeo = getCachedCosmicShard()
    const shardMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.16,
      metallic: 0.78,
      emissive: [
        theme.prismEmissive[0] * 0.32,
        theme.prismEmissive[1] * 0.32,
        theme.prismEmissive[2] * 0.32,
      ],
    })
    const shardSpecs: Array<[number, number, number, number]> = [
      [-4.15, 2.75, -2.4, 0.48],
      [4.15, 2.15, -2.6, 0.45],
      [-4.2, -1.95, -2.3, 0.52],
      [4.2, -2.45, -2.5, 0.48],
    ]
    this.floatingShards = shardSpecs.map(([x, y, z, sc], idx) => {
      const mesh = Mesh.from(shardGeo, {
        material: shardMat,
        position: [x, y, z],
        scale: sc,
      })
      stage.add(mesh)
      return { mesh, basePos: [x, y, z], phase: idx * 1.1, speed: 0.45 + idx * 0.08 }
    })

    // Gentle upward cosmic stardust
    const dust = new Particles({
      space: "world",
      rate: IS_ANDROID ? 5 : 10,
      maxParticles: IS_ANDROID ? 36 : 84,
      blend: "add",
      emissive: 1.8,
      soft: !IS_ANDROID,
      shape: { type: "box", min: [-3.0, -0.2, -0.2], max: [3.0, 0.2, 0.2] },
      lifetime: { min: 3.6, max: 6.2 },
      size: curve(0.065).from(0.45).to(0.95),
      opacity: curve(0.45).fade(0.22, 0.5),
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.28, max: 0.65 }, spread: 0.28 },
      color: theme.primaryHex,
    })
    dust.position = [0, -4.3, -0.45]
    stage.add(dust)

    root.add(stage)
  }

  private buildArPedestal(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const pedestal = new Node()
    pedestal.name = "ar-pedestal"

    const shadowDisc = Mesh.cylinder({
      radius: 4.8,
      edges: 32,
      scale: [1, 0.01, 1],
      position: [0, -4.72, 0],
      receiveShadows: true,
      material: Material.shadow("#00000072"),
    })

    // Smooth 3D luminous holographic pedestal torus grounding the monument on real desks
    const holoMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.65,
      emissive: theme.prismEmissive,
    })
    const baseRing = Mesh.from(getCachedTorus(3.25, 0.045, 48, 10), {
      material: holoMat,
      position: [0, -4.65, 0],
      eulerAngles: [90, 0, 0],
    })

    pedestal.add(shadowDisc, baseRing)
    root.add(pedestal)
  }

  private buildEmitterVisual(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const holder = new Node()
    holder.name = "emitter-root"
    holder.position = [this.emitter.x, this.emitter.y, 0]

    const ringMat = Material.lit({
      color: "#fef3c7",
      roughness: 0.14,
      metallic: 0.9,
      emissive: [2.6, 2.0, 0.65],
    })
    const coreMat = Material.lit({
      color: "#ffffff",
      roughness: 0.06,
      metallic: 0.15,
      emissive: theme.sphereEmissive,
    })

    const core = Mesh.sphere({ radius: 0.21, material: coreMat })
    const halo = Mesh.from(getCachedTorus(0.35, 0.036, 36, 10), { material: ringMat })
    const beatRing = Mesh.from(getCachedTorus(0.46, 0.018, 32, 8), {
      material: Material.lit({
        color: theme.primaryHex,
        roughness: 0.1,
        emissive: theme.prismEmissive,
      }),
    })

    const nozzle = new Node()
    const pointer = Mesh.capsule({
      radius: 0.048,
      length: 0.22,
      position: [0.36, 0, 0],
      eulerAngles: [0, 0, -90],
      material: ringMat,
    })
    nozzle.add(pointer)
    nozzle.eulerAngles = [0, 0, this.emitter.angle]

    holder.add(core, halo, beatRing, nozzle)
    root.add(holder)
    this.emitterNode = holder
    this.emitterNozzle = nozzle
    this.emitterHalo = halo
    this.emitterBeatRing = beatRing

    // Live 2-bounce physics trajectory preview pearls (turn radiant gold on ring lock-on!)
    this.previewDefaultMat = Material.lit({
      color: "#e2e8f0",
      roughness: 0.1,
      emissive: [1.1, 1.6, 2.3],
    })
    this.previewLockMat = Material.lit({
      color: "#fef08a",
      roughness: 0.1,
      emissive: [3.2, 2.5, 0.45],
    })
    this.previewDots = []
    for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
      const r = Math.max(0.022, 0.046 - i * 0.0011)
      const dot = Mesh.sphere({ radius: r, material: this.previewDefaultMat })
      root.add(dot)
      this.previewDots.push(dot)
    }
  }

  /**
   * Real-time deterministic physics raytrace for the luminous preview pearls:
   * shows actual prism bounces, bumper arcs, and gravity lens bending live as you drag!
   */
  private updatePreviewDots(): void {
    if (!this.previewDots.length || !this.previewDefaultMat || !this.previewLockMat) return

    const rad = this.emitter.angle * DEG2RAD
    let sx = this.emitter.x
    let sy = this.emitter.y
    let vx = Math.cos(rad) * this.emitter.speed
    let vy = Math.sin(rad) * this.emitter.speed
    const dt = 1 / 60
    const cd = new Map<string, number>()
    let hitsRing = false
    let dotIdx = 0

    for (let step = 1; step <= 115 && dotIdx < this.previewDots.length; step++) {
      for (const [k, v] of cd.entries()) {
        if (v - dt <= 0) cd.delete(k)
        else cd.set(k, v - dt)
      }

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

      if (sx < -3.08) {
        sx = -3.08
        vx = Math.abs(vx) * 0.88
      } else if (sx > 3.08) {
        sx = 3.08
        vx = -Math.abs(vx) * 0.88
      }
      if (sy > 4.08) {
        sy = 4.08
        vy = -Math.abs(vy) * 0.82
      }
      if (sy < -4.5) break

      for (const p of this.pieces) {
        if (p.kind === "well" || cd.has(p.id)) continue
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
            cd.set(p.id, 0.085)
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
            cd.set(p.id, 0.11)
          }
        } else if (p.kind === "splitter") {
          const rs = 0.36 * size + SPHERE_RADIUS
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rs * rs) {
            cd.set(p.id, 0.38)
            const sr = p.angle * DEG2RAD
            const c = Math.cos(sr)
            const s = Math.sin(sr)
            vx = -2.65 * c - 2.05 * s
            vy = -2.65 * s + 2.05 * c
            sx = p.x + vx * 0.05
            sy = p.y + vy * 0.05
          }
        } else if (p.kind === "portal" && p.pairId) {
          const rp = 0.48 * size
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rp * rp) {
            const partner = this.pieces.find((item) => item.id === p.pairId)
            if (partner) {
              cd.set(p.id, 0.48)
              cd.set(partner.id, 0.48)
              const spd = Math.max(4.5, Math.min(8.8, Math.hypot(vx, vy) * 1.04))
              const outRad = partner.angle * DEG2RAD
              vx = Math.cos(outRad) * spd
              vy = Math.sin(outRad) * spd
              sx = partner.x + Math.cos(outRad) * 0.46
              sy = partner.y + Math.sin(outRad) * 0.46
            }
          }
        } else if (p.kind === "ring") {
          const rr = 0.58 * size
          if ((sx - p.x) ** 2 + (sy - p.y) ** 2 < rr * rr) {
            hitsRing = true
          }
        }
      }

      if (step % 5 === 0) {
        const dot = this.previewDots[dotIdx++]
        dot.visible = true
        dot.position = [sx, sy, -0.06]
      }
    }

    for (let j = dotIdx; j < this.previewDots.length; j++) {
      this.previewDots[j].visible = false
    }

    if (hitsRing !== this.previewHitsRing) {
      this.previewHitsRing = hitsRing
      const mat = hitsRing ? this.previewLockMat : this.previewDefaultMat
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
    if (!this.worldRoot || !this.guideTarget || this.mode !== "harmony" || this.levelSolved) return

    const g = this.guideTarget
    const holder = new Node()
    holder.name = "level-guide-ghost"
    holder.position = [g.x, g.y, -0.04]
    holder.eulerAngles = [0, 0, g.angle]

    const halfW = 0.82 * g.size
    const halfH = 0.115
    const ghostMat = Material.lit({
      color: "#fde047",
      roughness: 0.15,
      emissive: [1.6, 2.5, 3.1],
    })
    holder.add(
      Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, halfH + 0.04, 0], material: ghostMat }),
      Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, -(halfH + 0.04), 0], material: ghostMat }),
      Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [-halfW, 0, 0], material: ghostMat }),
      Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [halfW, 0, 0], material: ghostMat }),
    )

    this.worldRoot.add(holder)
    this.guideNode = holder
  }

  private updateGuideVisibility(): void {
    if (!this.guideNode || !this.guideTarget) return
    if (this.levelSolved) {
      this.guideNode.visible = false
      return
    }
    const piece = this.pieces.find((p) => p.id === this.guideTarget!.pieceId)
    if (!piece) {
      this.guideNode.visible = false
      return
    }
    const d = Math.hypot(piece.x - this.guideTarget.x, piece.y - this.guideTarget.y)
    const hide = d < 0.48
    this.guideNode.visible = !hide
    if (!hide) {
      const pulse = 1 + Math.sin(this.timeAccum * 4.2) * 0.045
      this.guideNode.scale = [pulse, pulse, 1]
    }
  }

  loadHarmonyLevel(idx: number): void {
    const safeIdx = Math.max(0, Math.min(HARMONY_LEVELS.length - 1, idx))
    const def = HARMONY_LEVELS[safeIdx]
    this.mode = "harmony"
    this.conductorMode = false
    this.levelIndex = safeIdx
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = def.title
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p }))
    this.guideTarget = def.guideTarget ? { ...def.guideTarget } : null
    const moodChanged = this.mood !== def.mood
    this.setMood(def.mood, moodChanged)
    this.syncSceneState()
    console.log(`AETHER:level=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadPreset(presetIndex: number): void {
    const def = SANDBOX_PRESETS[presetIndex % SANDBOX_PRESETS.length]
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = def.title
    this.guideTarget = null
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p, locked: false }))
    const moodChanged = this.mood !== def.mood
    this.setMood(def.mood, moodChanged)
    this.syncSceneState()
    console.log(`AETHER:preset=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadCustomPatch(mood: MoodId, emitter: EmitterSpec, pieces: PieceSpec[], title = ""): void {
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = title
    this.guideTarget = null
    this.emitter = { ...emitter }
    this.pieces = pieces.map((p) => ({ ...p, locked: false }))
    const moodChanged = this.mood !== mood
    this.setMood(mood, moodChanged)
    this.syncSceneState()
    this.callbacks.onStateChange?.()
  }

  clearSandbox(): void {
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.activeTitle = "Чистый лист"
    this.guideTarget = null
    this.pieces = []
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
    for (const lb of this.lightBridges) {
      lb.root.destroy()
    }
    this.lightBridges = []
  }

  spawnLightBridge(x1: number, y1: number, x2: number, y2: number): void {
    if (!this.worldRoot) return
    const dx = x2 - x1
    const dy = y2 - y1
    const rawLen = Math.hypot(dx, dy)
    if (rawLen < 0.42) return

    if (this.lightBridges.length >= 4) {
      const oldest = this.lightBridges.shift()
      oldest?.root.destroy()
    }

    const clampedHalf = Math.max(0.42, Math.min(1.42, rawLen * 0.5))
    const mx = Math.max(-2.6, Math.min(2.6, (x1 + x2) * 0.5))
    const my = Math.max(-3.6, Math.min(3.5, (y1 + y2) * 0.5))
    const angle = Math.atan2(dy, dx) * RAD2DEG

    const root = new Node()
    root.position = [mx, my, 0]
    root.eulerAngles = [0, 0, angle]

    const bridgeMat = Material.lit({
      color: "#e0f2fe",
      roughness: 0.06,
      metallic: 0.4,
      emissive: [2.4, 3.3, 4.4],
    })
    const tipMat = Material.lit({
      color: "#fef08a",
      roughness: 0.06,
      emissive: [3.6, 2.8, 0.7],
    })

    const geo = createCrystalPrismGeometry(clampedHalf * 0.92, 0.085, 0.14)
    const mainMesh = Mesh.from(geo, { material: bridgeMat })
    const tipL = Mesh.sphere({ radius: 0.09, position: [-clampedHalf, 0, 0], material: tipMat })
    const tipR = Mesh.sphere({ radius: 0.09, position: [clampedHalf, 0, 0], material: tipMat })
    root.add(mainMesh, tipL, tipR)
    this.worldRoot.add(root)

    this.nextBridgeSeq++
    this.lightBridges.push({
      id: `lb-${this.nextBridgeSeq}`,
      x: mx,
      y: my,
      angle,
      halfLen: clampedHalf,
      age: 0,
      duration: 4.8,
      pulse: 1.0,
      root,
      mainMesh,
    })

    const np = soundEngine.playImpact("prism", [mx, my, 0], 6.4, undefined, this.inAR, this.getArWorldPos(mx, my))
    this.triggerVisualImpact(mx, my, np, "#7dd3fc", "primary")
  }

  resetCurrent(): void {
    if (this.mode === "harmony") {
      this.loadHarmonyLevel(this.levelIndex)
    } else {
      this.loadPreset(0)
    }
  }

  setMood(mood: MoodId, rebuildStage = true): void {
    this.mood = mood
    soundEngine.setMood(mood)
    this.resonator.setMood(mood)
    if (rebuildStage && this.activeScene) {
      this.mount(this.activeScene, this.inAR, this.arContainer ?? undefined)
    }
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
    soundEngine.startDrone()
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
      this.refreshSelectionRings()
      this.updatePreviewDots()
    }
    soundEngine.playImpact(kind, [spec.x, spec.y, 0], 6.0, undefined, this.inAR)
    this.callbacks.onStateChange?.()
    return spec
  }

  getSelectedPiece(): PieceSpec | null {
    if (!this.selectedPieceId) return null
    return this.pieces.find((p) => p.id === this.selectedPieceId) ?? null
  }

  rotateSelected(deltaDeg: number): void {
    const p = this.getSelectedPiece()
    if (!p || p.locked) return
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

  private syncPortalTethers(): void {
    if (!this.worldRoot) {
      this.clearPortalTethers()
      return
    }
    if (!this.portalTetherMat) {
      this.portalTetherMat = Material.lit({
        color: "#67e8f9",
        roughness: 0.1,
        metallic: 0.4,
        emissive: [0.65, 1.85, 2.35],
      })
    }

    const activeKeys = new Set<string>()
    for (const p of this.pieces) {
      if (p.kind !== "portal" || !p.pairId) continue
      const partner = this.pieces.find((q) => q.id === p.pairId && q.kind === "portal")
      if (!partner) continue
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
          material: this.portalTetherMat,
          position: [mx, my, -0.18],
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
    if (!this.worldRoot) return
    for (const spec of this.pieces) {
      const vis = this.createPieceVisual(spec)
      this.pieceVisuals.set(spec.id, vis)
    }
    this.syncPortalTethers()
    this.refreshSelectionRings()
  }

  private createPieceVisual(spec: PieceSpec): PieceVisual {
    const theme = MOOD_THEMES[this.mood]
    const size = spec.size ?? 1.0
    const root = new Node()
    root.name = `piece-${spec.id}`
    root.position = [spec.x, spec.y, 0]
    root.eulerAngles = [0, 0, spec.angle]

    let colorHex = theme.primaryHex
    let emissive: [number, number, number] = theme.prismEmissive
    if (spec.kind === "bumper") {
      colorHex = theme.secondaryHex
      emissive = theme.bumperEmissive
    } else if (spec.kind === "well") {
      colorHex = "#7c3aed"
      emissive = [1.3, 0.55, 2.9]
    } else if (spec.kind === "splitter") {
      colorHex = theme.accentHex
      emissive = [2.7, 2.0, 0.45]
    } else if (spec.kind === "ring") {
      colorHex = theme.ringHex
      emissive = [1.2, 1.0, 0.3]
    } else if (spec.kind === "wall") {
      colorHex = "#1e293b"
      emissive = [0.1, 0.14, 0.24]
    }

    const baseMat = Material.lit({
      color: colorHex,
      roughness: spec.kind === "wall" ? 0.38 : 0.1,
      metallic: spec.kind === "wall" ? 0.88 : 0.52,
      emissive,
    })
    const glowMat = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.5,
      emissive: [3.4, 3.1, 2.5],
    })

    let mainMesh: Mesh
    let baseScale: [number, number, number] = [1, 1, 1]
    let ringSegments: Mesh[] | undefined
    let ringDimMat: Material | undefined
    let ringLitMat: Material | undefined
    let ringSatellite: Node | undefined
    let orbitalA: Node | undefined
    let orbitalB: Node | undefined
    let rotateHandle: Mesh | undefined

    if (spec.kind === "prism" || spec.kind === "wall") {
      const halfW = (spec.kind === "wall" ? 0.95 : 0.82) * size
      const halfH = spec.kind === "wall" ? 0.13 : 0.11
      // Real 8-faceted diamond-cut crystal prism geometry!
      const prismGeo = createCrystalPrismGeometry(halfW * 0.92, halfH, 0.2)
      mainMesh = Mesh.from(prismGeo, {
        material: baseMat,
        castShadows: this.inAR || !IS_ANDROID,
      })
      const capMat = Material.lit({
        color: spec.locked ? "#475569" : "#fef3c7",
        roughness: 0.14,
        metallic: 0.94,
        emissive: spec.locked ? [0.06, 0.09, 0.15] : [1.6, 1.25, 0.45],
      })
      const leftCollar = Mesh.box({
        size: [0.075, halfH * 2.25, 0.44],
        position: [-halfW * 0.92, 0, 0],
        material: capMat,
      })
      const rightCollar = Mesh.box({
        size: [0.075, halfH * 2.25, 0.44],
        position: [halfW * 0.92, 0, 0],
        material: capMat,
      })
      root.add(mainMesh, leftCollar, rightCollar)

      if (spec.kind === "prism") {
        const edgeMat = Material.lit({
          color: "#ffffff",
          roughness: 0.06,
          emissive: [2.0, 2.5, 3.2],
        })
        const topRail = Mesh.box({
          size: [halfW * 1.8, 0.028, 0.28],
          position: [0, halfH + 0.012, 0.06],
          material: edgeMat,
        })
        root.add(topRail)
      }
    } else if (spec.kind === "bumper") {
      const r = 0.42 * size
      // Sculpted dark-jewel beveled drum (crisp 3D specular facets!) + glowing neon bezel + jewel core
      const drumBodyMat = Material.lit({
        color: "#1e1035",
        roughness: 0.14,
        metallic: 0.84,
        emissive: [
          theme.bumperEmissive[0] * 0.24,
          theme.bumperEmissive[1] * 0.24,
          theme.bumperEmissive[2] * 0.24,
        ],
      })
      mainMesh = Mesh.from(createBumperDrumGeometry(r, 0.16, 20), {
        material: drumBodyMat,
        castShadows: this.inAR || !IS_ANDROID,
      })
      const rimMat = Material.lit({
        color: theme.secondaryHex,
        roughness: 0.1,
        metallic: 0.85,
        emissive: [
          theme.bumperEmissive[0] * 1.15,
          theme.bumperEmissive[1] * 1.15,
          theme.bumperEmissive[2] * 1.15,
        ],
      })
      const innerRingMat = Material.lit({
        color: "#fef3c7",
        roughness: 0.12,
        metallic: 0.9,
        emissive: [1.4, 1.0, 1.8],
      })
      const bezel = Mesh.from(getCachedTorus(r * 1.01, 0.038, 36, 10), { material: rimMat })
      const innerHalo = Mesh.from(getCachedTorus(r * 0.62, 0.018, 28, 8), {
        position: [0, 0, 0.15],
        material: innerRingMat,
      })
      const core = Mesh.sphere({ radius: r * 0.26, position: [0, 0, 0.16], material: glowMat })
      root.add(mainMesh, bezel, innerHalo, core)
    } else if (spec.kind === "well") {
      // Dark event horizon + TWO SMOOTH 3D TORUS ASTROLABE RINGS
      mainMesh = Mesh.sphere({
        radius: 0.23 * size,
        material: Material.lit({
          color: "#090418",
          roughness: 0.06,
          metallic: 0.94,
          emissive: [0.65, 0.22, 1.55],
        }),
      })
      const ringMatA = Material.lit({
        color: "#c4b5fd",
        roughness: 0.12,
        metallic: 0.78,
        emissive: [2.0, 1.05, 3.5],
      })
      const ringMatB = Material.lit({
        color: theme.primaryHex,
        roughness: 0.12,
        metallic: 0.78,
        emissive: theme.prismEmissive,
      })
      orbitalA = Mesh.from(getCachedTorus(0.47 * size, 0.025, 36, 10), { material: ringMatA })
      orbitalB = Mesh.from(getCachedTorus(0.65 * size, 0.02, 36, 10), { material: ringMatB })
      root.add(mainMesh, orbitalA, orbitalB)
    } else if (spec.kind === "splitter") {
      // Razor-sharp faceted diamond octahedron + smooth 3D golden torus halo
      baseScale = [size, size, size]
      mainMesh = Mesh.from(getCachedOctahedron(), {
        scale: baseScale,
        material: baseMat,
        castShadows: this.inAR || !IS_ANDROID,
      })
      const halo = Mesh.from(getCachedTorus(0.48 * size, 0.026, 32, 10), { material: glowMat })
      root.add(mainMesh, halo)
    } else if (spec.kind === "portal") {
      // Sculpted Quantum Wormhole Gate (Cyan Gate A <-> Golden Gate B with exit chevron!)
      const isIn = spec.portalRole !== "out"
      const outerColor = isIn ? "#22d3ee" : "#f59e0b"
      const outerEmissive: [number, number, number] = isIn ? [0.6, 2.5, 3.6] : [3.4, 2.2, 0.45]
      const innerEmissive: [number, number, number] = isIn ? [1.2, 3.1, 4.2] : [4.1, 3.0, 0.9]
      const gateOuterMat = Material.lit({
        color: outerColor,
        roughness: 0.1,
        metallic: 0.82,
        emissive: outerEmissive,
      })
      const gateInnerMat = Material.lit({
        color: "#ffffff",
        roughness: 0.08,
        metallic: 0.7,
        emissive: innerEmissive,
      })
      const voidMat = Material.lit({
        color: "#050714",
        roughness: 0.05,
        metallic: 0.95,
        emissive: isIn ? [0.1, 0.45, 0.75] : [0.65, 0.35, 0.08],
      })
      mainMesh = Mesh.from(getCachedTorus(0.45 * size, 0.036, 36, 10), {
        material: gateOuterMat,
        castShadows: this.inAR || !IS_ANDROID,
      })
      orbitalA = Mesh.from(getCachedTorus(0.29 * size, 0.022, 28, 8), {
        material: gateInnerMat,
      })
      const coreVoid = Mesh.sphere({ radius: 0.15 * size, material: voidMat })
      const exitTip = Mesh.from(getCachedOctahedron(), {
        position: [0.55 * size, 0, 0.04],
        scale: [0.34 * size, 0.16 * size, 0.16 * size],
        material: gateInnerMat,
      })
      root.add(mainMesh, orbitalA, coreVoid, exitTip)
    } else {
      // Harmonic Ring: glowing golden star core + 12 beveled crystal crown segments
      mainMesh = Mesh.sphere({
        radius: 0.14,
        material: Material.lit({
          color: "#fef08a",
          roughness: 0.08,
          emissive: [1.8, 1.4, 0.35],
        }),
      })
      root.add(mainMesh)
      ringSegments = []
      ringDimMat = Material.lit({
        color: "#475569",
        roughness: 0.2,
        metallic: 0.78,
        emissive: [0.18, 0.24, 0.38],
      })
      ringLitMat = Material.lit({
        color: "#fef08a",
        roughness: 0.08,
        metallic: 0.65,
        emissive: [3.4, 2.65, 0.55],
      })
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
        })
        root.add(seg)
        ringSegments.push(seg)
      }

      // Twin orbiting crystalline guardian satellites around each Harmonic Ring
      ringSatellite = new Node()
      const satGeo = getCachedOctahedron()
      const satA = Mesh.from(satGeo, {
        position: [0.76 * size, 0, 0.08],
        scale: 0.22 * size,
        material: ringLitMat,
      })
      const satB = Mesh.from(satGeo, {
        position: [-0.76 * size, 0, -0.04],
        scale: 0.16 * size,
        material: glowMat,
      })
      ringSatellite.add(satA, satB)
      root.add(ringSatellite)
    }

    // Smooth 3D luminous selection torus
    const selMat = Material.lit({
      color: "#38bdf8",
      roughness: 0.1,
      emissive: [1.2, 2.7, 3.9],
    })
    const selRadius = spec.kind === "prism" ? 0.98 * size : 0.76 * size
    const selectionRing = Mesh.from(getCachedTorus(selRadius, 0.022, 36, 8), {
      material: selMat,
      position: [0, 0, -0.14],
    })
    selectionRing.visible = false
    root.add(selectionRing)

    // Direct on-canvas golden rotate handle orb for rotatable pieces
    if (!spec.locked && (spec.kind === "prism" || spec.kind === "splitter" || spec.kind === "portal")) {
      const handleOffset = spec.kind === "prism" ? 0.82 * size + 0.34 : 0.68 * size
      const handleMat = Material.lit({
        color: "#fde047",
        roughness: 0.08,
        metallic: 0.55,
        emissive: [3.4, 2.5, 0.4],
      })
      rotateHandle = Mesh.sphere({
        radius: 0.14,
        position: [handleOffset, 0, 0.14],
        material: handleMat,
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
      baseMat,
      glowMat,
      selectionRing,
      rotateHandle,
      pulse: 0,
      ringSegments,
      ringDimMat,
      ringLitMat,
      ringSatellite,
      hits: 0,
      orbitalA,
      orbitalB,
    }
  }

  private refreshSelectionRings(): void {
    for (const [id, vis] of this.pieceVisuals.entries()) {
      const selected = id === this.selectedPieceId && !vis.spec.locked
      vis.selectionRing.visible = selected
      if (vis.rotateHandle) {
        vis.rotateHandle.visible = selected
      }
    }
  }

  spawnSphere(
    x = this.emitter.x,
    y = this.emitter.y,
    vx?: number,
    vy?: number,
    splitGen = 0,
  ): SphereActor | null {
    if (!this.worldRoot) return null
    if (this.spheres.length >= MAX_SPHERES) {
      const oldest = this.spheres.shift()
      oldest?.node.destroy()
    }

    const theme = MOOD_THEMES[this.mood]
    const s = this.inAR ? AR_SCALE : 1
    const rad = this.emitter.angle * DEG2RAD
    const initVx = vx ?? Math.cos(rad) * this.emitter.speed
    const initVy = vy ?? Math.sin(rad) * this.emitter.speed

    const mat =
      splitGen > 0 && this.comboSphereMats[3]
        ? this.comboSphereMats[3]
        : (this.comboSphereMats[0] ??
          Material.lit({
            color: "#ffffff",
            roughness: 0.04,
            metallic: 0.15,
            emissive: splitGen > 0 ? [3.7, 2.9, 0.85] : theme.sphereEmissive,
          }))

    const mesh = Mesh.sphere({
      radius: SPHERE_RADIUS,
      position: [x, y, 0],
      material: mat,
      castShadows: this.inAR,
    })
    this.worldRoot.add(mesh)

    const ribbon = new Trail({
      time: IS_ANDROID ? 0.38 : 0.48,
      width: curve(0.32 * s).to(0),
      opacity: curve(0.95).to(0),
      minDistance: (IS_ANDROID ? 0.075 : 0.04) * s,
      maxPoints: IS_ANDROID ? 36 : 96,
      smooth: !IS_ANDROID,
      blend: "add",
      emissive: 3.6,
      color: splitGen > 0 ? theme.accentHex : theme.primaryHex,
    })
    mesh.add(ribbon)

    // On Android the luminous Trail ribbon alone delivers the full comet tail without 16 extra particle emitters
    if (!IS_ANDROID) {
      const wake = new Particles({
        space: "world",
        rate: 0,
        rateOverDistance: 16 / s,
        maxParticles: 40,
        render: "quad",
        smooth: true,
        blend: "add",
        emissive: 2.6,
        soft: true,
        lifetime: { min: 0.22, max: 0.38 },
        size: curve(0.28 * s).from(1).to(0.06),
        opacity: curve(0.65).to(0),
        color: splitGen > 0 ? theme.accentHex : theme.primaryHex,
      })
      mesh.add(wake)
    }

    const actor: SphereActor = {
      id: this.nextSphereId++,
      node: mesh,
      x,
      y,
      vx: initVx,
      vy: initVy,
      age: 0,
      splitGen,
      bounces: splitGen > 0 ? 1 : 0,
      lastHitX: x,
      lastHitY: y,
      hitCooldowns: new Map(),
    }
    this.spheres.push(actor)
    if (splitGen === 0) {
      soundEngine.playSpawn([x, y, 0])
    }
    return actor
  }

  private clearSpheres(): void {
    for (const s of this.spheres) {
      s.node.destroy()
    }
    this.spheres = []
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
    this.resonator.addImpact(x, y, normPitch, hexColor)

    // Spike corresponding 3D equalizer column bars!
    const eqIdx = Math.min(this.eqLevels.length - 1, Math.floor(normPitch * this.eqLevels.length))
    this.eqLevels[eqIdx] = 1.0
    if (eqIdx > 0) this.eqLevels[eqIdx - 1] = Math.max(this.eqLevels[eqIdx - 1], 0.62)
    if (eqIdx < this.eqLevels.length - 1) this.eqLevels[eqIdx + 1] = Math.max(this.eqLevels[eqIdx + 1], 0.62)

    // Spawn expanding 3D torus shockwave ring right at impact point
    if (this.shockwaves.length > 0) {
      const sw = this.shockwaves[this.shockwaveCursor % this.shockwaves.length]
      this.shockwaveCursor++
      sw.active = true
      sw.age = 0
      sw.duration = waveKind === "ring" ? 0.52 : 0.36
      sw.mesh.material = this.shockwaveMats[waveKind] ?? this.shockwaveMats.primary
      sw.mesh.position = [x, y, 0.08]
      sw.mesh.scale = 0.35
      sw.mesh.visible = true
    }

    if (this.burstPool.length > 0) {
      const b = this.burstPool[this.burstCursor % this.burstPool.length]
      this.burstCursor++
      b.position = [x, y, 0.08]
      b.spawn(IS_ANDROID ? 8 : 18)
    }
    const fIdx = this.burstCursor % this.flashLights.length
    const fl = this.flashLights[fIdx]
    if (fl) {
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
    const beam = this.constellationBeams[this.beamCursor % this.constellationBeams.length]
    this.beamCursor++
    beam.active = true
    beam.age = 0
    beam.duration = duration
    beam.length = len
    if (waveKind === "ring") {
      beam.mesh.material = this.shockwaveMats.ring ?? this.shockwaveMats.primary
    }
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
    const bucket = Math.round(progress * 20)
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
      this.lastNotifiedResonance = 20
      device.vibrate("success")
      this.triggerVisualImpact(0, -0.15, 0.95, "#fde047", "ring")
      this.callbacks.onStateChange?.()
    } else {
      this.notifyResonanceIfChanged()
    }
  }

  private onSphereChainHit(
    sp: SphereActor,
    hitX: number,
    hitY: number,
    waveKind: "primary" | "secondary" | "accent" | "ring" | "well",
  ): void {
    this.spawnConstellationBeam(sp.lastHitX, sp.lastHitY, hitX, hitY, waveKind, waveKind === "ring" ? 1.55 : 0.95)
    sp.lastHitX = hitX
    sp.lastHitY = hitY
    sp.bounces++
    this.addResonance(sp.bounces >= 2 ? 0.13 : 0.065)
    const tier = Math.min(this.comboSphereMats.length - 1, sp.bounces)
    if (this.comboSphereMats[tier]) {
      sp.node.material = this.comboSphereMats[tier]
    }
    const grow = 1 + Math.min(3, sp.bounces) * 0.08
    sp.node.scale = [grow, grow, grow]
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

    if (!this.paused) {
      let gx = 0
      let gy = BASE_GRAVITY_Y
      if (this.gyroEnabled && device.motion.enabled) {
        const mg = device.motion.gravity
        if (Math.abs(mg.x) + Math.abs(mg.y) + Math.abs(mg.z) > 0.01) {
          gx = Math.max(-4.8, Math.min(4.8, mg.x * 5.6))
          gy = Math.max(-7.2, Math.min(-1.6, -mg.y * 5.6))
        }
      }

      const beatInterval = 60 / Math.max(40, this.emitter.bpm)
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0) {
        this.spawnTimer = beatInterval
        this.beatPulse = 1.0
        const chordChanged = soundEngine.advanceBeat()
        this.spawnSphere()
        if (chordChanged) {
          this.resonator.setChordIndex(soundEngine.getCurrentChordIndex())
          this.callbacks.onStateChange?.()
        }
      }

      this.stepSpheres(dt, gx, gy)
    }

    // Emitter halo + live beat ring breathing
    if (this.emitterHalo) {
      this.emitterHalo.eulerAngles = [0, 0, this.timeAccum * 36]
    }
    if (this.emitterBeatRing) {
      if (this.beatPulse > 0.005) {
        this.beatPulse = Math.max(0, this.beatPulse - dt * 3.0)
      }
      const bs = 1 + (1 - this.beatPulse) * 0.45
      this.emitterBeatRing.scale = [bs, bs, 1]
      this.emitterBeatRing.visible = this.beatPulse > 0.08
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

    // Animate Recessed 3D Sacred Astrolabe cleanly in front of the z=-1.46 sanctuary backplate (zero clipping!)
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
      if (!IS_ANDROID) {
        const targetBloom = Number((0.46 + odRatio * 0.12).toFixed(2))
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

    // Animate Conductor Light Bridges (shimmer & dissolve cleanly after 4.8s)
    for (let i = this.lightBridges.length - 1; i >= 0; i--) {
      const lb = this.lightBridges[i]
      lb.age += dt
      if (lb.pulse > 0.01) lb.pulse = Math.max(0, lb.pulse - dt * 4.5)
      if (lb.age >= lb.duration) {
        this.triggerVisualImpact(lb.x, lb.y, 0.7, "#7dd3fc", "primary")
        lb.root.destroy()
        this.lightBridges.splice(i, 1)
      } else {
        const remain = lb.duration - lb.age
        const fade = remain < 0.85 ? Math.max(0.08, remain / 0.85) : 1
        const pulseScale = 1 + lb.pulse * 0.24
        lb.mainMesh.scale = [1, fade * pulseScale, fade * pulseScale]
      }
    }

    // Animate contraption pulses, astrolabe tori, portals, ring satellites & diamond splitters
    for (const vis of this.pieceVisuals.values()) {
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

    // Animate 3D audio-reactive equalizer crystal pips + floating cosmic shards
    for (let i = 0; i < this.eqLevels.length; i++) {
      this.eqLevels[i] = Math.max(0.16, this.eqLevels[i] * Math.pow(0.14, dt))
      const scX = 0.75 + this.eqLevels[i] * 1.45
      const scY = 0.75 + this.eqLevels[i] * 0.75
      if (this.eqBarsL[i]) this.eqBarsL[i].scale = [scX, scY, 1]
      if (this.eqBarsR[i]) this.eqBarsR[i].scale = [scX, scY, 1]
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
        this.flashLights[i].intensity = this.flashTimers[i] * maxFlash
      }
    }

    if (!this.inAR) {
      this.resonator.step(dt)
      this.updateCameraFrame(dt)
    }
  }

  private stepSpheres(dt: number, gx: number, gy: number): void {
    const theme = MOOD_THEMES[this.mood]
    const spawnedTwins: Array<{ x: number; y: number; vx: number; vy: number }> = []

    for (let i = this.spheres.length - 1; i >= 0; i--) {
      const sp = this.spheres[i]
      sp.age += dt

      for (const [k, cd] of sp.hitCooldowns.entries()) {
        if (cd - dt <= 0) sp.hitCooldowns.delete(k)
        else sp.hitCooldowns.set(k, cd - dt)
      }

      let sx = sp.x
      let sy = sp.y
      let vx = sp.vx + gx * dt
      let vy = sp.vy + gy * dt

      for (const vis of this.pieceVisuals.values()) {
        if (vis.spec.kind !== "well") continue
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

          if (dist < 0.72 && !sp.hitCooldowns.has(vis.spec.id)) {
            sp.hitCooldowns.set(vis.spec.id, 0.45)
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

      if (sx < -3.08) {
        sx = -3.08
        vx = Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex, "primary")
      } else if (sx > 3.08) {
        sx = 3.08
        vx = -Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex, "primary")
      }

      if (sy > 4.08) {
        sy = 4.08
        vy = -Math.abs(vy) * 0.82
      }

      for (const vis of this.pieceVisuals.values()) {
        const p = vis.spec
        if (p.kind === "well") continue
        if (sp.hitCooldowns.has(p.id)) continue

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

            sp.hitCooldowns.set(p.id, 0.085)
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

            sp.hitCooldowns.set(p.id, 0.11)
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
            sp.hitCooldowns.set(p.id, 0.38)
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
              sp.hitCooldowns.set(p.id, 0.5)
              sp.hitCooldowns.set(partner.id, 0.5)
              vis.pulse = 1.35
              partnerVis.pulse = 1.35
              const spd = Math.max(4.6, Math.min(9.0, Math.hypot(vx, vy) * 1.06))
              const outRad = partner.angle * DEG2RAD
              vx = Math.cos(outRad) * spd
              vy = Math.sin(outRad) * spd
              sx = partner.x + Math.cos(outRad) * 0.46
              sy = partner.y + Math.sin(outRad) * 0.46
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
            sp.hitCooldowns.set(p.id, 0.45)
            vis.pulse = 1.25
            vis.hits++
            this.updateRingSegments(vis)
            const np = soundEngine.playImpact("ring", [p.x, p.y, 0], Math.hypot(vx, vy), p.noteIndex, this.inAR, this.getArWorldPos(p.x, p.y))
            this.triggerVisualImpact(p.x, p.y, np, theme.ringHex, "ring")
            this.onSphereChainHit(sp, p.x, p.y, "ring")
            this.totalImpacts++
            this.checkHarmonyCompletion()
          }
        }
      }

      // Conductor Mode: collide spheres crisply with user-drawn ephemeral Light Bridges!
      for (const lb of this.lightBridges) {
        if (sp.hitCooldowns.has(lb.id)) continue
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
          sp.hitCooldowns.set(lb.id, 0.09)
          lb.pulse = 1.15
          const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
          this.triggerVisualImpact(sx, sy, np, "#7dd3fc", "primary")
          this.onSphereChainHit(sp, sx, sy, "primary")
          this.addResonance(0.12)
          this.totalImpacts++
        }
      }

      const totalSpd = Math.hypot(vx, vy)
      if (totalSpd > 10.6) {
        vx = (vx / totalSpd) * 10.6
        vy = (vy / totalSpd) * 10.6
      }

      if (sy < -4.55 || sp.age > 14) {
        sp.node.destroy()
        this.spheres.splice(i, 1)
        continue
      }

      sp.x = sx
      sp.y = sy
      sp.vx = vx
      sp.vy = vy
      sp.node.position = [sx, sy, 0]
    }

    for (const tw of spawnedTwins) {
      const twin = this.spawnSphere(tw.x, tw.y, tw.vx, tw.vy, 1)
      if (twin) {
        for (const p of this.pieces) {
          if (p.kind === "splitter") twin.hitCooldowns.set(p.id, 0.35)
        }
      }
    }
  }

  private updateRingSegments(vis: PieceVisual): void {
    const segs = vis.ringSegments
    if (!segs || !vis.ringLitMat) return
    const target = vis.spec.targetHits ?? 4
    const ratio = this.mode === "sandbox" ? 1 : Math.min(1, vis.hits / target)
    const litCount = Math.round(ratio * segs.length)
    for (let i = 0; i < segs.length; i++) {
      if (i < litCount) {
        segs[i].material = vis.ringLitMat
      }
    }
    if (ratio >= 1) {
      vis.mainMesh.material = vis.glowMat
    }
  }

  private checkHarmonyCompletion(): void {
    if (this.mode !== "harmony" || this.levelSolved) return
    const rings = [...this.pieceVisuals.values()].filter((v) => v.spec.kind === "ring")
    if (rings.length === 0) return
    const allAwake = rings.every((r) => r.hits >= (r.spec.targetHits ?? 4))
    if (!allAwake) {
      this.callbacks.onStateChange?.()
      return
    }

    this.levelSolved = true
    this.victoryOrbitTimer = 1.6
    this.solvedLevels.add(this.levelIndex)
    localStorage.setItem(STORAGE_SOLVED_KEY, JSON.stringify([...this.solvedLevels]))
    if (this.levelIndex + 1 > this.unlockedLevel && this.levelIndex + 1 < HARMONY_LEVELS.length) {
      this.unlockedLevel = this.levelIndex + 1
      localStorage.setItem(STORAGE_LEVEL_KEY, String(this.unlockedLevel))
    }
    soundEngine.playVictory()
    for (let idx = 0; idx < rings.length; idx++) {
      const r = rings[idx]
      this.triggerVisualImpact(r.spec.x, r.spec.y, 0.95, "#fde047", "ring")
      // Weave golden victory constellation rays linking emitter & rings
      const prev = idx === 0 ? { x: this.emitter.x, y: this.emitter.y } : rings[idx - 1].spec
      this.spawnConstellationBeam(prev.x, prev.y, r.spec.x, r.spec.y, "ring", 2.4)
    }
    console.log(`AETHER:solved=${this.levelIndex + 1}`)
    this.callbacks.onStateChange?.()
    this.callbacks.onLevelComplete?.(this.levelIndex, this.levelIndex >= HARMONY_LEVELS.length - 1)
  }

  getRingProgressText(): string {
    const rings = [...this.pieceVisuals.values()].filter((v) => v.spec.kind === "ring")
    if (!rings.length) return ""
    const awake = rings.filter((r) => r.hits >= (r.spec.targetHits ?? 4)).length
    const mark = this.solvedLevels.has(this.levelIndex) ? " · Пройден" : ""
    if (rings.length === 1) {
      const r = rings[0]
      const target = r.spec.targetHits ?? 4
      return `Резонанс: ${Math.min(target, r.hits)}/${target}${mark}`
    }
    return `Кольца: ${awake}/${rings.length}${mark}`
  }

  private updateCameraFrame(dt: number): void {
    if (!this.activeScene) return
    const cam = this.activeScene.camera
    const [vw, vh] = cam.displaySize
    const aspect = vw > 0 && vh > 0 ? vw / vh : 0.46

    const baseDist = aspect < 0.65 ? 6.72 / Math.max(0.38, aspect) : 11.2
    const dist = Math.min(16.2, Math.max(10.6, baseDist))

    if (this.concertMode) {
      const swayA = Math.sin(this.timeAccum * 0.44) * 0.44
      const swayB = Math.cos(this.timeAccum * 0.28) * 0.2
      const cx = Math.sin(swayA) * (dist * 0.9)
      const cz = Math.cos(swayA) * (dist * 0.9)
      const cy = 0.25 + swayB * 2.2
      cam.position = [cx, cy, cz]
      cam.lookAt([0, -0.15, 0])
      return
    }

    this.camOrbitX += (this.targetOrbitX - this.camOrbitX) * Math.min(1, dt * 8)
    this.camOrbitY += (this.targetOrbitY - this.camOrbitY) * Math.min(1, dt * 8)

    // Smooth cinematic opening glide + subtle celebration sway on victory
    const introEase = 1 - Math.pow(1 - this.introProgress, 3)
    const introOffX = (1 - introEase) * 2.8
    const introOffY = (1 - introEase) * 1.6
    const introOffZ = (1 - introEase) * 1.8

    const vicX = this.victoryOrbitTimer > 0 ? Math.sin(this.victoryOrbitTimer * 4.0) * 1.6 * (this.victoryOrbitTimer / 1.6) : 0
    const idleX = Math.sin(this.timeAccum * 0.48) * 0.28
    const idleY = Math.cos(this.timeAccum * 0.36) * 0.16

    cam.position = [
      this.camOrbitX * 2.5 + idleX + introOffX + vicX,
      -0.05 + this.camOrbitY * 1.8 + idleY + introOffY,
      dist + introOffZ,
    ]
    cam.lookAt([0, -0.18, 0])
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
      soundEngine.startDrone()

      const pt = this.screenToWorldXY(scene, ev.clientX, ev.clientY)
      if (!pt) return
      const [wx, wy] = pt

      // 1. Direct Rotate Handle on selected prism/splitter
      if (this.selectedPieceId) {
        const selVis = this.pieceVisuals.get(this.selectedPieceId)
        if (selVis && selVis.rotateHandle && selVis.rotateHandle.visible && !selVis.spec.locked) {
          const offset = selVis.spec.kind === "prism" ? 0.82 * (selVis.spec.size ?? 1) + 0.34 : 0.68 * (selVis.spec.size ?? 1)
          const rad = selVis.spec.angle * DEG2RAD
          const hx = selVis.spec.x + Math.cos(rad) * offset
          const hy = selVis.spec.y + Math.sin(rad) * offset
          if (Math.hypot(wx - hx, wy - hy) < 0.5) {
            let lastStep = Math.round(selVis.spec.angle / 10)
            ev.track({
              onMove: (m) => {
                const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
                if (!mpt) return
                const deg = Math.round(Math.atan2(mpt[1] - selVis.spec.y, mpt[0] - selVis.spec.x) * RAD2DEG)
                selVis.spec.angle = deg
                selVis.root.eulerAngles = [0, 0, deg]
                this.updatePreviewDots()
                const step = Math.round(deg / 10)
                if (step !== lastStep) {
                  lastStep = step
                  soundEngine.playUiTick()
                }
                this.callbacks.onStateChange?.()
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
        if (edx * edx + edy * edy < 0.56 * 0.56) {
          this.selectedPieceId = null
          this.refreshSelectionRings()
          this.callbacks.onStateChange?.()
          let dragMoved = 0
          let prevX = ev.clientX
          let prevY = ev.clientY
          ev.track({
            onMove: (m) => {
              dragMoved += Math.hypot(m.clientX - prevX, m.clientY - prevY)
              prevX = m.clientX
              prevY = m.clientY
              const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
              if (!mpt) return
              this.emitter.x = Math.max(-2.65, Math.min(2.65, mpt[0]))
              this.emitter.y = Math.max(0.8, Math.min(3.85, mpt[1]))
              if (this.emitterNode) {
                this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
              }
              this.updatePreviewDots()
            },
            onEnd: () => {
              if (dragMoved < 10) {
                const angles = [-108, -90, -72]
                const nextA = angles.find((a) => a > this.emitter.angle) ?? angles[0]
                this.emitter.angle = nextA
                if (this.emitterNozzle) this.emitterNozzle.eulerAngles = [0, 0, nextA]
                this.updatePreviewDots()
                soundEngine.playUiTick()
              }
            },
          })
          return
        }
      }

      // 3. Pick closest unlocked piece (full-bar segment distance for prisms so outer tips grab effortlessly!)
      let picked: PieceVisual | null = null
      let bestDist = 0.82
      for (const vis of this.pieceVisuals.values()) {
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
        const targetVis = picked
        const grabOffsetX = targetVis.spec.x - wx
        const grabOffsetY = targetVis.spec.y - wy
        this.selectedPieceId = targetVis.spec.id
        targetVis.pulse = 0.72
        this.refreshSelectionRings()
        soundEngine.playUiTick()
        this.callbacks.onStateChange?.()

        let lastPreviewAt = 0
        ev.track({
          onMove: (m) => {
            const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
            if (!mpt) return
            const nx = Math.max(-2.75, Math.min(2.75, mpt[0] + grabOffsetX))
            const ny = Math.max(-3.65, Math.min(3.35, mpt[1] + grabOffsetY))
            targetVis.spec.x = nx
            targetVis.spec.y = ny
            targetVis.root.position = [nx, ny, 0]
            if (targetVis.spec.kind === "portal") {
              this.syncPortalTethers()
            }
            const now = Time.unscaledNow
            if (!IS_ANDROID || now - lastPreviewAt >= 0.025) {
              lastPreviewAt = now
              this.updatePreviewDots()
            }
          },
          onEnd: () => {
            this.updatePreviewDots()
          },
        })
        return
      }

      // 4. Empty space: tap drops sphere, fast swipe strums a 3-sphere arpeggio fan, slow drag orbits 3D camera
      let movedDist = 0
      let prevX = ev.clientX
      let prevY = ev.clientY
      let endWx = wx
      let endWy = wy
      const startTime = Time.unscaledNow

      if (this.selectedPieceId !== null) {
        this.selectedPieceId = null
        this.refreshSelectionRings()
        this.callbacks.onStateChange?.()
      }

      const relaxOrbit = () => {
        this.targetOrbitX *= 0.25
        this.targetOrbitY *= 0.25
      }

      ev.track({
        onMove: (m) => {
          const dx = m.clientX - prevX
          const dy = m.clientY - prevY
          prevX = m.clientX
          prevY = m.clientY
          movedDist += Math.hypot(dx, dy)
          const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
          if (mpt) {
            endWx = mpt[0]
            endWy = mpt[1]
          }
          this.targetOrbitX = Math.max(-0.9, Math.min(0.9, this.targetOrbitX - dx * 0.0045))
          this.targetOrbitY = Math.max(-0.7, Math.min(0.7, this.targetOrbitY + dy * 0.0045))
        },
        onEnd: () => {
          relaxOrbit()
          if (this.mode !== "sandbox") return
          const elapsed = Math.max(0.03, Time.unscaledNow - startTime)
          const speedPx = movedDist / elapsed

          if (movedDist < 16) {
            const cx = Math.max(-2.85, Math.min(2.85, wx))
            const cy = Math.max(-3.4, Math.min(3.85, wy))
            this.spawnSphere(cx, cy, 0, -1.2, 0)
            const np = soundEngine.playImpact("prism", [cx, cy, 0], 5.5)
            this.triggerVisualImpact(cx, cy, np, MOOD_THEMES[this.mood].primaryHex, "primary")
          } else if (this.conductorMode && movedDist > 26) {
            this.spawnLightBridge(wx, wy, endWx, endWy)
          } else if (movedDist > 42 && speedPx > 340) {
            const sdx = endWx - wx
            const sdy = endWy - wy
            const len = Math.max(0.25, Math.hypot(sdx, sdy))
            const baseVx = Math.max(-5.5, Math.min(5.5, (sdx / len) * 4.2))
            const baseVy = Math.max(-4.5, Math.min(5.5, (sdy / len) * 4.2))
            for (let k = 0; k < 3; k++) {
              const frac = k / 2
              const sx = Math.max(-2.8, Math.min(2.8, wx + sdx * frac * 0.55))
              const sy = Math.max(-3.2, Math.min(3.7, wy + sdy * frac * 0.55))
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
