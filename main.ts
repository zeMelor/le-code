import { AetherEngine } from "./src/engine"
import { soundEngine } from "./src/sound"
import { attachArUI, attachStudioUI } from "./src/ui"

const UI_FONT = font("manrope", { weights: [500, 700, 800] })
theme({
  fontFamily: UI_FONT,
  colorScheme: "dark",
})

// Boot AETHER — Kinetic 3D / AR Musical Sculpture built natively on LeCodes
const studioScene = new Scene({
  skybox: "#050814",
  antialias: "taa",
})

const engine = new AetherEngine()
let activeArScene: ARScene | null = null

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
    toast("ARCore недоступен в этой среде — скульптура работает в 3D-студии")
    return
  }
  try {
    const arScene = new ARScene({
      mode: "world",
      rootDistance: 0.85,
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

    await arScene.open({ followLight: true })
    activeArScene = arScene
    engine.mount(arScene, true, manipulator)
  } catch {
    toast("Камера или ARCore отклонены — продолжаем в 3D-студии")
    enterStudio()
  }
}

const ui = attachStudioUI(studioScene, engine, () => {
  void enterAR()
})

engine.setCallbacks({
  onStateChange: () => ui.refresh(),
  onLevelComplete: (lvlIdx, isFinal) => ui.showVictory(lvlIdx, isFinal),
})

studioScene.open()
engine.mount(studioScene, false)
engine.loadHarmonyLevel(0)
void soundEngine.init()
