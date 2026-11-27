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
const MAX_SPHERES = 16
const SPHERE_RADIUS = 0.18
const BASE_GRAVITY_Y = -5.6
const PRISM_BOUNCE = 0.88
const AR_SCALE = 0.08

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
  hitCooldowns: Map<string, number>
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
  hits: number
  orbitalA?: Node
  orbitalB?: Node
}

export interface EngineCallbacks {
  onStateChange?: () => void
  onLevelComplete?: (levelIndex: number, isFinal: boolean) => void
}

function buildHollowRing(
  radius: number,
  segCount: number,
  segLength: number,
  thickness: number,
  depth: number,
  material: Material,
): Node {
  const ring = new Node()
  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2
    const seg = Mesh.box({
      size: [segLength, thickness, depth],
      position: [Math.cos(a) * radius, Math.sin(a) * radius, 0],
      eulerAngles: [0, 0, (a * 180) / Math.PI + 90],
      material,
    })
    ring.add(seg)
  }
  return ring
}

export class AetherEngine {
  mode: GameMode = "harmony"
  mood: MoodId = "aether"
  levelIndex = 0
  unlockedLevel = 0
  solvedLevels = new Set<number>()
  paused = false
  concertMode = false
  gyroEnabled = false
  inAR = false

  emitter: EmitterSpec = { x: 0, y: 3.6, angle: -90, speed: 3.2, bpm: 92 }
  pieces: PieceSpec[] = []
  selectedPieceId: string | null = null
  levelSolved = false
  totalImpacts = 0
  activeTitle = ""

  private callbacks: EngineCallbacks = {}
  private activeScene: Scene | null = null
  private arContainer: Node | null = null
  private worldRoot: Node | null = null
  private studioStageRoot: Node | null = null
  private emitterNode: Node | null = null
  private emitterNozzle: Node | null = null
  private emitterHalo: Node | null = null
  private previewDots: Mesh[] = []
  private guideNode: Node | null = null
  private guideTarget: GuideTarget | null = null

  private pieceVisuals = new Map<string, PieceVisual>()
  private spheres: SphereActor[] = []
  private nextSphereId = 1
  private nextPieceSeq = 100

  private resonator = new ResonatorCanvas()
  private burstPool: Particles[] = []
  private burstCursor = 0
  private flashLights: Light[] = []
  private flashTimers = [0, 0]

  private touchScene: Scene | null = null
  private touchHandler: ((ev: TouchStartEvent<Node | null>) => void) | null = null

  private spawnTimer = 0
  private timeAccum = 0
  private bloomBoost = 0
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

