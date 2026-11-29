import {
  composeSculpture,
  composeSculptureFromPhoto,
  likeCreation,
  listCreations,
  publishCreation,
  type CreationDto,
} from "../aether.server"
import type { AetherEngine } from "./engine"
import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { PERF } from "./perf"
import { soundEngine } from "./sound"
import { MOOD_THEMES, type EmitterSpec, type MoodId, type PieceKind, type PieceSpec } from "./types"

const PIECE_LABELS: Record<PieceKind, string> = {
  prism: "Призма",
  bumper: "Батут",
  well: "Грави-линза",
  splitter: "Сплиттер",
  ring: "Кольцо",
  wall: "Монолит",
  portal: "Портал",
}

const MOOD_ORDER: MoodId[] = ["aether", "neon", "zen", "solar"]

const AI_QUICK_PROMPTS = [
  "Северное сияние",
  "Дождливый Токио",
  "Золотой рассвет",
  "Сад луны",
]

export interface AetherUIHandle {
  refresh(): void
  updateResonance(pct: number, overdrive: boolean): void
  updateRingProgress(text: string): void
  updateSelectedAngle(kind: PieceKind, angle: number): void
  showVictory(levelIndex: number, isFinal: boolean): void
}

const IS_OPAQUE_HUD = PERF.opaqueHudBg
const HUD_BLUR = PERF.hudBlur
const HUD_BAR_BLUR = PERF.hudBarBlur
const HUD_MODAL_BLUR = PERF.hudModalBlur

