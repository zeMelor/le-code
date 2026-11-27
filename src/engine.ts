import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { soundEngine } from "./sound"
import {
  MOOD_THEMES,
  type EmitterSpec,
  type GameMode,
  type MoodId,
  type PieceKind,
  type PieceSpec,
} from "./types"
import { ResonatorCanvas } from "./visualizer"

const STORAGE_LEVEL_KEY = "aether.unlockedLevel.v1"
const MAX_SPHERES = 16
const SPHERE_RADIUS = 0.18
const BASE_GRAVITY_Y = -5.6

interface SphereActor {
  id: number
  node: With<Mesh, Physics | Shape>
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
  baseMat: Material
  glowMat: Material
  selectionRing: Mesh
  pulse: number
  ringSegments?: Mesh[]
  ringSegmentMats?: Material[]
  hits: number
  orbitalA?: Mesh
  orbitalB?: Mesh
}

export interface EngineCallbacks {
  onStateChange?: () => void
  onLevelComplete?: (levelIndex: number, isFinal: boolean) => void
}

export class AetherEngine {
  mode: GameMode = "harmony"
  mood: MoodId = "aether"
  levelIndex = 0
  unlockedLevel = 0
  paused = false
  concertMode = false
  gyroEnabled = false
  inAR = false

  emitter: EmitterSpec = { x: 0, y: 3.6, angle: -90, speed: 3.4, bpm: 92 }
  pieces: PieceSpec[] = []
  selectedPieceId: string | null = null
  levelSolved = false
  totalImpacts = 0

  private callbacks: EngineCallbacks = {}
  private activeScene: Scene | null = null
  private worldRoot: Node | null = null
  private studioStageRoot: Node | null = null
  private emitterNode: Node | null = null
  private emitterNozzle: Node | null = null
  private previewDots: Mesh[] = []

  private pieceVisuals = new Map<string, PieceVisual>()
  private spheres: SphereActor[] = []
  private nextSphereId = 1
  private nextPieceSeq = 100

  private resonator = new ResonatorCanvas()
  private burstPool: Particles[] = []
  private burstCursor = 0
  private flashLights: Light[] = []
  private flashTimers = [0, 0]

  private spawnTimer = 0
  private timeAccum = 0
  private camOrbitX = 0
  private camOrbitY = 0
  private targetOrbitX = 0
  private targetOrbitY = 0
  private loopId: number | null = null

  constructor(callbacks?: EngineCallbacks) {
    if (callbacks) this.callbacks = callbacks
    const saved = localStorage.getItem(STORAGE_LEVEL_KEY)
    if (saved) {
      const parsed = parseInt(saved, 10)
      if (!Number.isNaN(parsed) && parsed >= 0) {
        this.unlockedLevel = Math.min(HARMONY_LEVELS.length - 1, parsed)
      }
    }
    Physics.configure({ gravity: [0, BASE_GRAVITY_Y, 0], maxBodies: 512 })
  }

  setCallbacks(cb: EngineCallbacks): void {
    this.callbacks = cb
  }