    if (!isAR) {
      scene.skybox = theme.skyHex
      scene.environmentIntensity = 16000
      scene.camera.exposureCompensation = 0.55
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: { intensity: 0.44, levels: 6, threshold: true },
        vignette: { midPoint: 0.48, feather: 0.58, roundness: 0.55 },
        contrast: 1.07,
        vibrance: 1.16,
      })
    } else {
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: { intensity: 0.36, levels: 5, threshold: true },
      })
    }

    const root = new Node()
    root.name = "aether-world-root"
    if (isAR && arContainer) {
      // Scale ~9m sculpture cleanly down to a 72cm holographic tabletop monument
      root.scale = AR_SCALE
      root.position = [0, 0.38, 0]
      arContainer.add(root)
    } else {
      scene.add(root)
    }
    this.worldRoot = root

    // Key & colored rim lights scaled properly for Studio vs 72cm AR
    const sun = Light.sun({
      direction: [-0.32, -0.84, -0.52],
      intensity: isAR ? 34000 : 36000,
      color: "#e0f2fe",
      shadowsQuality: isAR ? 1 : 1,
      shadowDistance: isAR ? 3.5 : 26,
    })
    const rimRange = isAR ? 2.2 : 16
    const rimPower = isAR ? 120 : 2400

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

    // Dynamic impact flash point lights (scaled for AR vs Studio)
    const flashRange = isAR ? 0.95 : 6.5
    this.flashLights = [0, 1].map(() => {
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

    // Reusable stretch-spark collision burst pool (scales cleanly to AR)
    this.burstPool = [0, 1, 2, 3].map(() => {
      const p = new Particles({
        space: "world",
        rate: 0,
        maxParticles: 72,
        render: "stretch",
        stretch: 0.08 * s,
        blend: "add",
        emissive: 3.4,
        soft: true,
        shape: { type: "sphere", radius: 0.06 * s },
        lifetime: { min: 0.22, max: 0.48 },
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
    this.bindSceneTouch(scene)

    if (!isAR) {
      this.updateCameraFrame(0)
    }

    // Drive simulation via native System (respects Time.paused & scene lifecycle)
    scene.system(AetherSimSystem, { engine: this })
    this.updateKeepAwake()

    // Warm shader variants in background so first flash never hitches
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
    this.pieceVisuals.clear()
    this.previewDots = []
    this.burstPool = []
    this.flashLights = []
    if (this.guideNode) {
      this.guideNode.destroy()
      this.guideNode = null
    }
    if (this.worldRoot) {
      this.worldRoot.destroy()
      this.worldRoot = null
    }
    this.studioStageRoot = null
    this.emitterNode = null
    this.emitterNozzle = null
    this.emitterHalo = null
    this.activeScene = null
  }

  private buildStudioStage(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const stage = new Node()
    stage.name = "studio-stage"

    // Live Canvas-mapped Resonator Backplate (unlit so cosmic nebula & ripples glow vividly)
    const backMat = Material.unlit({
      color: "#ffffff",
      map: this.resonator.canvas,
    })
    const backplate = Mesh.box({
      size: [6.56, 8.86, 0.08],
      position: [0, -0.2, -0.78],
      material: backMat,
    })
    stage.add(backplate)

    // Satin obsidian floor (high roughness avoids harsh circular specular glare)
    const floorMat = Material.lit({
      color: theme.floorHex,
      roughness: 0.62,
      metallic: 0.22,
    })
    const floor = Mesh.box({
      size: [18, 0.24, 14],
      position: [0, -4.92, -1.2],
      material: floorMat,
      receiveShadows: true,
    })
    stage.add(floor)

    // Architectural dark-titanium outer frame + slim luminous inner accent rails
    const pillarMat = Material.lit({
      color: "#0f172a",
      roughness: 0.26,
      metallic: 0.88,
      emissive: [0.06, 0.09, 0.16],
    })
    const neonTrimMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.14,
      metallic: 0.5,
      emissive: theme.primaryHex,
    })

    // Outer dark titanium architectural rails
    stage.add(
      Mesh.box({ size: [0.16, 9.15, 0.36], position: [-3.36, -0.2, -0.28], material: pillarMat }),
      Mesh.box({ size: [0.16, 9.15, 0.36], position: [3.36, -0.2, -0.28], material: pillarMat }),
      Mesh.box({ size: [6.88, 0.16, 0.36], position: [0, 4.3, -0.28], material: pillarMat }),
      Mesh.box({ size: [7.15, 0.22, 0.56], position: [0, -4.72, -0.22], material: pillarMat }),
    )
    // Slim glowing accent inlays on the inner edges
    stage.add(
      Mesh.box({ size: [0.032, 8.86, 0.06], position: [-3.26, -0.2, -0.08], material: neonTrimMat }),
      Mesh.box({ size: [0.032, 8.86, 0.06], position: [3.26, -0.2, -0.08], material: neonTrimMat }),
      Mesh.box({ size: [6.56, 0.032, 0.06], position: [0, 4.21, -0.08], material: neonTrimMat }),
      Mesh.box({ size: [6.56, 0.036, 0.08], position: [0, -4.6, -0.08], material: neonTrimMat }),
    )

    // Gentle upward cosmic stardust
    const dust = new Particles({
      space: "world",
      rate: 10,
      maxParticles: 84,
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

    root.add(stage)
    this.studioStageRoot = stage
  }

  private buildArPedestal(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const pedestal = new Node()
    pedestal.name = "ar-pedestal"

    // Ground shadow-catcher plane so the monument casts real soft shadow onto the user's desk
    const shadowDisc = Mesh.cylinder({
      radius: 4.8,
      edges: 32,
      scale: [1, 0.01, 1],
      position: [0, -4.72, 0],
      receiveShadows: true,
      material: Material.shadow("#00000070"),
    })

    // Delicate glowing holographic base ring grounding the sculpture in AR space
    const holoMat = Material.lit({
      color: theme.primaryHex,
      roughness: 0.15,
      metallic: 0.6,
      emissive: theme.primaryHex,
    })
    const baseRing = buildHollowRing(3.25, 24, 0.65, 0.055, 0.06, holoMat)
    baseRing.position = [0, -4.65, 0]
    baseRing.eulerAngles = [90, 0, 0]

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
      metallic: 0.88,
      emissive: [2.4, 1.9, 0.65],
    })
    const coreMat = Material.lit({
      color: "#ffffff",
      roughness: 0.06,
      metallic: 0.15,
      emissive: theme.sphereEmissive,
    })

    const core = Mesh.sphere({ radius: 0.22, material: coreMat })
    const halo = buildHollowRing(0.36, 16, 0.12, 0.045, 0.09, ringMat)

    const nozzle = new Node()
    const pointer = Mesh.capsule({
      radius: 0.05,
      length: 0.24,
      position: [0.36, 0, 0],
      eulerAngles: [0, 0, -90],
      material: ringMat,
    })
    nozzle.add(pointer)
    nozzle.eulerAngles = [0, 0, this.emitter.angle]

    holder.add(core, halo, nozzle)
    root.add(holder)
    this.emitterNode = holder
    this.emitterNozzle = nozzle
    this.emitterHalo = halo

    // Luminous trajectory preview pearls
    const dotMat = Material.lit({
      color: "#ffffff",
      roughness: 0.1,
      emissive: [1.4, 1.8, 2.4],
    })
    this.previewDots = []
    for (let i = 0; i < 8; i++) {
      const dot = Mesh.sphere({ radius: 0.046 - i * 0.0035, material: dotMat })
      root.add(dot)
      this.previewDots.push(dot)
    }
    this.updatePreviewDots()
  }

  private updatePreviewDots(): void {
    if (!this.previewDots.length) return
    const rad = this.emitter.angle * DEG2RAD
    const vx = Math.cos(rad) * this.emitter.speed
    const vy = Math.sin(rad) * this.emitter.speed
    for (let i = 0; i < this.previewDots.length; i++) {
      const t = (i + 1) * 0.085
      const px = this.emitter.x + vx * t
      const py = this.emitter.y + vy * t + 0.5 * BASE_GRAVITY_Y * t * t
      this.previewDots[i].position = [px, py, -0.06]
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
      emissive: [1.5, 2.4, 3.0],
    })
    // Crisp glowing dashed silhouette frame showing where to slide the prism
    const topEdge = Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, halfH + 0.04, 0], material: ghostMat })
    const botEdge = Mesh.box({ size: [halfW * 2, 0.032, 0.05], position: [0, -(halfH + 0.04), 0], material: ghostMat })
    const leftEdge = Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [-halfW, 0, 0], material: ghostMat })
    const rightEdge = Mesh.box({ size: [0.035, halfH * 2.8, 0.05], position: [halfW, 0, 0], material: ghostMat })
    holder.add(topEdge, botEdge, leftEdge, rightEdge)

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
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
    this.callbacks.onStateChange?.()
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
    toast("Наклоняй телефон, чтобы управлять гравитацией!")
    this.callbacks.onStateChange?.()
    return true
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
    const vis = this.pieceVisuals.get(p.id)
    if (vis) {
      vis.root.destroy()
      this.pieceVisuals.delete(p.id)
    }
    this.pieces = this.pieces.filter((item) => item.id !== p.id)
    this.selectedPieceId = null
    soundEngine.playUiTick()
    this.callbacks.onStateChange?.()
  }

  private syncSceneState(): void {
    this.clearSpheres()
    this.spawnTimer = 0.14
    if (this.emitterNode) {
      this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
    }
    if (this.emitterNozzle) {
      this.emitterNozzle.eulerAngles = [0, 0, this.emitter.angle]
    }
    this.updatePreviewDots()
    this.rebuildAllPieces()
    this.rebuildGuideVisual()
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
    let emissive: [number, number, number] =
      this.mood === "neon"
        ? [0.35, 2.15, 2.75]
        : this.mood === "zen"
          ? [0.32, 2.05, 1.35]
          : [0.45, 1.55, 2.65]
    if (spec.kind === "bumper") {
      colorHex = theme.secondaryHex
      emissive =
        this.mood === "neon"
          ? [2.9, 0.35, 1.45]
          : this.mood === "zen"
            ? [2.6, 1.25, 0.35]
            : [2.2, 0.55, 2.4]
    } else if (spec.kind === "well") {
      colorHex = "#7c3aed"
      emissive = [1.3, 0.55, 2.9]
    } else if (spec.kind === "splitter") {
      colorHex = theme.accentHex
      emissive = [2.6, 1.9, 0.45]
    } else if (spec.kind === "ring") {
      colorHex = theme.ringHex
      emissive = [1.2, 1.0, 0.3]
    } else if (spec.kind === "wall") {
      colorHex = "#1e293b"
      emissive = [0.1, 0.14, 0.24]
    }

    const baseMat = Material.lit({
      color: colorHex,
      roughness: spec.kind === "wall" ? 0.42 : 0.12,
      metallic: spec.kind === "wall" ? 0.85 : 0.48,
      emissive,
    })
    const glowMat = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.5,
      emissive: [3.2, 3.0, 2.4],
    })

    let mainMesh: Mesh
    let baseScale: [number, number, number] = [1, 1, 1]
    let ringSegments: Mesh[] | undefined
    let ringDimMat: Material | undefined
    let ringLitMat: Material | undefined
    let orbitalA: Node | undefined
    let orbitalB: Node | undefined
    let rotateHandle: Mesh | undefined

    if (spec.kind === "prism" || spec.kind === "wall") {
      const halfW = (spec.kind === "wall" ? 0.95 : 0.82) * size
      const halfH = spec.kind === "wall" ? 0.13 : 0.105
      mainMesh = Mesh.box({
        size: [halfW * 2, halfH * 2, 0.36],
        material: baseMat,
        castShadows: true,
      })
      const capMat = Material.lit({
        color: spec.locked ? "#475569" : "#fef3c7",
        roughness: 0.16,
        metallic: 0.92,
        emissive: spec.locked ? [0.06, 0.09, 0.15] : [1.4, 1.1, 0.45],
      })
      const leftCap = Mesh.box({ size: [0.08, halfH * 2.45, 0.44], position: [-halfW, 0, 0], material: capMat })
      const rightCap = Mesh.box({ size: [0.08, halfH * 2.45, 0.44], position: [halfW, 0, 0], material: capMat })
      root.add(mainMesh, leftCap, rightCap)

      // Crisp specular highlight rail along the top bouncing face of prisms
      if (spec.kind === "prism") {
        const edgeMat = Material.lit({
          color: "#ffffff",
          roughness: 0.08,
          emissive: [1.8, 2.4, 3.2],
        })
        const topRail = Mesh.box({
          size: [halfW * 1.9, 0.028, 0.4],
          position: [0, halfH + 0.01, 0],
          material: edgeMat,
        })
        root.add(topRail)
      }
    } else if (spec.kind === "bumper") {
      const r = 0.42 * size
      baseScale = [1, 0.3, 1]
      mainMesh = Mesh.cylinder({
        radius: r,
        edges: 24,
        scale: baseScale,
        eulerAngles: [90, 0, 0],
        material: baseMat,
        castShadows: true,
      })
      // Metallic chamfered rim + elevated luminous core dome
      const rimMat = Material.lit({
        color: "#f8fafc",
        roughness: 0.18,
        metallic: 0.9,
        emissive: [0.9, 0.4, 1.2],
      })
      const bezel = buildHollowRing(r * 1.04, 18, 0.11 * size, 0.04, 0.16, rimMat)
      const core = Mesh.sphere({ radius: r * 0.44, position: [0, 0, 0.12], material: glowMat })
      root.add(mainMesh, bezel, core)
    } else if (spec.kind === "well") {
      // Dark singularity core + two tilted glowing circular astrolabe orbital rings
      mainMesh = Mesh.sphere({
        radius: 0.24 * size,
        material: Material.lit({
          color: "#090418",
          roughness: 0.08,
          metallic: 0.9,
          emissive: [0.55, 0.2, 1.4],
        }),
      })
      const ringMatA = Material.lit({
        color: "#c4b5fd",
        roughness: 0.12,
        metallic: 0.7,
        emissive: [1.8, 1.0, 3.4],
      })
      const ringMatB = Material.lit({
        color: theme.primaryHex,
        roughness: 0.12,
        metallic: 0.7,
        emissive: [0.8, 2.2, 3.4],
      })
      orbitalA = buildHollowRing(0.48 * size, 16, 0.15 * size, 0.032, 0.032, ringMatA)
      orbitalB = buildHollowRing(0.64 * size, 16, 0.17 * size, 0.026, 0.026, ringMatB)
      root.add(mainMesh, orbitalA, orbitalB)
    } else if (spec.kind === "splitter") {
      mainMesh = Mesh.box({
        size: [0.42 * size, 0.42 * size, 0.42 * size],
        eulerAngles: [35, 45, 45],
        material: baseMat,
        castShadows: true,
      })
      const halo = buildHollowRing(0.46 * size, 8, 0.24 * size, 0.035, 0.06, glowMat)
      root.add(mainMesh, halo)
    } else {
      // Harmonic Ring: golden core + 12 crystalline crown segments that ignite with HDR emissive
      mainMesh = Mesh.sphere({
        radius: 0.13,
        material: Material.lit({
          color: "#fef08a",
          roughness: 0.1,
          emissive: [1.6, 1.3, 0.35],
        }),
      })
      root.add(mainMesh)
      ringSegments = []
      ringDimMat = Material.lit({
        color: "#475569",
        roughness: 0.22,
        metallic: 0.75,
        emissive: [0.18, 0.24, 0.36],
      })
      ringLitMat = Material.lit({
        color: "#fef08a",
        roughness: 0.1,
        metallic: 0.6,
        emissive: [3.2, 2.5, 0.55],
      })
      const segCount = 12
      const ringR = 0.56 * size
      const startLit = this.mode === "sandbox"
      for (let i = 0; i < segCount; i++) {
        const a = (i / segCount) * Math.PI * 2
        const seg = Mesh.box({
          size: [0.22 * size, 0.075, 0.18],
          position: [Math.cos(a) * ringR, Math.sin(a) * ringR, 0],
          eulerAngles: [0, 0, (a * 180) / Math.PI + 90],
          material: startLit ? ringLitMat : ringDimMat,
        })
        root.add(seg)
        ringSegments.push(seg)
      }
    }

    // Sleek hollow selection halo (replaces bulky opaque solid cylinder)
    const selMat = Material.lit({
      color: "#38bdf8",
      roughness: 0.1,
      emissive: [1.2, 2.6, 3.8],
    })
    const selRadius = spec.kind === "prism" ? 0.96 * size : 0.74 * size
    const selectionRing = buildHollowRing(selRadius, 20, 0.16, 0.032, 0.04, selMat)
    selectionRing.position = [0, 0, -0.14]
    selectionRing.visible = false
    root.add(selectionRing)

    // Direct on-canvas golden rotate handle for rotatable pieces
    if (!spec.locked && (spec.kind === "prism" || spec.kind === "splitter")) {
      const handleOffset = spec.kind === "prism" ? 0.82 * size + 0.34 : 0.68 * size
      const handleMat = Material.lit({
        color: "#fde047",
        roughness: 0.1,
        metallic: 0.5,
        emissive: [3.2, 2.4, 0.4],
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

    const mat = Material.lit({
      color: "#ffffff",
      roughness: 0.04,
      metallic: 0.15,
      emissive: splitGen > 0 ? [3.6, 2.8, 0.85] : theme.sphereEmissive,
    })

    const mesh = Mesh.sphere({
      radius: SPHERE_RADIUS,
      position: [x, y, 0],
      material: mat,
      castShadows: this.inAR,
    })
    this.worldRoot.add(mesh)

    // Silky luminous HDR ribbon trail (attached after worldRoot.add so head starts at real spawn pos)
    const ribbon = new Trail({
      time: 0.48,
      width: curve(0.32 * s).to(0),
      opacity: curve(0.95).to(0),
      minDistance: 0.04 * s,
      maxPoints: 96,
      smooth: true,
      blend: "add",
      emissive: 3.6,
      color: splitGen > 0 ? theme.accentHex : theme.primaryHex,
    })
    mesh.add(ribbon)

    // Soft additive comet wake ensures rich luminous tail across all render paths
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

    const actor: SphereActor = {
      id: this.nextSphereId++,
      node: mesh,
      x,
      y,
      vx: initVx,
      vy: initVy,
      age: 0,
      splitGen,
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

  private triggerVisualImpact(x: number, y: number, normPitch: number, hexColor?: string): void {
    this.resonator.addImpact(x, y, normPitch, hexColor)
    this.bloomBoost = Math.min(0.24, this.bloomBoost + 0.065)

    if (this.burstPool.length > 0) {
      const b = this.burstPool[this.burstCursor % this.burstPool.length]
      this.burstCursor++
      b.position = [x, y, 0.08]
      b.spawn(18)
    }
    const fIdx = this.burstCursor % this.flashLights.length
    const fl = this.flashLights[fIdx]
    if (fl) {
      fl.position = [x, y, 0.85]
      fl.intensity = this.inAR ? 180 : 3200
      this.flashTimers[fIdx] = 1.0
    }
  }

  step(rawDt: number): void {
    if (!this.activeScene || !this.worldRoot) return
    const dt = Math.min(0.033, Math.max(0.001, rawDt))
    this.timeAccum += dt

    if (!this.paused) {
      // Properly calibrated screen-space gyroscope gravity (zero jump when upright!)
      let gx = 0
      let gy = BASE_GRAVITY_Y
      if (this.gyroEnabled && device.motion.enabled) {
        const mg = device.motion.gravity
        if (Math.abs(mg.x) + Math.abs(mg.y) + Math.abs(mg.z) > 0.01) {
          gx = Math.max(-4.8, Math.min(4.8, mg.x * 5.6))
          gy = Math.max(-7.2, Math.min(-1.6, -mg.y * 5.6))
        }
      }

      // Beat-synced sphere emission
      const beatInterval = 60 / Math.max(40, this.emitter.bpm)
      this.spawnTimer -= dt
      if (this.spawnTimer <= 0) {
        this.spawnTimer = beatInterval
        this.spawnSphere()
      }

      this.stepSpheres(dt, gx, gy)
    }

    // Subtle emitter halo rotation
    if (this.emitterHalo) {
      this.emitterHalo.eulerAngles = [0, 0, this.timeAccum * 36]
    }

    // Animate contraption pulses (preserving per-piece baseScale!) & orbitals
    for (const vis of this.pieceVisuals.values()) {
      if (vis.pulse > 0.005) {
        vis.pulse = Math.max(0, vis.pulse - dt * 4.2)
        const f = 1 + vis.pulse * 0.2
        vis.mainMesh.scale = [vis.baseScale[0] * f, vis.baseScale[1] * f, vis.baseScale[2] * f]
      } else {
        vis.mainMesh.scale = vis.baseScale
      }
      if (vis.orbitalA && vis.orbitalB) {
        vis.orbitalA.eulerAngles = [58, this.timeAccum * 95, this.timeAccum * 40]
        vis.orbitalB.eulerAngles = [-54, -this.timeAccum * 75, this.timeAccum * 110]
      }
      if (vis.spec.kind === "splitter") {
        vis.mainMesh.eulerAngles = [35, this.timeAccum * 72, 45]
      }
      if (vis.selectionRing.visible) {
        vis.selectionRing.eulerAngles = [0, 0, this.timeAccum * 28]
      }
    }

    this.updateGuideVisibility()

    const maxFlash = this.inAR ? 180 : 3200
    for (let i = 0; i < this.flashLights.length; i++) {
      if (this.flashTimers[i] > 0) {
        this.flashTimers[i] = Math.max(0, this.flashTimers[i] - dt * 6.5)
        this.flashLights[i].intensity = this.flashTimers[i] * maxFlash
      }
    }

    if (this.bloomBoost > 0.002) {
      this.bloomBoost = Math.max(0, this.bloomBoost - dt * 0.45)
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

      // Single deterministic 2.5D integration on Z = 0
      let sx = sp.x
      let sy = sp.y
      let vx = sp.vx + gx * dt
      let vy = sp.vy + gy * dt

      // Continuous Gravity Wells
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
            this.triggerVisualImpact(vis.spec.x, vis.spec.y, np, "#a855f7")
            this.totalImpacts++
          }
        }
      }

      sx += vx * dt
      sy += vy * dt

      // Side crystal frame wall bounces
      if (sx < -3.08) {
        sx = -3.08
        vx = Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex)
      } else if (sx > 3.08) {
        sx = 3.08
        vx = -Math.abs(vx) * 0.88
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy), undefined, this.inAR, this.getArWorldPos(sx, sy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex)
      }

      // Top ceiling bounce
      if (sy > 4.08) {
        sy = 4.08
        vy = -Math.abs(vy) * 0.82
      }

      // Contraption collisions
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
            this.triggerVisualImpact(sx, sy, np, p.kind === "wall" ? "#64748b" : theme.primaryHex)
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
            this.triggerVisualImpact(sx, sy, np, theme.secondaryHex)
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
            this.triggerVisualImpact(p.x, p.y, np, theme.accentHex)
            this.totalImpacts++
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
            this.triggerVisualImpact(p.x, p.y, np, theme.ringHex)
            this.totalImpacts++
            this.checkHarmonyCompletion()
          }
        }
      }

      // Clamp maximum velocity so motion stays musical & readable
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
    this.solvedLevels.add(this.levelIndex)
    localStorage.setItem(STORAGE_SOLVED_KEY, JSON.stringify([...this.solvedLevels]))
    if (this.levelIndex + 1 > this.unlockedLevel && this.levelIndex + 1 < HARMONY_LEVELS.length) {
      this.unlockedLevel = this.levelIndex + 1
      localStorage.setItem(STORAGE_LEVEL_KEY, String(this.unlockedLevel))
    }
    soundEngine.playVictory()
    for (const r of rings) {
      this.triggerVisualImpact(r.spec.x, r.spec.y, 0.95, "#fde047")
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

    const baseDist = aspect < 0.65 ? 7.55 / Math.max(0.38, aspect) : 12.2
    const dist = Math.min(18.2, Math.max(11.4, baseDist))

    if (this.concertMode) {
      const swayA = Math.sin(this.timeAccum * 0.46) * 0.38
      const swayB = Math.cos(this.timeAccum * 0.29) * 0.18
      const cx = Math.sin(swayA) * (dist * 0.9)
      const cz = Math.cos(swayA) * (dist * 0.9)
      const cy = 0.2 + swayB * 2.1
      cam.position = [cx, cy, cz]
      cam.lookAt([0, -0.15, 0])
      return
    }

    this.camOrbitX += (this.targetOrbitX - this.camOrbitX) * Math.min(1, dt * 8)
    this.camOrbitY += (this.targetOrbitY - this.camOrbitY) * Math.min(1, dt * 8)
    const idleX = Math.sin(this.timeAccum * 0.5) * 0.22
    const idleY = Math.cos(this.timeAccum * 0.38) * 0.14

    cam.position = [this.camOrbitX * 2.4 + idleX, -0.05 + this.camOrbitY * 1.8 + idleY, dist]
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

      // 1. Check direct Rotate Handle of currently selected prism/splitter
      if (this.selectedPieceId) {
        const selVis = this.pieceVisuals.get(this.selectedPieceId)
        if (selVis && selVis.rotateHandle && selVis.rotateHandle.visible && !selVis.spec.locked) {
          const offset = selVis.spec.kind === "prism" ? 0.82 * (selVis.spec.size ?? 1) + 0.34 : 0.68 * (selVis.spec.size ?? 1)
          const rad = selVis.spec.angle * DEG2RAD
          const hx = selVis.spec.x + Math.cos(rad) * offset
          const hy = selVis.spec.y + Math.sin(rad) * offset
          if (Math.hypot(wx - hx, wy - hy) < 0.48) {
            let lastStep = Math.round(selVis.spec.angle / 10)
            ev.track({
              onMove: (m) => {
                const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
                if (!mpt) return
                const deg = Math.round(Math.atan2(mpt[1] - selVis.spec.y, mpt[0] - selVis.spec.x) * RAD2DEG)
                selVis.spec.angle = deg
                selVis.root.eulerAngles = [0, 0, deg]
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

      // 3. Pick closest unlocked contraption within thumb radius
      let picked: PieceVisual | null = null
      let bestDist = 0.82
      for (const vis of this.pieceVisuals.values()) {
        if (vis.spec.locked) continue
        const d = Math.hypot(wx - vis.spec.x, wy - vis.spec.y)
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

        ev.track({
          onMove: (m) => {
            const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
            if (!mpt) return
            const nx = Math.max(-2.75, Math.min(2.75, mpt[0] + grabOffsetX))
            const ny = Math.max(-3.65, Math.min(3.35, mpt[1] + grabOffsetY))
            targetVis.spec.x = nx
            targetVis.spec.y = ny
            targetVis.root.position = [nx, ny, 0]
          },
        })
        return
      }

      // 4. Empty space: tap drops sphere, fast swipe strums a 3-note arpeggio fan, slow drag orbits 3D view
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
            // Instant musical sphere tap
            const cx = Math.max(-2.85, Math.min(2.85, wx))
            const cy = Math.max(-3.4, Math.min(3.85, wy))
            this.spawnSphere(cx, cy, 0, -1.2, 0)
            const np = soundEngine.playImpact("prism", [cx, cy, 0], 5.5)
            this.triggerVisualImpact(cx, cy, np)
          } else if (movedDist > 42 && speedPx > 340) {
            // Strum gesture: launch a 3-sphere melodic arpeggio fan along the swipe!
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
            this.triggerVisualImpact(wx, wy, np, MOOD_THEMES[this.mood].accentHex)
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
