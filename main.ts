import { AetherEngine } from "./src/engine"
import { PERF } from "./src/perf"
import { soundEngine } from "./src/sound"
import { attachArUI, attachStudioUI } from "./src/ui"

// Install all used Manrope weights so iOS/Android never fall back to the system font
const UI_FONT = font("manrope", { weights: [400, 500, 600, 700, 800] })
theme({
  fontFamily: UI_FONT,
  colorScheme: "dark",
})

// Lock steady 60 Hz pacing on mobile (avoids Android 90/120 Hz judder and iOS ProMotion thermal throttle)
if (PERF.frameRateCap > 0) {
  device.setFrameRate(PERF.frameRateCap)
}

// Boot AETHER — Kinetic 3D / AR Musical Sculpture built natively on LeCodes
const studioScene = new Scene({
  skybox: "#040714",
  antialias: PERF.studioAntialias,
  taa: PERF.studioTaa,
  renderScale: PERF.studioRenderScale,
  dynamicResolution: PERF.studioDynamicRes,
  anisotropy: PERF.anisotropy,
})

const engine = new AetherEngine()
let activeArScene: ARScene | null = null

app.addEventListener("pause", () => engine.handleAppPause())
app.addEventListener("resume", () => engine.handleAppResume())

const enterStudio = () => {
  if (activeArScene) {
    const closing = activeArScene
    activeArScene = null
    closing.close()
  }
  studioScene.open()
  engine.mount(studioScene, false)
  ui.refresh()
}

const enterAR = async () => {
  if (!ARScene.supported) {
    toast("AR доступен на смартфоне в LeCodes Viewer — сейчас открыта 3D-студия")
    return
  }
  try {
    const arScene = new ARScene({
      mode: "world",
      rootDistance: 0.85,
      antialias: PERF.arAntialias,
      renderScale: PERF.arRenderScale,
      dynamicResolution: PERF.arDynamicRes,
      anisotropy: PERF.anisotropy,
    })
    arScene.showPlanes = true
    const manipulator = new Node()
    arScene.root.add(manipulator)
    arScene.addControls(manipulator, {
      minScale: 0.45,
      maxScale: 2.4,
    })
    attachArUI(arScene, engine, () => enterStudio())
    arScene.addEventListener("end", () => {
      activeArScene = null
      enterStudio()
    })
    arScene.addEventListener("error", () => {
      toast("Не удалось запустить камеру AR — возвращаемся в 3D")
      activeArScene = null
      enterStudio()
    })

    // Mount content BEFORE open() so ARScene.useWarmRender pre-warms Filament shaders cleanly
    activeArScene = arScene
    engine.mount(arScene, true, manipulator)
    await arScene.open({ followLight: true })
  } catch {
    toast("Камера или AR отклонены — продолжаем в 3D-студии")
    enterStudio()
  }
}

const ui = attachStudioUI(studioScene, engine, () => {
  void enterAR()
})

engine.setCallbacks({
  onStateChange: () => ui.refresh(),
  onResonanceChange: (pct, overdrive) => ui.updateResonance(pct, overdrive),
  onRingProgressChange: (text) => ui.updateRingProgress(text),
  onSelectedAngleChange: (kind, deg) => ui.updateSelectedAngle(kind, deg),
  onLevelComplete: (lvlIdx, isFinal) => ui.showVictory(lvlIdx, isFinal),
})

// Prepare Level I state BEFORE mount() so pieces + pooled spheres/trails precompile shaders immediately!
engine.prepareInitialLevel(0)
studioScene.open()
engine.mount(studioScene, false)
ui.refresh()
void soundEngine.init()