  /** Attach the simulation to either the 3D Studio Scene or an ARScene */
  mount(scene: Scene, isAR: boolean, arContainer?: Node): void {
    this.unmount()
    this.activeScene = scene
    this.inAR = isAR

    const theme = MOOD_THEMES[this.mood]
    if (!isAR) {
      scene.skybox = theme.skyHex
      scene.environmentIntensity = 18000
      scene.camera.exposureCompensation = 0.65
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: { intensity: 0.42, levels: 6, threshold: true },
        vignette: { midPoint: 0.45, feather: 0.55, roundness: 0.5 },
        contrast: 1.06,
        vibrance: 1.12,
      })
    } else {
      scene.postProcessing.apply({
        toneMapping: "neutral",
        bloom: { intensity: 0.34, levels: 5, threshold: true },
      })
    }

    const root = new Node()
    root.name = "aether-world-root"
    if (isAR && arContainer) {
      // Scale ~9m sculpture down to a 72cm holographic tabletop kinetic monument
      root.scale = 0.08
      root.position = [0, 0.38, 0]
      arContainer.add(root)
    } else {
      scene.add(root)
    }
    this.worldRoot = root

    // Key & rim lighting
    const sun = Light.sun({
      direction: [-0.35, -0.82, -0.55],
      intensity: isAR ? 32000 : 42000,
      color: "#e0f2fe",
      shadowsQuality: isAR ? 0 : 1,
      shadowDistance: 28,
    })
    const rimLeft = Light.point({
      intensity: 2600,
      range: 16,
      color: theme.primaryHex,
      baked: false,
    })
    rimLeft.position = [-4.2, 2.2, 3.2]

    const rimRight = Light.point({
      intensity: 2400,
      range: 16,
      color: theme.secondaryHex,
      baked: false,
    })
    rimRight.position = [4.2, -1.8, 3.2]
    root.add(sun, rimLeft, rimRight)

    // Dynamic impact flash point lights
    this.flashLights = [0, 1].map(() => {
      const fl = Light.point({
        intensity: 0,
        range: 6.5,
        color: theme.accentHex,
        baked: false,
      })
      fl.position = [0, 0, 0.8]
      root.add(fl)
      return fl
    })

    // Studio architecture (hidden in AR so real world shines through)
    if (!isAR) {
      this.buildStudioStage(root)
    }

    // Reusable collision particle burst pool
    this.burstPool = [0, 1, 2, 3].map(() => {
      const p = new Particles({
        space: "world",
        rate: 0,
        maxParticles: 64,
        blend: "add",
        emissive: 2.6,
        soft: true,
        shape: { type: "sphere", radius: 0.08 },
        lifetime: { min: 0.28, max: 0.55 },
        size: curve(0.16).from(1).to(0.12),
        opacity: curve(0.95).fade(0.05, 0.75),
        drag: 2.2,
        gravity: 2.2,
        startVelocity: { speed: { min: 1.8, max: 4.4 } },
        color: theme.accentHex,
      })
      root.add(p)
      return p
    })

    this.buildEmitterVisual(root)
    this.rebuildAllPieces()
    this.bindSceneTouch(scene)

    if (!isAR) {
      this.updateCameraFrame(0)
    }

    if (this.loopId === null) {
      this.loopId = setLoop((dt) => this.step(dt))
    }
  }

  unmount(): void {
    this.clearSpheres()
    this.pieceVisuals.clear()
    this.previewDots = []
    this.burstPool = []
    this.flashLights = []
    if (this.worldRoot) {
      this.worldRoot.destroy()
      this.worldRoot = null
    }
    this.studioStageRoot = null
    this.emitterNode = null
    this.emitterNozzle = null
    this.activeScene = null
  }

  private buildStudioStage(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const stage = new Node()
    stage.name = "studio-stage"

    // Live Canvas-mapped Resonator Backplate
    const backMat = Material.lit({
      color: "#ffffff",
      map: this.resonator.canvas,
      roughness: 0.24,
      metallic: 0.35,
      emissive: "#111a2e",
    })
    const backplate = Mesh.box({
      size: [6.7, 9.0, 0.08],
      position: [0, -0.2, -0.72],
      material: backMat,
      receiveShadows: true,
    })
    stage.add(backplate)

    // Glossy obsidian floor for spatial depth & reflections
    const floorMat = Material.lit({
      color: theme.floorHex,
      roughness: 0.12,
      metallic: 0.78,
    })
    const floor = Mesh.box({
      size: [18, 0.24, 14],
      position: [0, -4.85, -1.2],
      material: floorMat,
      receiveShadows: true,
    })
    stage.add(floor)

    // Glowing crystalline side & top frame rails
    const frameMat = Material.lit({
      color: "#1e293b",
      roughness: 0.18,
      metallic: 0.85,
      emissive: theme.primaryHex,
    })
    const leftPillar = Mesh.box({ size: [0.07, 8.9, 0.18], position: [-3.32, -0.2, -0.15], material: frameMat })
    const rightPillar = Mesh.box({ size: [0.07, 8.9, 0.18], position: [3.32, -0.2, -0.15], material: frameMat })
    const topArch = Mesh.box({ size: [6.72, 0.07, 0.18], position: [0, 4.25, -0.15], material: frameMat })
    const bottomSill = Mesh.box({ size: [6.72, 0.07, 0.24], position: [0, -4.65, -0.15], material: frameMat })
    stage.add(leftPillar, rightPillar, topArch, bottomSill)

    // Subtle upward ambient stardust
    const dust = new Particles({
      space: "world",
      rate: 10,
      maxParticles: 90,
      blend: "add",
      emissive: 1.4,
      soft: true,
      shape: { type: "box", min: [-3.1, -0.2, -0.2], max: [3.1, 0.2, 0.2] },
      lifetime: { min: 3.5, max: 6.0 },
      size: curve(0.075).from(0.5).to(1.0),
      opacity: curve(0.42).fade(0.2, 0.5),
      startVelocity: { dir: [0, 1, 0], speed: { min: 0.28, max: 0.68 }, spread: 0.32 },
      color: theme.primaryHex,
    })
    dust.position = [0, -4.2, -0.35]
    stage.add(dust)

    root.add(stage)
    this.studioStageRoot = stage
  }

  private buildEmitterVisual(root: Node): void {
    const theme = MOOD_THEMES[this.mood]
    const holder = new Node()
    holder.name = "emitter-root"
    holder.position = [this.emitter.x, this.emitter.y, 0]

    const ringMat = Material.lit({
      color: "#fef3c7",
      roughness: 0.15,
      metallic: 0.85,
      emissive: [2.2, 1.8, 0.7],
    })
    const coreMat = Material.lit({
      color: "#ffffff",
      roughness: 0.08,
      metallic: 0.2,
      emissive: theme.sphereEmissive,
    })

    const core = Mesh.sphere({ radius: 0.24, material: coreMat })
    const halo = Mesh.cylinder({
      radius: 0.38,
      edges: 20,
      scale: [1, 0.08, 1],
      eulerAngles: [90, 0, 0],
      material: ringMat,
    })
    const nozzle = new Node()
    const pointer = Mesh.capsule({
      radius: 0.055,
      length: 0.28,
      position: [0.34, 0, 0],
      eulerAngles: [0, 0, -90],
      material: ringMat,
    })
    nozzle.add(pointer)
    nozzle.eulerAngles = [0, 0, this.emitter.angle]

    holder.add(core, halo, nozzle)
    holder.aspect(Shape, { sphere: 0.42 })
    holder.aspect(Physics, { motion: "kinematic" })

    root.add(holder)
    this.emitterNode = holder
    this.emitterNozzle = nozzle

    // Trajectory guide pearls
    const dotMat = Material.unlit({
      color: "#ffffff66",
      transparent: true,
    })
    this.previewDots = []
    for (let i = 0; i < 7; i++) {
      const dot = Mesh.sphere({ radius: 0.042 - i * 0.003, material: dotMat })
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
      this.previewDots[i].position = [px, py, -0.08]
    }
  }

  loadHarmonyLevel(idx: number): void {
    const safeIdx = Math.max(0, Math.min(HARMONY_LEVELS.length - 1, idx))
    const def = HARMONY_LEVELS[safeIdx]
    this.mode = "harmony"
    this.levelIndex = safeIdx
    this.levelSolved = false
    this.selectedPieceId = null
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p }))
    this.setMood(def.mood, false)
    this.syncSceneState()
    console.log(`AETHER:level=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadPreset(presetIndex: number): void {
    const def = SANDBOX_PRESETS[presetIndex % SANDBOX_PRESETS.length]
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.emitter = { ...def.emitter }
    this.pieces = def.pieces.map((p) => ({ ...p, locked: false }))
    this.setMood(def.mood, false)
    this.syncSceneState()
    console.log(`AETHER:preset=${def.id}`)
    this.callbacks.onStateChange?.()
  }

  loadCustomPatch(mood: MoodId, emitter: EmitterSpec, pieces: PieceSpec[]): void {
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.emitter = { ...emitter }
    this.pieces = pieces.map((p) => ({ ...p, locked: false }))
    this.setMood(mood, false)
    this.syncSceneState()
    this.callbacks.onStateChange?.()
  }

  clearSandbox(): void {
    this.mode = "sandbox"
    this.levelSolved = false
    this.selectedPieceId = null
    this.pieces = []
    this.clearSpheres()
    this.rebuildAllPieces()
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
      this.mount(this.activeScene, this.inAR)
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
      Physics.configure({ gravity: [0, BASE_GRAVITY_Y, 0] })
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
    toast("Наклоняй телефон, чтобы управлять гравитацией!")
    this.callbacks.onStateChange?.()
    return true
  }

  addPiece(kind: PieceKind): PieceSpec {
    this.nextPieceSeq++
    const id = `u${this.nextPieceSeq}`
    // Find a clean spot near center with slight offset
    const jitterX = ((this.nextPieceSeq % 5) - 2) * 0.42
    const jitterY = ((this.nextPieceSeq % 3) - 1) * 0.55
    const spec: PieceSpec = {
      id,
      kind,
      x: jitterX,
      y: jitterY,
      angle: kind === "prism" ? -20 : 0,
      size: 1.05,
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
    soundEngine.playImpact(kind, [spec.x, spec.y, 0], 6.0)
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
    soundEngine.playImpact(p.kind, [p.x, p.y, 0], 7.0, p.noteIndex)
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
    this.spawnTimer = 0.15
    if (this.emitterNode) {
      this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
    }
    if (this.emitterNozzle) {
      this.emitterNozzle.eulerAngles = [0, 0, this.emitter.angle]
    }
    this.updatePreviewDots()
    this.rebuildAllPieces()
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
    let emissive: [number, number, number] = [0.45, 1.35, 2.2]
    if (spec.kind === "bumper") {
      colorHex = theme.secondaryHex
      emissive = [2.2, 0.55, 1.8]
    } else if (spec.kind === "well") {
      colorHex = "#8b5cf6"
      emissive = [1.2, 0.5, 2.6]
    } else if (spec.kind === "splitter") {
      colorHex = theme.accentHex
      emissive = [2.4, 1.8, 0.45]
    } else if (spec.kind === "ring") {
      colorHex = theme.ringHex
      emissive = [0.6, 0.55, 0.25]
    } else if (spec.kind === "wall") {
      colorHex = "#334155"
      emissive = [0.12, 0.18, 0.28]
    }

    const baseMat = Material.lit({
      color: colorHex,
      roughness: spec.kind === "wall" ? 0.45 : 0.14,
      metallic: spec.kind === "wall" ? 0.82 : 0.42,
      emissive,
    })
    const glowMat = Material.lit({
      color: "#ffffff",
      roughness: 0.1,
      metallic: 0.65,
      emissive: [2.8, 2.8, 2.8],
    })

    let mainMesh: Mesh
    let ringSegments: Mesh[] | undefined
    let ringSegmentMats: Material[] | undefined
    let orbitalA: Mesh | undefined
    let orbitalB: Mesh | undefined

    if (spec.kind === "prism" || spec.kind === "wall") {
      const halfW = (spec.kind === "wall" ? 0.95 : 0.82) * size
      const halfH = spec.kind === "wall" ? 0.13 : 0.105
      mainMesh = Mesh.box({
        size: [halfW * 2, halfH * 2, 0.42],
        material: baseMat,
        castShadows: true,
      })
      const capMat = Material.lit({
        color: spec.locked ? "#475569" : "#f8fafc",
        roughness: 0.2,
        metallic: 0.9,
        emissive: spec.locked ? [0.05, 0.08, 0.12] : [0.9, 0.85, 0.5],
      })
      const leftCap = Mesh.box({ size: [0.08, halfH * 2.35, 0.48], position: [-halfW, 0, 0], material: capMat })
      const rightCap = Mesh.box({ size: [0.08, halfH * 2.35, 0.48], position: [halfW, 0, 0], material: capMat })
      root.add(mainMesh, leftCap, rightCap)
      root.aspect(Shape, { box: [halfW + 0.12, halfH + 0.18, 0.35] })
      root.aspect(Physics, { motion: "kinematic" })
    } else if (spec.kind === "bumper") {
      const r = 0.42 * size
      mainMesh = Mesh.cylinder({
        radius: r,
        edges: 18,
        scale: [1, 0.34, 1],
        eulerAngles: [90, 0, 0],
        material: baseMat,
        castShadows: true,
      })
      const core = Mesh.sphere({ radius: r * 0.46, material: glowMat })
      root.add(mainMesh, core)
      root.aspect(Shape, { sphere: r + 0.14 })
      root.aspect(Physics, { motion: "kinematic" })
    } else if (spec.kind === "well") {
      mainMesh = Mesh.sphere({ radius: 0.28 * size, material: baseMat })
      const ringMat = Material.lit({
        color: "#c4b5fd",
        roughness: 0.15,
        metallic: 0.75,
        emissive: [1.6, 0.9, 3.1],
      })
      orbitalA = Mesh.box({ size: [0.95 * size, 0.04, 0.04], material: ringMat })
      orbitalB = Mesh.box({ size: [0.04, 0.95 * size, 0.04], material: ringMat })
      root.add(mainMesh, orbitalA, orbitalB)
      root.aspect(Shape, { sphere: 0.55 * size })
      root.aspect(Trigger)
    } else if (spec.kind === "splitter") {
      mainMesh = Mesh.box({
        size: [0.44 * size, 0.44 * size, 0.44 * size],
        eulerAngles: [35, 45, 45],
        material: baseMat,
      })
      const halo = Mesh.box({
        size: [0.62 * size, 0.62 * size, 0.06],
        eulerAngles: [0, 0, 45],
        material: glowMat,
      })
      root.add(mainMesh, halo)
      root.aspect(Shape, { sphere: 0.48 * size })
      root.aspect(Trigger)
    } else {
      // Harmonic Ring built from 12 crystalline crown segments
      mainMesh = Mesh.sphere({
        radius: 0.13,
        material: Material.lit({
          color: "#fef08a",
          roughness: 0.1,
          emissive: [1.4, 1.2, 0.4],
        }),
      })
      root.add(mainMesh)
      ringSegments = []
      ringSegmentMats = []
      const segCount = 12
      const ringR = 0.56 * size
      for (let i = 0; i < segCount; i++) {
        const a = (i / segCount) * Math.PI * 2
        const segMat = Material.lit({
          color: "#475569",
          roughness: 0.2,
          metallic: 0.7,
          emissive: [0.22, 0.26, 0.38],
        })
        const seg = Mesh.box({
          size: [0.21 * size, 0.075, 0.18],
          position: [Math.cos(a) * ringR, Math.sin(a) * ringR, 0],
          eulerAngles: [0, 0, (a * 180) / Math.PI + 90],
          material: segMat,
        })
        root.add(seg)
        ringSegments.push(seg)
        ringSegmentMats.push(segMat)
      }
      root.aspect(Shape, { sphere: ringR + 0.1 })
      root.aspect(Trigger)
    }

    const selMat = Material.unlit({
      color: "#38bdf899",
      transparent: true,
    })
    const selectionRing = Mesh.cylinder({
      radius: spec.kind === "prism" ? 0.92 * size : 0.66 * size,
      edges: 24,
      scale: [1, 0.02, 1],
      position: [0, 0, -0.18],
      eulerAngles: [90, 0, 0],
      material: selMat,
    })
    selectionRing.visible = false
    root.add(selectionRing)

    this.worldRoot?.add(root)
    return {
      spec,
      root,
      mainMesh,
      baseMat,
      glowMat,
      selectionRing,
      pulse: 0,
      ringSegments,
      ringSegmentMats,
      hits: 0,
      orbitalA,
      orbitalB,
    }
  }

  private refreshSelectionRings(): void {
    for (const [id, vis] of this.pieceVisuals.entries()) {
      vis.selectionRing.visible = id === this.selectedPieceId && !vis.spec.locked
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
    const rad = this.emitter.angle * DEG2RAD
    const initVx = vx ?? Math.cos(rad) * this.emitter.speed
    const initVy = vy ?? Math.sin(rad) * this.emitter.speed

    const mat = Material.lit({
      color: "#ffffff",
      roughness: 0.05,
      metallic: 0.15,
      emissive: splitGen > 0 ? [3.6, 2.9, 0.9] : theme.sphereEmissive,
    })

    const mesh = Mesh.sphere({
      radius: SPHERE_RADIUS,
      position: [x, y, 0],
      material: mat,
      castShadows: false,
    })
      .aspect(Shape, { sphere: SPHERE_RADIUS, raycast: false })
      .aspect(Physics, { motion: "dynamic", mass: 1, friction: 0.01 })

    const trail = new Particles({
      space: "world",
      rate: 0,
      rateOverDistance: 16,
      smooth: true,
      maxParticles: 48,
      blend: "add",
      emissive: 2.2,
      soft: true,
      lifetime: { min: 0.18, max: 0.34 },
      size: curve(0.15).from(1).to(0.08),
      opacity: curve(0.84).fade(0.02, 0.85),
      color: splitGen > 0 ? theme.accentHex : theme.primaryHex,
    })
    mesh.add(trail)
    mesh.physics.velocity = [initVx, initVy, 0]

    this.worldRoot.add(mesh)

    const actor: SphereActor = {
      id: this.nextSphereId++,
      node: mesh,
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

  private triggerVisualImpact(x: number, y: number, normPitch: number, hexColor?: string): void {
    this.resonator.addImpact(x, y, normPitch, hexColor)
    if (this.burstPool.length > 0) {
      const b = this.burstPool[this.burstCursor % this.burstPool.length]
      this.burstCursor++
      b.position = [x, y, 0.08]
      b.spawn(16)
    }
    const fIdx = this.burstCursor % this.flashLights.length
    const fl = this.flashLights[fIdx]
    if (fl) {
      fl.position = [x, y, 0.75]
      fl.intensity = 3400
      this.flashTimers[fIdx] = 1.0
    }
  }

  private step(rawDt: number): void {
    if (!this.activeScene || !this.worldRoot) return
    const dt = Math.min(0.033, Math.max(0.001, rawDt))
    this.timeAccum += dt

    if (!this.paused) {
      // Optional gyroscope tilt modulates gravity smoothly
      let gx = 0
      let gy = BASE_GRAVITY_Y
      if (this.gyroEnabled && device.motion.enabled) {
        const mg = device.motion.gravity
        gx = Math.max(-4.2, Math.min(4.2, mg.x * 4.8))
        gy = Math.max(-7.5, Math.min(-2.2, BASE_GRAVITY_Y - mg.y * 1.6))
        Physics.configure({ gravity: [gx, gy, 0] })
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

    // Animate contraption pulses, orbitals, and dynamic lights
    for (const vis of this.pieceVisuals.values()) {
      if (vis.pulse > 0.005) {
        vis.pulse = Math.max(0, vis.pulse - dt * 3.8)
        const s = 1 + vis.pulse * 0.22
        vis.mainMesh.scale = s
      } else {
        vis.mainMesh.scale = 1
      }
      if (vis.orbitalA && vis.orbitalB) {
        vis.orbitalA.eulerAngles = [35, this.timeAccum * 110, this.timeAccum * 75]
        vis.orbitalB.eulerAngles = [-40, -this.timeAccum * 95, this.timeAccum * 125]
      }
      if (vis.spec.kind === "splitter") {
        vis.mainMesh.eulerAngles = [35, this.timeAccum * 80, 45]
      }
    }

    for (let i = 0; i < this.flashLights.length; i++) {
      if (this.flashTimers[i] > 0) {
        this.flashTimers[i] = Math.max(0, this.flashTimers[i] - dt * 6.5)
        this.flashLights[i].intensity = this.flashTimers[i] * 3400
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

      // Tick down per-piece collision cooldowns
      for (const [k, cd] of sp.hitCooldowns.entries()) {
        if (cd - dt <= 0) sp.hitCooldowns.delete(k)
        else sp.hitCooldowns.set(k, cd - dt)
      }

      // Read Jolt position & integrate crisp 2.5D trajectory locked on Z = 0
      const pos = sp.node.position
      let sx = pos.x
      let sy = pos.y
      let vx = sp.vx + gx * dt
      let vy = sp.vy + gy * dt

      // Apply continuous Gravity Wells before step
      for (const vis of this.pieceVisuals.values()) {
        if (vis.spec.kind !== "well") continue
        const dx = vis.spec.x - sx
        const dy = vis.spec.y - sy
        const dSq = dx * dx + dy * dy
        const maxR = 2.65 * (vis.spec.size ?? 1)
        if (dSq < maxR * maxR && dSq > 0.04) {
          const dist = Math.sqrt(dSq)
          const pull = (10.5 / Math.max(0.38, dSq)) * dt
          // Tangential swirl keeps orbits musical and prevents trapping at center
          const swirl = (1.6 / Math.max(0.55, dist)) * dt
          vx += (dx / dist) * pull - (dy / dist) * swirl
          vy += (dy / dist) * pull + (dx / dist) * swirl

          if (dist < 0.72 && !sp.hitCooldowns.has(vis.spec.id)) {
            sp.hitCooldowns.set(vis.spec.id, 0.45)
            vis.pulse = 0.85
            const np = soundEngine.playImpact("well", [sx, sy, 0], Math.hypot(vx, vy), vis.spec.noteIndex)
            this.triggerVisualImpact(vis.spec.x, vis.spec.y, np, "#a855f7")
            this.totalImpacts++
          }
        }
      }

      sx += vx * dt
      sy += vy * dt

      // Side crystal frame walls bounce
      if (sx < -3.08) {
        sx = -3.08
        vx = Math.abs(vx) * 0.92
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex)
      } else if (sx > 3.08) {
        sx = 3.08
        vx = -Math.abs(vx) * 0.92
        const np = soundEngine.playImpact("prism", [sx, sy, 0], Math.hypot(vx, vy))
        this.triggerVisualImpact(sx, sy, np, theme.primaryHex)
      }

      // Top ceiling bounce
      if (sy > 4.08) {
        sy = 4.08
        vy = -Math.abs(vy) * 0.85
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
              const bounce = p.kind === "wall" ? 0.82 : 1.05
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
            const np = soundEngine.playImpact(p.kind, [sx, sy, 0], Math.hypot(vx, vy), p.noteIndex)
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
            const targetSpd = Math.min(9.6, Math.max(6.9, curSpd * 1.34))
            vx = (vx / curSpd) * targetSpd
            vy = (vy / curSpd) * targetSpd

            sp.hitCooldowns.set(p.id, 0.11)
            vis.pulse = 1.3
            const np = soundEngine.playImpact("bumper", [sx, sy, 0], targetSpd, p.noteIndex)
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

            // Left branch for current sphere
            vx = -outSpdX * cos - outSpdY * sin
            vy = -outSpdX * sin + outSpdY * cos
            sx = p.x + vx * 0.05
            sy = p.y + vy * 0.05

            // Right branch twin sphere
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
            const np = soundEngine.playImpact("splitter", [p.x, p.y, 0], 6.8, p.noteIndex)
            this.triggerVisualImpact(p.x, p.y, np, theme.accentHex)
            this.totalImpacts++
          }
        } else if (p.kind === "ring") {
          const rr = 0.56 * size
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rr * rr) {
            sp.hitCooldowns.set(p.id, 0.45)
            vis.pulse = 1.25
            vis.hits++
            this.updateRingSegments(vis)
            const np = soundEngine.playImpact("ring", [p.x, p.y, 0], Math.hypot(vx, vy), p.noteIndex)
            this.triggerVisualImpact(p.x, p.y, np, theme.ringHex)
            this.totalImpacts++
            this.checkHarmonyCompletion()
          }
        }
      }

      // Clamp maximum velocity so physics always stays musical & readable
      const totalSpd = Math.hypot(vx, vy)
      if (totalSpd > 10.8) {
        vx = (vx / totalSpd) * 10.8
        vy = (vy / totalSpd) * 10.8
      }

      // Remove spheres falling past bottom abyss or older than 14s
      if (sy < -4.55 || sp.age > 14) {
        sp.node.destroy()
        this.spheres.splice(i, 1)
        continue
      }

      sp.vx = vx
      sp.vy = vy
      sp.node.position = [sx, sy, 0]
      sp.node.physics.velocity = [vx, vy, 0]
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
    const mats = vis.ringSegmentMats
    if (!mats) return
    const target = vis.spec.targetHits ?? 4
    const ratio = this.mode === "sandbox" ? 1 : Math.min(1, vis.hits / target)
    const litCount = Math.round(ratio * mats.length)
    for (let i = 0; i < mats.length; i++) {
      if (i < litCount) {
        mats[i].color = "#fde047"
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
    if (this.levelIndex + 1 > this.unlockedLevel && this.levelIndex + 1 < HARMONY_LEVELS.length) {
      this.unlockedLevel = this.levelIndex + 1
      localStorage.setItem(STORAGE_LEVEL_KEY, String(this.unlockedLevel))
    }
    soundEngine.playVictory()
    for (const r of rings) {
      this.triggerVisualImpact(r.spec.x, r.spec.y, 0.9, "#fde047")
    }
    console.log(`AETHER:solved=${this.levelIndex + 1}`)
    this.callbacks.onStateChange?.()
    this.callbacks.onLevelComplete?.(this.levelIndex, this.levelIndex >= HARMONY_LEVELS.length - 1)
  }

  getRingProgressText(): string {
    const rings = [...this.pieceVisuals.values()].filter((v) => v.spec.kind === "ring")
    if (!rings.length) return ""
    const awake = rings.filter((r) => r.hits >= (r.spec.targetHits ?? 4)).length
    if (rings.length === 1) {
      const r = rings[0]
      const target = r.spec.targetHits ?? 4
      return `Резонанс: ${Math.min(target, r.hits)}/${target}`
    }
    return `Кольца: ${awake}/${rings.length}`
  }

  private updateCameraFrame(dt: number): void {
    if (!this.activeScene) return
    const cam = this.activeScene.camera
    const [vw, vh] = cam.displaySize
    const aspect = vw > 0 && vh > 0 ? vw / vh : 0.52

    // Automatically fit full playfield width on narrow portrait Android screens
    const baseDist = aspect < 0.65 ? 7.6 / Math.max(0.38, aspect) : 12.2
    const dist = Math.min(18.5, Math.max(11.6, baseDist))

    if (this.concertMode) {
      const swayA = Math.sin(this.timeAccum * 0.48) * 0.34
      const swayB = Math.cos(this.timeAccum * 0.31) * 0.16
      const cx = Math.sin(swayA) * (dist * 0.92)
      const cz = Math.cos(swayA) * (dist * 0.92)
      const cy = 0.15 + swayB * 2.2
      cam.position = [cx, cy, cz]
      cam.lookAt([0, -0.15, 0])
      return
    }

    this.camOrbitX += (this.targetOrbitX - this.camOrbitX) * Math.min(1, dt * 8)
    this.camOrbitY += (this.targetOrbitY - this.camOrbitY) * Math.min(1, dt * 8)
    const idleX = Math.sin(this.timeAccum * 0.55) * 0.18
    const idleY = Math.cos(this.timeAccum * 0.42) * 0.12

    cam.position = [this.camOrbitX * 2.4 + idleX, -0.15 + this.camOrbitY * 1.8 + idleY, dist]
    cam.lookAt([0, -0.2, 0])
  }

  private screenToWorldXY(scene: Scene, clientX: number, clientY: number): [number, number] | null {
    const ray = scene.camera.getRay(clientX, clientY)
    if (Math.abs(ray.dir.z) < 0.0001) return null
    const t = -ray.origin.z / ray.dir.z
    if (t <= 0) return null
    return [ray.origin.x + ray.dir.x * t, ray.origin.y + ray.dir.y * t]
  }

  private bindSceneTouch(scene: Scene): void {
    if (this.inAR) return // In AR mode, ARScene's native gesture controls drive placement/pinch/twist

    scene.addEventListener("touchstart", (ev) => {
      // Ensure audio drone unlocked on first touch
      soundEngine.startDrone()

      const pt = this.screenToWorldXY(scene, ev.clientX, ev.clientY)
      if (!pt) return
      const [wx, wy] = pt

      // 1. In Sandbox mode, check if user grabbed the Emitter to relocate it
      if (this.mode === "sandbox") {
        const edx = wx - this.emitter.x
        const edy = wy - this.emitter.y
        if (edx * edx + edy * edy < 0.55 * 0.55) {
          this.selectedPieceId = null
          this.refreshSelectionRings()
          this.callbacks.onStateChange?.()
          ev.track({
            onMove: (m) => {
              const mpt = this.screenToWorldXY(scene, m.clientX, m.clientY)
              if (!mpt) return
              this.emitter.x = Math.max(-2.7, Math.min(2.7, mpt[0]))
              this.emitter.y = Math.max(0.8, Math.min(3.9, mpt[1]))
              if (this.emitterNode) {
                this.emitterNode.position = [this.emitter.x, this.emitter.y, 0]
              }
              this.updatePreviewDots()
            },
          })
          return
        }
      }

      // 2. Find closest unlocked contraption within mobile-friendly thumb radius
      let picked: PieceVisual | null = null
      let bestDist = 0.78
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
        targetVis.pulse = 0.7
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

      // 3. Empty space: tap drops an interactive bonus sphere at fingertip; drag tilts 3D camera parallax
      let movedDist = 0
      if (this.selectedPieceId !== null) {
        this.selectedPieceId = null
        this.refreshSelectionRings()
        this.callbacks.onStateChange?.()
      }

      ev.track({
        onMove: (m) => {
          movedDist += Math.hypot(m.deltaX, m.deltaY)
          this.targetOrbitX = Math.max(-0.9, Math.min(0.9, this.targetOrbitX - m.deltaX * 0.0045))
          this.targetOrbitY = Math.max(-0.7, Math.min(0.7, this.targetOrbitY + m.deltaY * 0.0045))
        },
        onEnd: () => {
          this.targetOrbitX *= 0.35
          this.targetOrbitY *= 0.35
          if (movedDist < 14 && this.mode === "sandbox") {
            // Instant musical sphere tap in Sandbox!
            const clampedX = Math.max(-2.9, Math.min(2.9, wx))
            const clampedY = Math.max(-3.5, Math.min(3.9, wy))
            this.spawnSphere(clampedX, clampedY, 0, -1.2, 0)
            const np = soundEngine.playImpact("prism", [clampedX, clampedY, 0], 5.5)
            this.triggerVisualImpact(clampedX, clampedY, np)
          }
        },
      })
    })
  }
}