export function attachStudioUI(
  studioScene: Scene,
  engine: AetherEngine,
  onEnterAR: () => void,
): AetherUIHandle {
  // --- Top HUD (strictly Manrope-verified glyphs: · × ‹ › ← → + − ° •) ---
  const modeHarmonyBtn = UIButton(
    UIText("Гармония").style({ color: "#ffffff", fontSize: 11, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 99,
      backgroundColor: "#38bdf8",
      $pressed: { opacity: 0.8 },
    })
    .named("mode-harmony")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      engine.loadHarmonyLevel(engine.levelIndex)
    })

  const modeSandboxBtn = UIButton(
    UIText("Синтез").style({ color: "#cbd5e1", fontSize: 11, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 99,
      backgroundColor: "transparent",
      $pressed: { opacity: 0.8 },
    })
    .named("mode-sandbox")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.mode !== "sandbox") {
        engine.loadPreset(0)
      }
    })

  const aiBtn = UIButton(UIText("AI").style({ color: "#c084fc", fontSize: 11, fontWeight: 800 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(168, 85, 247, 0.18)",
      borderWidth: 1,
      borderColor: "rgba(192, 132, 252, 0.45)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-ai")
    .onClick(() => {
      soundEngine.playUiTick()
      aiModal.show()
    })

  const arBtn = UIButton(UIText("AR").style({ color: "#fde047", fontSize: 11, fontWeight: 800 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(250, 204, 21, 0.16)",
      borderWidth: 1,
      borderColor: "rgba(250, 204, 21, 0.45)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-ar")
    .onClick(() => {
      soundEngine.playUiTick()
      onEnterAR()
    })

  const galleryBtn = UIButton(
    UIText("Галерея").style({ color: "#e2e8f0", fontSize: 10.5, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.09)",
      borderWidth: 1,
      borderColor: "rgba(255, 255, 255, 0.16)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-gallery")
    .onClick(() => {
      soundEngine.playUiTick()
      openGallery()
    })

  const muteLabel = UIText("Звук").style({ color: "#94a3b8", fontSize: 10.5, fontWeight: 600 })
  const muteBtn = UIButton(muteLabel)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.07)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-mute")
    .onClick(() => {
      const muted = soundEngine.toggleMute()
      muteLabel.text = muted ? "Тихо" : "Звук"
      muteLabel.style({ color: muted ? "#f87171" : "#94a3b8" })
    })

  const captureBtn = UIButton(
    UIText("Фото").style({ color: "#e2e8f0", fontSize: 10.5, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(56, 189, 248, 0.12)",
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.28)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-capture")
    .onClick(() => {
      void engine.captureAndShare()
    })

  // --- Harmony Sub-bar ---
  const levelTitleText = UIText("I · Первая искра").style({
    color: "#f8fafc",
    fontSize: 13.5,
    fontWeight: 700,
    textAlign: "center",
  })
  const ringBadgeText = UIText("Резонанс: 0/4").style({
    color: "#fde047",
    fontSize: 11.5,
    fontWeight: 700,
    textAlign: "center",
  })
  const progressDotNodes = HARMONY_LEVELS.map((_, i) =>
    UIRow().style({
      width: i === 0 ? 15 : 5,
      height: 5,
      borderRadius: 99,
      backgroundColor: i === 0 ? "#38bdf8" : "rgba(148, 163, 184, 0.32)",
    }),
  )
  const progressDotsRow = UIRow(...progressDotNodes).style({
    gap: 5,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  })
  const subtitleText = UIText("").style({
    color: "#94a3b8",
    fontSize: 11,
    width: "100%",
    textWrap: "wrap",
    textAlign: "center",
  })

  const prevLvlBtn = UIButton(UIText("‹").style({ color: "#e2e8f0", fontSize: 18, fontWeight: 700 }))
    .style({
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: "rgba(255,255,255,0.08)",
      $pressed: { opacity: 0.7 },
    })
    .named("lvl-prev")
    .onClick(() => {
      if (engine.levelIndex > 0) {
        soundEngine.playUiTick()
        victoryModal.hide()
        engine.loadHarmonyLevel(engine.levelIndex - 1)
      }
    })

  const nextLvlBtn = UIButton(UIText("›").style({ color: "#e2e8f0", fontSize: 18, fontWeight: 700 }))
    .style({
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: "rgba(255,255,255,0.08)",
      $pressed: { opacity: 0.7 },
    })
    .named("lvl-next")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.levelIndex < HARMONY_LEVELS.length - 1) {
        engine.loadHarmonyLevel(engine.levelIndex + 1)
      } else {
        engine.loadPreset(0)
      }
    })

  const resetBtn = UIButton(UIText("Сброс").style({ color: "#cbd5e1", fontSize: 11, fontWeight: 600 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 9,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.08)",
      $pressed: { opacity: 0.7 },
    })
    .named("btn-reset")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.resetCurrent()
    })

  const harmonyBar = UIColumn(
    UIRow(
      prevLvlBtn,
      UIColumn(levelTitleText, ringBadgeText, progressDotsRow).style({
        flex: 1,
        alignItems: "center",
        gap: 2,
      }),
      UIRow(resetBtn, nextLvlBtn).style({ gap: 6, alignItems: "center" }),
    ).style({ justifyContent: "space-between", alignItems: "center", width: "100%" }),
    subtitleText,
  ).style({
    gap: 5,
    alignItems: "stretch",
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: IS_OPAQUE_HUD ? "rgba(7, 11, 26, 0.84)" : "rgba(7, 11, 26, 0.58)",
    backdropBlur: HUD_BLUR,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  // --- Sandbox Presets Sub-bar ---
  const makePresetBtn = (idx: number, label: string) =>
    UIButton(UIText(label).style({ color: "#e2e8f0", fontSize: 10, fontWeight: 600 }))
      .style({
        paddingVertical: 4,
        paddingHorizontal: 6,
        borderRadius: 99,
        backgroundColor: "rgba(56, 189, 248, 0.14)",
        borderWidth: 1,
        borderColor: "rgba(56, 189, 248, 0.3)",
        $pressed: { opacity: 0.75 },
      })
      .named(`preset-${idx}`)
      .onClick(() => {
        soundEngine.playUiTick()
        engine.loadPreset(idx)
      })

  const clearBtn = UIButton(UIText("Сброс").style({ color: "#fca5a5", fontSize: 10, fontWeight: 600 }))
    .style({
      paddingVertical: 4,
      paddingHorizontal: 6,
      borderRadius: 99,
      backgroundColor: "rgba(244, 63, 94, 0.14)",
      borderWidth: 1,
      borderColor: "rgba(244, 63, 94, 0.3)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-clear")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.clearSandbox()
    })

  const sandboxHintText = UIText(
    "Тап — сфера · Свайп — арпеджио · Тяни золотой маркер для поворота",
  ).style({
    color: "#94a3b8",
    fontSize: 11,
    textAlign: "center",
  })

  const sandboxBar = UIColumn(
    UIRow(
      makePresetBtn(0, "Орион"),
      makePresetBtn(1, "Кибер"),
      makePresetBtn(2, "Киото"),
      makePresetBtn(3, "Солярис"),
      makePresetBtn(4, "Вечный"),
      clearBtn,
    ).style({ gap: 4, justifyContent: "center", flexWrap: "wrap" }),
    sandboxHintText,
  ).style({
    display: "none",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 16,
    backgroundColor: IS_OPAQUE_HUD ? "rgba(7, 11, 26, 0.84)" : "rgba(7, 11, 26, 0.58)",
    backdropBlur: HUD_BLUR,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  const topHud = UIWidget(
    UIRow(
      UIRow(
        UIText("AETHER").style({
          color: "#f8fafc",
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: 0.6,
          marginRight: 1,
        }),
        UIRow(modeHarmonyBtn, modeSandboxBtn).style({
          backgroundColor: "rgba(15, 23, 42, 0.85)",
          borderRadius: 99,
          padding: 2,
          borderWidth: 1,
          borderColor: "rgba(148, 163, 184, 0.2)",
        }),
      ).style({ alignItems: "center", gap: 3 }),
      UIRow(aiBtn, arBtn, galleryBtn).style({ alignItems: "center", gap: 3 }),
    ).style({
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(8, 13, 30, 0.92)" : "rgba(8, 13, 30, 0.8)",
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.18)",
    }),
    harmonyBar,
    sandboxBar,
  )
    .style({
      top: "safe-top",
      left: 8,
      right: 8,
      paddingTop: 6,
      gap: 6,
      colorScheme: "dark",
    })
    .named("hud-top")

  // --- Embedded Selected Contraption Inspector Row (ZERO overlap!) ---
  const selTitleText = UIText("Призма · -20°").style({
    color: "#38bdf8",
    fontSize: 12,
    fontWeight: 700,
  })

  const rotLeftBtn = UIButton(UIText("−15°").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.12)",
      $pressed: { opacity: 0.75 },
    })
    .named("rot-left")
    .onClick(() => engine.rotateSelected(-15))

  const rotRightBtn = UIButton(UIText("+15°").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.12)",
      $pressed: { opacity: 0.75 },
    })
    .named("rot-right")
    .onClick(() => engine.rotateSelected(15))

  const tuneBtn = UIButton(UIText("Тон +").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(250, 204, 21, 0.16)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-tune")
    .onClick(() => engine.tuneSelectedNote())

  const deletePieceBtn = UIButton(UIText("×").style({ color: "#fca5a5", fontSize: 15, fontWeight: 800 }))
    .style({
      paddingVertical: 3,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(244, 63, 94, 0.22)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-delete")
    .onClick(() => engine.deleteSelected())

  const inspectorRow = UIRow(selTitleText, rotLeftBtn, rotRightBtn, tuneBtn, deletePieceBtn)
    .style({
      display: "none",
      gap: 6,
      justifyContent: "center",
      alignItems: "center",
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 14,
      backgroundColor: "rgba(15, 23, 42, 0.9)",
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.42)",
    })
    .named("hud-inspector")

  // --- Bottom Dock (Single-Row Palette + Single-Row Controls) ---
  const makeAddBtn = (kind: PieceKind, label: string, accent: string) =>
    UIButton(UIText(`+${label}`).style({ color: "#f8fafc", fontSize: 9, fontWeight: 700 }))
      .style({
        paddingVertical: 5,
        paddingHorizontal: 4,
        borderRadius: 9,
        backgroundColor: "rgba(30, 41, 59, 0.85)",
        borderWidth: 1,
        borderColor: accent,
        $pressed: { opacity: 0.75 },
      })
      .named(`add-${kind}`)
      .onClick(() => engine.addPiece(kind))

  const conductorBtnText = UIText("Кисть").style({ color: "#e2e8f0", fontSize: 9, fontWeight: 700 })
  const conductorBtn = UIButton(conductorBtnText)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: "rgba(56, 189, 248, 0.14)",
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.42)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-conductor")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleConductor()
    })

  const paletteRow = UIRow(
    makeAddBtn("prism", "Призма", "rgba(56, 189, 248, 0.55)"),
    makeAddBtn("bumper", "Батут", "rgba(244, 63, 94, 0.55)"),
    makeAddBtn("well", "Линза", "rgba(168, 85, 247, 0.55)"),
    makeAddBtn("splitter", "Сплит", "rgba(251, 191, 36, 0.55)"),
    makeAddBtn("portal", "Портал", "rgba(34, 211, 238, 0.65)"),
    makeAddBtn("ring", "Кольцо", "rgba(253, 224, 71, 0.55)"),
    conductorBtn,
  ).style({
    display: "none",
    gap: 2.5,
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
  })

  const moodBtnText = UIText("• Эфир").style({ color: "#38bdf8", fontSize: 10.5, fontWeight: 700 })
  const moodBtn = UIButton(moodBtnText)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 7,
      borderRadius: 99,
      backgroundColor: "rgba(56, 189, 248, 0.14)",
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.32)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-mood")
    .onClick(() => {
      soundEngine.playUiTick()
      const nextIdx = (MOOD_ORDER.indexOf(engine.mood) + 1) % MOOD_ORDER.length
      engine.setMood(MOOD_ORDER[nextIdx], true)
    })

  const bpmText = UIText("88 BPM").style({ color: "#e2e8f0", fontSize: 10.5, fontWeight: 700 })
  const bpmBtn = UIButton(bpmText)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 6,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.08)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-bpm")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.cycleBpm()
    })

  const gyroText = UIText("Гиро").style({ color: "#cbd5e1", fontSize: 10.5, fontWeight: 600 })
  const gyroBtn = UIButton(gyroText)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 6,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.08)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-gyro")
    .onClick(() => {
      soundEngine.playUiTick()
      void engine.toggleGyro()
    })

  const concertBtn = UIButton(
    UIText("Концерт").style({ color: "#e2e8f0", fontSize: 10.5, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 6,
      borderRadius: 99,
      backgroundColor: "rgba(168, 85, 247, 0.18)",
      borderWidth: 1,
      borderColor: "rgba(168, 85, 247, 0.35)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-concert")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.setConcertMode(true)
    })

  // Sleek 3px Supernova Resonance Charge Bar (fills sky-blue -> glows radiant gold in Overdrive)
  const resonanceFill = UIRow().style({
    width: "0%",
    height: 3,
    borderRadius: 99,
    backgroundColor: "#38bdf8",
  })
  const resonanceTrack = UIRow(resonanceFill).style({
    width: "100%",
    height: 3,
    borderRadius: 99,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  })

  const bottomHud = UIWidget(
    resonanceTrack,
    inspectorRow,
    paletteRow,
    UIRow(moodBtn, bpmBtn, gyroBtn, concertBtn, captureBtn, muteBtn).style({
      gap: 3,
      justifyContent: "center",
      alignItems: "center",
      flexWrap: "wrap",
    }),
  )
    .style({
      bottom: "safe-bottom",
      left: 8,
      right: 8,
      paddingTop: 8,
      paddingBottom: 10,
      paddingHorizontal: 6,
      gap: 7,
      borderRadius: 20,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(8, 13, 30, 0.92)" : "rgba(8, 13, 30, 0.82)",
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.18)",
      colorScheme: "dark",
    })
    .named("hud-bottom")

  // --- Concert Mode Floating Controls ---
  const concertChordText = UIText("Живой Концерт · Эфир · 88 BPM").style({
    color: "#fde047",
    fontSize: 11,
    fontWeight: 700,
    textAlign: "center",
  })

  const concertHud = UIWidget(
    UIColumn(
      concertChordText,
      UIRow(
        UIButton(UIText("Волна").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }))
          .style({
            paddingVertical: 8,
            paddingHorizontal: 13,
            borderRadius: 99,
            backgroundColor: IS_OPAQUE_HUD ? "rgba(32, 26, 12, 0.9)" : "rgba(250, 204, 21, 0.18)",
            backdropBlur: HUD_BLUR,
            borderWidth: 1,
            borderColor: "rgba(250, 204, 21, 0.45)",
          })
          .onClick(() => engine.triggerArpeggioBurst()),
        UIButton(UIText("Фото").style({ color: "#38bdf8", fontSize: 12, fontWeight: 700 }))
          .style({
            paddingVertical: 8,
            paddingHorizontal: 13,
            borderRadius: 99,
            backgroundColor: IS_OPAQUE_HUD ? "rgba(15, 23, 42, 0.92)" : "rgba(15, 23, 42, 0.78)",
            backdropBlur: HUD_BLUR,
            borderWidth: 1,
            borderColor: "rgba(56, 189, 248, 0.45)",
          })
          .onClick(() => {
            void engine.captureAndShare()
          }),
        UIButton(
          UIText("Вернуть панель").style({
            color: "#f8fafc",
            fontSize: 12,
            fontWeight: 700,
          }),
        )
          .style({
            paddingVertical: 8,
            paddingHorizontal: 14,
            borderRadius: 99,
            backgroundColor: IS_OPAQUE_HUD ? "rgba(15, 23, 42, 0.92)" : "rgba(15, 23, 42, 0.78)",
            backdropBlur: HUD_BLUR,
            borderWidth: 1,
            borderColor: "rgba(168, 85, 247, 0.45)",
          })
          .named("btn-exit-concert")
          .onClick(() => {
            soundEngine.playUiTick()
            engine.setConcertMode(false)
          }),
      ).style({ gap: 7, justifyContent: "center", alignItems: "center" }),
    ).style({ gap: 6, alignItems: "center" }),
  ).style({
    display: "none",
    bottom: "safe-bottom",
    paddingBottom: 12,
    colorScheme: "dark",
  })

  // --- Level Victory Modal ---
  const victoryHeadline = UIText("СОЗВЕЗДИЕ ПРОБУЖДЕНО").style({
    color: "#fde047",
    fontSize: 16,
    fontWeight: 800,
    letterSpacing: 0.8,
    textAlign: "center",
  })
  const victoryBody = UIText("").style({
    color: "#cbd5e1",
    fontSize: 13,
    textAlign: "center",
  })
  const victoryNextLabel = UIText("Следующий этап →").style({
    color: "#090e1f",
    fontSize: 12.5,
    fontWeight: 800,
  })
  const victoryNextBtn = UIButton(victoryNextLabel)
    .style({
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 99,
      backgroundColor: "#fde047",
      $pressed: { opacity: 0.85 },
    })
    .named("btn-next-level")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.levelIndex < HARMONY_LEVELS.length - 1) {
        engine.loadHarmonyLevel(engine.levelIndex + 1)
      } else {
        engine.loadPreset(0)
      }
    })

  const victoryStayBtn = UIButton(
    UIText("Слушать").style({ color: "#cbd5e1", fontSize: 12, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.08)",
    })
    .named("btn-stay")
    .onClick(() => {
      victoryModal.hide()
    })

  const victoryModal = UIWidget(
    UIColumn(
      victoryHeadline,
      victoryBody,
      UIRow(victoryStayBtn, victoryNextBtn).style({ gap: 8, marginTop: 8, justifyContent: "center" }),
    ).style({
      width: 326,
      padding: 18,
      gap: 10,
      alignItems: "center",
      borderRadius: 24,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(10, 16, 36, 0.97)" : "rgba(10, 16, 36, 0.94)",
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: "rgba(253, 224, 71, 0.45)",
      boxShadow: "0 16px 40px rgba(0,0,0,0.55)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 7, 18, 0.58)",
      colorScheme: "dark",
    })
    .named("modal-victory")
    .onOverlayTap(() => victoryModal.hide())
    .onBack(() => victoryModal.hide())

  // --- Multimodal LeCodes AI Composer Modal (Text + Vision Photo Synesthesia!) ---
  const aiInput = UIInput({
    placeholder: "Опиши образ: космос, дождь, закат...",
    placeholderColor: "#64748b",
    maxLength: 80,
    keyboardShrink: false,
  })
    .style({
      width: 300,
      paddingVertical: 9,
      paddingHorizontal: 12,
      borderRadius: 12,
      color: "#f8fafc",
      fontSize: 13,
      backgroundColor: "rgba(30, 41, 59, 0.9)",
      borderWidth: 1,
      borderColor: "rgba(192, 132, 252, 0.35)",
    })
    .named("input-ai-prompt")

  const aiStatusText = UIText(
    "LeCodes AI превратит слова или любое фото в 3D музыкальную скульптуру",
  ).style({
    color: "#94a3b8",
    fontSize: 11,
  })

  let aiBusy = false
  const runAiCompose = async (promptText: string) => {
    if (aiBusy) return
    const query = promptText.trim() || "Северное сияние"
    aiBusy = true
    aiStatusText.text = `Композитор собирает «${query}»...`
    try {
      const res = await composeSculpture(query)
      aiModal.hide()
      engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
      sandboxHintText.text = `${res.title} · ${res.poeticNote}`
      toast(`Создано: ${res.title}`)
      console.log(`AETHER:ai=${res.source}:${res.title}`)
    } catch {
      toast("Не удалось связаться с AI")
    } finally {
      aiBusy = false
      aiStatusText.text = "LeCodes AI превратит слова или любое фото в 3D музыкальную скульптуру"
    }
  }

  const runAiPhotoCompose = async () => {
    if (aiBusy) return
    try {
      const photo = await openFilePicker({ accept: "image/*" })
      if (!photo) return
      aiBusy = true
      aiStatusText.text = "AI Vision читает цвета и свет фото..."
      const res = await composeSculptureFromPhoto(photo, aiInput.value)
      aiModal.hide()
      engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
      sandboxHintText.text = `${res.title} · ${res.poeticNote}`
      toast(`Фото → ${res.title}`)
      console.log(`AETHER:vision=${res.source}:${res.title}`)
    } catch {
      toast("Выбор фото доступен на устройстве")
    } finally {
      aiBusy = false
      aiStatusText.text = "LeCodes AI превратит слова или любое фото в 3D музыкальную скульптуру"
    }
  }

  const aiChipsRow = UIRow(
    ...AI_QUICK_PROMPTS.map((chip, idx) =>
      UIButton(UIText(chip).style({ color: "#e9d5ff", fontSize: 11, fontWeight: 600 }))
        .style({
          paddingVertical: 5,
          paddingHorizontal: 10,
          borderRadius: 99,
          backgroundColor: "rgba(168, 85, 247, 0.16)",
          borderWidth: 1,
          borderColor: "rgba(192, 132, 252, 0.32)",
          $pressed: { opacity: 0.75 },
        })
        .named(`ai-chip-${idx}`)
        .onClick(() => {
          soundEngine.playUiTick()
          aiInput.value = chip
          void runAiCompose(chip)
        }),
    ),
  ).style({ gap: 6, flexWrap: "wrap", justifyContent: "center" })

  const aiSubmitBtn = UIButton(
    UIText("Создать по тексту →").style({ color: "#090e1f", fontSize: 12, fontWeight: 800 }),
  )
    .style({
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: "#c084fc",
      $pressed: { opacity: 0.85 },
    })
    .named("btn-ai-go")
    .onClick(() => {
      soundEngine.playUiTick()
      void runAiCompose(aiInput.value)
    })

  const aiPhotoBtn = UIButton(
    UIText("Из фото (AI Vision)").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 12,
      backgroundColor: "rgba(250, 204, 21, 0.16)",
      borderWidth: 1,
      borderColor: "rgba(250, 204, 21, 0.45)",
      $pressed: { opacity: 0.8 },
    })
    .named("btn-ai-photo")
    .onClick(() => {
      soundEngine.playUiTick()
      void runAiPhotoCompose()
    })

  const aiModal = UIWidget(
    UIColumn(
      UIRow(
        UIText("AI Композитор Эфира").style({ color: "#f8fafc", fontSize: 16, fontWeight: 800 }),
        UIButton(UIText("Закрыть").style({ color: "#94a3b8", fontSize: 12, fontWeight: 600 }))
          .style({
            paddingVertical: 5,
            paddingHorizontal: 10,
            borderRadius: 99,
            backgroundColor: "rgba(255,255,255,0.08)",
          })
          .named("btn-close-ai")
          .onClick(() => aiModal.hide()),
      ).style({ justifyContent: "space-between", alignItems: "center" }),
      aiStatusText,
      aiChipsRow,
      aiInput,
      UIRow(aiPhotoBtn, aiSubmitBtn).style({ gap: 8, justifyContent: "space-between", alignItems: "center" }),
    ).style({
      width: 336,
      padding: 18,
      gap: 10,
      borderRadius: 24,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(12, 16, 36, 0.98)" : "rgba(12, 16, 36, 0.96)",
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: "rgba(192, 132, 252, 0.4)",
      boxShadow: "0 16px 40px rgba(0,0,0,0.6)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 7, 18, 0.65)",
      colorScheme: "dark",
    })
    .named("modal-ai")
    .onOverlayTap(() => aiModal.hide())
    .onBack(() => aiModal.hide())

  // --- Cloud Gallery Modal ---
  const titleInput = UIInput({
    placeholder: "Имя твоей скульптуры...",
    placeholderColor: "#64748b",
    maxLength: 36,
    keyboardShrink: false,
  })
    .style({
      width: 192,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 12,
      color: "#f8fafc",
      fontSize: 13,
      backgroundColor: "rgba(30, 41, 59, 0.9)",
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.25)",
    })
    .named("input-title")

  const galleryStatusText = UIText("Скульптуры игроков в облаке LeCodes").style({
    color: "#94a3b8",
    fontSize: 11,
  })

  const galleryItemsSignal = signal<CreationDto[]>([])

  const fallbackGalleryRows = (): CreationDto[] =>
    SANDBOX_PRESETS.map((p, idx) => ({
      id: -(idx + 1),
      title: p.title,
      author: p.author,
      mood: p.mood,
      bpm: p.emitter.bpm,
      emitterJson: JSON.stringify(p.emitter),
      piecesJson: JSON.stringify(p.pieces),
      likes: 12 - idx * 3,
      createdAt: Date.now(),
    }))

  const loadGalleryList = async () => {
    galleryStatusText.text = "Синхронизация с облаком LeCodes..."
    try {
      const rows = await listCreations()
      const list = rows.length > 0 ? rows : fallbackGalleryRows()
      galleryItemsSignal.value = list.slice(0, 12)
      galleryStatusText.text = `В облачной галерее: ${list.length}`
    } catch {
      const local = fallbackGalleryRows()
      galleryItemsSignal.value = local
      galleryStatusText.text = "Локальная коллекция созвездий"
    }
  }

  const publishBtn = UIButton(
    UIText("Опубликовать").style({ color: "#090e1f", fontSize: 12, fontWeight: 800 }),
  )
    .style({
      paddingVertical: 9,
      paddingHorizontal: 13,
      borderRadius: 12,
      backgroundColor: "#38bdf8",
      $pressed: { opacity: 0.85 },
    })
    .named("btn-publish")
    .onClick(async () => {
      soundEngine.playUiTick()
      const chosenTitle =
        titleInput.value.trim() || engine.activeTitle || `Эфир #${Math.floor(100 + Math.random() * 899)}`
      try {
        await publishCreation({
          title: chosenTitle,
          author: "Мастер Эфира",
          mood: engine.mood,
          bpm: engine.emitter.bpm,
          emitterJson: JSON.stringify(engine.emitter),
          piecesJson: JSON.stringify(engine.pieces),
        })
        titleInput.value = ""
        toast("Опубликовано в Галерею!")
        await loadGalleryList()
      } catch {
        toast("Сохранено в текущей сессии")
      }
    })

  const galleryListBox = UIScrollable(() =>
    galleryItemsSignal.value.map((item) => {
      const moodKey = (MOOD_ORDER.includes(item.mood as MoodId) ? item.mood : "aether") as MoodId
      const moodInfo = MOOD_THEMES[moodKey]
      return UIRow(
        UIColumn(
          UIText(item.title).style({ color: "#f8fafc", fontSize: 13, fontWeight: 700 }),
          UIText(`${item.author} · ${moodInfo.label} · ${item.bpm} BPM`).style({
            color: "#94a3b8",
            fontSize: 11,
          }),
        ).style({ gap: 2 }),
        UIRow(
          UIButton(UIText(`+ ${item.likes}`).style({ color: "#f472b6", fontSize: 11, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 9,
              borderRadius: 99,
              backgroundColor: "rgba(244, 114, 182, 0.16)",
            })
            .onClick(async () => {
              soundEngine.playUiTick()
              galleryItemsSignal.value = galleryItemsSignal.value.map((r) =>
                r.id === item.id ? { ...r, likes: r.likes + 1 } : r,
              )
              if (item.id > 0) {
                try {
                  await likeCreation(item.id)
                } catch {
                  // ignore offline
                }
              }
            }),
          UIButton(UIText("Открыть").style({ color: moodInfo.primaryHex, fontSize: 12, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 11,
              borderRadius: 99,
              backgroundColor: "rgba(56, 189, 248, 0.14)",
            })
            .onClick(() => {
              try {
                const em = JSON.parse(item.emitterJson) as EmitterSpec
                const pcs = JSON.parse(item.piecesJson) as PieceSpec[]
                galleryModal.hide()
                engine.loadCustomPatch(moodKey, em, pcs, item.title)
                toast(`Загружено: ${item.title}`)
              } catch {
                toast("Не удалось прочитать композицию")
              }
            }),
        ).style({ gap: 6, alignItems: "center" }),
      ).style({
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: "rgba(30, 41, 59, 0.65)",
      })
    }),
  ).style({
    maxHeight: 220,
    gap: 6,
  })

  const galleryModal = UIWidget(
    UIColumn(
      UIRow(
        UIText("Галерея Эфира").style({ color: "#f8fafc", fontSize: 16, fontWeight: 800 }),
        UIButton(UIText("Закрыть").style({ color: "#94a3b8", fontSize: 12, fontWeight: 600 }))
          .style({
            paddingVertical: 5,
            paddingHorizontal: 10,
            borderRadius: 99,
            backgroundColor: "rgba(255,255,255,0.08)",
          })
          .named("btn-close-gallery")
          .onClick(() => galleryModal.hide()),
      ).style({ justifyContent: "space-between", alignItems: "center" }),
      galleryStatusText,
      UIRow(titleInput, publishBtn).style({ gap: 6, alignItems: "center", justifyContent: "space-between" }),
      galleryListBox,
    ).style({
      width: 336,
      padding: 18,
      gap: 10,
      borderRadius: 24,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(11, 17, 34, 0.98)" : "rgba(11, 17, 34, 0.95)",
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.35)",
      boxShadow: "0 16px 40px rgba(0,0,0,0.6)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 7, 18, 0.65)",
      colorScheme: "dark",
    })
    .named("modal-gallery")
    .onOverlayTap(() => galleryModal.hide())
    .onBack(() => galleryModal.hide())

  const openGallery = () => {
    galleryModal.show()
    void loadGalleryList()
  }

  studioScene.widgets.append(topHud)
  studioScene.widgets.append(bottomHud)
  studioScene.widgets.append(concertHud)
  studioScene.widgets.append(victoryModal)
  studioScene.widgets.append(aiModal)
  studioScene.widgets.append(galleryModal)

  let lastConcertMode: boolean | null = null
  let lastIsHarmony: boolean | null = null
  let lastMood: MoodId | null = null
  let lastBpm = -1
  let lastConductor: boolean | null = null
  let lastGyro: boolean | null = null
  let lastLevelKey = ""
  let lastSandboxHint = ""
  let lastSandboxColor = ""
  let lastSelKey = ""
  let lastResPct = -1
  let lastResColor = ""
  let lastRingText = ""

  const updateResonance = (pct: number, overdrive: boolean) => {
    const clamped = Math.max(0, Math.min(100, pct))
    const color = overdrive ? "#fde047" : MOOD_THEMES[engine.mood].primaryHex
    if (clamped === lastResPct && color === lastResColor) return
    lastResPct = clamped
    lastResColor = color
    resonanceFill.style({
      width: `${clamped}%`,
      backgroundColor: color,
    })
  }

  const updateRingProgress = (text: string) => {
    if (text === lastRingText) return
    lastRingText = text
    ringBadgeText.text = text
  }

  const updateSelectedAngle = (kind: PieceKind, angle: number) => {
    const label = PIECE_LABELS[kind] ?? "Модуль"
    const key = `${kind}:${Math.round(angle)}`
    if (key === lastSelKey) return
    lastSelKey = key
    selTitleText.text = `${label} · ${Math.round(angle)}°`
  }

  const refresh = () => {
    const theme = MOOD_THEMES[engine.mood]
    if (engine.mood !== lastMood || engine.emitter.bpm !== lastBpm) {
      concertChordText.text = `Живой Концерт · ${theme.label} · ${engine.emitter.bpm} BPM`
    }

    if (engine.concertMode !== lastConcertMode) {
      lastConcertMode = engine.concertMode
      if (engine.concertMode) {
        topHud.hide()
        bottomHud.hide()
        concertHud.show()
      } else {
        concertHud.hide()
        topHud.show()
        bottomHud.show()
      }
    }
    if (engine.concertMode) return

    const isHarmony = engine.mode === "harmony"
    if (isHarmony !== lastIsHarmony || engine.mood !== lastMood) {
      modeHarmonyBtn.style({
        backgroundColor: isHarmony ? theme.primaryHex : "transparent",
      })
      modeSandboxBtn.style({
        backgroundColor: !isHarmony ? theme.primaryHex : "transparent",
      })
    }
    if (isHarmony !== lastIsHarmony) {
      lastIsHarmony = isHarmony
      harmonyBar.style({ display: isHarmony ? "flex" : "none" })
      sandboxBar.style({ display: !isHarmony ? "flex" : "none" })
      paletteRow.style({ display: !isHarmony ? "flex" : "none" })
    }

    if (isHarmony) {
      const def = HARMONY_LEVELS[engine.levelIndex]
      const ringText = engine.getRingProgressText()
      updateRingProgress(ringText)
      const lvlKey = `${engine.levelIndex}:${engine.mood}:${engine.solvedLevels.size}`
      if (lvlKey !== lastLevelKey) {
        lastLevelKey = lvlKey
        levelTitleText.text = def.title
        subtitleText.text = def.hint
        progressDotNodes.forEach((dot, i) => {
          const solved = engine.solvedLevels.has(i)
          const current = i === engine.levelIndex
          dot.style({
            width: current ? 15 : solved ? 9 : 5,
            backgroundColor: solved
              ? "#fde047"
              : current
                ? theme.primaryHex
                : "rgba(148, 163, 184, 0.32)",
          })
        })
      }
    } else {
      const titlePart = engine.activeTitle || "Свободный синтез"
      let nextHint: string
      let nextColor: string
      if (engine.overdriveTimer > 0) {
        nextHint = `• РЕЗОНАНС СВЕРХНОВОЙ · ${titlePart}`
        nextColor = "#fde047"
      } else if (engine.conductorMode) {
        nextHint = "Кисть: проведи пальцем — нарисуешь световой мост"
        nextColor = "#7dd3fc"
      } else {
        nextHint = `${titlePart} · Свайп — веер · Кисть — мосты`
        nextColor = "#94a3b8"
      }
      if (nextHint !== lastSandboxHint) {
        lastSandboxHint = nextHint
        sandboxHintText.text = nextHint
      }
      if (nextColor !== lastSandboxColor) {
        lastSandboxColor = nextColor
        sandboxHintText.style({ color: nextColor })
      }
    }

    if (engine.conductorMode !== lastConductor) {
      lastConductor = engine.conductorMode
      conductorBtnText.text = engine.conductorMode ? "Кисть*" : "Кисть"
      conductorBtnText.style({ color: engine.conductorMode ? "#090e1f" : "#e2e8f0" })
      conductorBtn.style({
        backgroundColor: engine.conductorMode ? "#fde047" : "rgba(56, 189, 248, 0.14)",
        borderColor: engine.conductorMode ? "#fde047" : "rgba(56, 189, 248, 0.42)",
      })
    }

    if (engine.mood !== lastMood) {
      lastMood = engine.mood
      moodBtnText.text = `• ${theme.label}`
      moodBtnText.style({ color: theme.primaryHex })
    }
    if (engine.emitter.bpm !== lastBpm) {
      lastBpm = engine.emitter.bpm
      bpmText.text = `${engine.emitter.bpm} BPM`
    }
    if (engine.gyroEnabled !== lastGyro) {
      lastGyro = engine.gyroEnabled
      gyroText.text = engine.gyroEnabled ? "Гиро*" : "Гиро"
      gyroText.style({ color: engine.gyroEnabled ? "#fde047" : "#cbd5e1" })
    }

    updateResonance(Math.round(engine.getSupernovaProgress() * 100), engine.overdriveTimer > 0)

    const sel = engine.getSelectedPiece()
    if (sel && !sel.locked) {
      const selKey = `${sel.id}:${Math.round(sel.angle)}:${isHarmony ? 1 : 0}`
      if (selKey !== lastSelKey) {
        lastSelKey = selKey
        const label = PIECE_LABELS[sel.kind] ?? "Модуль"
        selTitleText.text = `${label} · ${Math.round(sel.angle)}°`
        deletePieceBtn.style({ display: isHarmony ? "none" : "flex" })
        inspectorRow.style({ display: "flex" })
      }
    } else if (lastSelKey !== "none") {
      lastSelKey = "none"
      inspectorRow.style({ display: "none" })
    }
  }

  const showVictory = (lvlIdx: number, isFinal: boolean) => {
    const def = HARMONY_LEVELS[lvlIdx]
    victoryHeadline.text = isFinal ? "СИМФОНИЯ ЗАВЕРШЕНА!" : "СОЗВЕЗДИЕ ПРОБУЖДЕНО"
    victoryBody.text = isFinal
      ? `Все ${HARMONY_LEVELS.length} созвездий открыты! Попробуй Свободный Синтез, AI Vision и AR-комнату.`
      : `Этап «${def.title}» зазвучал в полной гармонии.`
    victoryNextLabel.text = isFinal ? "Открыть Синтез →" : "Следующий этап →"
    victoryModal.show()
  }

  refresh()
  return { refresh, updateResonance, updateRingProgress, updateSelectedAngle, showVictory }
}

export function attachArUI(
  arScene: ARScene,
  engine: AetherEngine,
  onExitAR: () => void,
): void {
  const arSubtitle = UIText(
    "1 палец — двигать · 2 пальца — масштаб · «AI комнаты» читает кадр!",
  ).style({
    color: "#e2e8f0",
    fontSize: 11,
    textAlign: "center",
  })

  const arTop = UIWidget(
    UIColumn(
      UIText("AETHER AR · Живая скульптура в комнате").style({
        color: "#fde047",
        fontSize: 13,
        fontWeight: 800,
        textAlign: "center",
      }),
      arSubtitle,
    ).style({
      paddingVertical: 8,
      paddingHorizontal: 14,
      gap: 2,
      borderRadius: 18,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(8, 13, 30, 0.9)" : "rgba(8, 13, 30, 0.8)",
      backdropBlur: HUD_BLUR,
      borderWidth: 1,
      borderColor: "rgba(253, 224, 71, 0.4)",
    }),
  ).style({
    top: "safe-top",
    left: 14,
    right: 14,
    paddingTop: 8,
    colorScheme: "dark",
  })

  let arVisionBusy = false

  const arBottom = UIWidget(
    UIColumn(
      UIRow(
        UIButton(UIText("Волна").style({ color: "#fde047", fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 99,
            backgroundColor: "rgba(250, 204, 21, 0.18)",
            borderWidth: 1,
            borderColor: "rgba(250, 204, 21, 0.45)",
          })
          .named("btn-ar-burst")
          .onClick(() => {
            engine.triggerArpeggioBurst()
          }),
        UIButton(UIText("AI комнаты").style({ color: "#e9d5ff", fontSize: 11.5, fontWeight: 800 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 99,
            backgroundColor: "rgba(168, 85, 247, 0.28)",
            borderWidth: 1,
            borderColor: "rgba(192, 132, 252, 0.55)",
          })
          .named("btn-ar-vision")
          .onClick(async () => {
            if (arVisionBusy) return
            arVisionBusy = true
            soundEngine.playUiTick()
            arSubtitle.text = "AI Vision читает твою комнату..."
            try {
              const frame = await arScene.captureFrame()
              const res = await composeSculptureFromPhoto(frame, "Моя комната в AR")
              engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
              arSubtitle.text = `${res.title} · ${res.poeticNote}`
              toast(`Комната → ${res.title}`)
            } catch {
              arSubtitle.text = "1 палец — двигать · 2 пальца — масштаб и поворот"
              toast("Не удалось считать кадр AR")
            } finally {
              arVisionBusy = false
            }
          }),
        UIButton(UIText("Фото").style({ color: "#38bdf8", fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 99,
            backgroundColor: "rgba(56, 189, 248, 0.18)",
            borderWidth: 1,
            borderColor: "rgba(56, 189, 248, 0.45)",
          })
          .named("btn-ar-capture")
          .onClick(() => {
            void engine.captureAndShare()
          }),
      ).style({ gap: 6, justifyContent: "center" }),
      UIRow(
        UIButton(UIText("На стол").style({ color: "#f8fafc", fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 99,
            backgroundColor: "rgba(255, 255, 255, 0.12)",
          })
          .onClick(() => {
            soundEngine.playUiTick()
            arScene.placeRoot()
          }),
        UIButton(UIText("Тембр").style({ color: "#fde047", fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 12,
            borderRadius: 99,
            backgroundColor: "rgba(255, 255, 255, 0.12)",
          })
          .onClick(() => {
            soundEngine.playUiTick()
            const nextIdx = (MOOD_ORDER.indexOf(engine.mood) + 1) % MOOD_ORDER.length
            engine.setMood(MOOD_ORDER[nextIdx], true)
            toast(`Тембр: ${MOOD_THEMES[engine.mood].label}`)
          }),
        UIButton(UIText("← В 3D").style({ color: "#090e1f", fontSize: 11.5, fontWeight: 800 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 14,
            borderRadius: 99,
            backgroundColor: "#38bdf8",
          })
          .named("btn-exit-ar")
          .onClick(() => {
            soundEngine.playUiTick()
            onExitAR()
          }),
      ).style({ gap: 6, justifyContent: "center" }),
    ).style({
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 20,
      backgroundColor: IS_OPAQUE_HUD ? "rgba(8, 13, 30, 0.92)" : "rgba(8, 13, 30, 0.84)",
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.22)",
    }),
  ).style({
    bottom: "safe-bottom",
    paddingBottom: 10,
    colorScheme: "dark",
  })

  arScene.widgets.append(arTop)
  arScene.widgets.append(arBottom)
}
