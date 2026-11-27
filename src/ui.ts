import {
  composeSculpture,
  likeCreation,
  listCreations,
  publishCreation,
  type CreationDto,
} from "../aether.server"
import type { AetherEngine } from "./engine"
import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { soundEngine } from "./sound"
import { MOOD_THEMES, type EmitterSpec, type MoodId, type PieceKind, type PieceSpec } from "./types"

const PIECE_LABELS: Record<PieceKind, string> = {
  prism: "Призма",
  bumper: "Батут",
  well: "Грави-линза",
  splitter: "Сплиттер",
  ring: "Кольцо",
  wall: "Монолит",
}

const MOOD_ORDER: MoodId[] = ["aether", "neon", "zen"]

const AI_QUICK_PROMPTS = [
  "Северное сияние",
  "Дождливый Токио",
  "Хрустальный водопад",
  "Сад луны",
]

export interface AetherUIHandle {
  refresh(): void
  showVictory(levelIndex: number, isFinal: boolean): void
}

export function attachStudioUI(
  studioScene: Scene,
  engine: AetherEngine,
  onEnterAR: () => void,
): AetherUIHandle {
  // --- Top HUD (uses strictly Manrope-verified glyphs: · × ‹ › ← → + − ° •) ---
  const modeHarmonyBtn = UIButton(
    UIText("Гармония").style({ color: "#ffffff", fontSize: 12, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 9,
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
    UIText("Синтез").style({ color: "#cbd5e1", fontSize: 12, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 9,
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

  const aiBtn = UIButton(UIText("AI").style({ color: "#c084fc", fontSize: 12, fontWeight: 800 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 9,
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

  const arBtn = UIButton(UIText("AR").style({ color: "#fde047", fontSize: 12, fontWeight: 800 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 8,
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
    UIText("Галерея").style({ color: "#e2e8f0", fontSize: 11, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 5,
      paddingHorizontal: 8,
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
    fontSize: 14,
    fontWeight: 700,
  })
  const ringBadgeText = UIText("Резонанс: 0/4").style({
    color: "#fde047",
    fontSize: 12,
    fontWeight: 700,
  })
  const subtitleText = UIText("").style({
    color: "#94a3b8",
    fontSize: 11,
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
      UIColumn(levelTitleText, ringBadgeText).style({ alignItems: "center", gap: 2 }),
      UIRow(resetBtn, nextLvlBtn).style({ gap: 6, alignItems: "center" }),
    ).style({ justifyContent: "space-between", alignItems: "center" }),
    subtitleText,
  ).style({
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(8, 13, 30, 0.76)",
    backdropBlur: 18,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  // --- Sandbox Presets Sub-bar ---
  const makePresetBtn = (idx: number, label: string) =>
    UIButton(UIText(label).style({ color: "#e2e8f0", fontSize: 12, fontWeight: 600 }))
      .style({
        paddingVertical: 5,
        paddingHorizontal: 10,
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

  const clearBtn = UIButton(UIText("Очистить").style({ color: "#fca5a5", fontSize: 12, fontWeight: 600 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 10,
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
      clearBtn,
    ).style({ gap: 6, justifyContent: "center", flexWrap: "wrap" }),
    sandboxHintText,
  ).style({
    display: "none",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(8, 13, 30, 0.76)",
    backdropBlur: 18,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  const topHud = UIWidget(
    UIRow(
      UIRow(
        UIText("AETHER").style({
          color: "#f8fafc",
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: 1.0,
          marginRight: 2,
        }),
        UIRow(modeHarmonyBtn, modeSandboxBtn).style({
          backgroundColor: "rgba(15, 23, 42, 0.85)",
          borderRadius: 99,
          padding: 2,
          borderWidth: 1,
          borderColor: "rgba(148, 163, 184, 0.2)",
        }),
      ).style({ alignItems: "center", gap: 4 }),
      UIRow(aiBtn, arBtn, galleryBtn).style({ alignItems: "center", gap: 4 }),
    ).style({
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 5,
      paddingHorizontal: 9,
      borderRadius: 99,
      backgroundColor: "rgba(8, 13, 30, 0.8)",
      backdropBlur: 20,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.18)",
    }),
    harmonyBar,
    sandboxBar,
  )
    .style({
      top: "safe-top",
      left: 10,
      right: 10,
      paddingTop: 6,
      gap: 6,
      colorScheme: "dark",
    })
    .named("hud-top")

  // --- Embedded Selected Contraption Inspector Row (lives inside bottomHud -> ZERO overlap!) ---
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

  // --- Bottom Dock (Single-Row Sandbox Palette + Live Controls + Safe-Bottom) ---
  const makeAddBtn = (kind: PieceKind, label: string, accent: string) =>
    UIButton(UIText(`+${label}`).style({ color: "#f8fafc", fontSize: 11, fontWeight: 700 }))
      .style({
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 10,
        backgroundColor: "rgba(30, 41, 59, 0.85)",
        borderWidth: 1,
        borderColor: accent,
        $pressed: { opacity: 0.75 },
      })
      .named(`add-${kind}`)
      .onClick(() => engine.addPiece(kind))

  const paletteRow = UIRow(
    makeAddBtn("prism", "Призма", "rgba(56, 189, 248, 0.55)"),
    makeAddBtn("bumper", "Батут", "rgba(244, 63, 94, 0.55)"),
    makeAddBtn("well", "Линза", "rgba(168, 85, 247, 0.55)"),
    makeAddBtn("splitter", "Сплит", "rgba(251, 191, 36, 0.55)"),
    makeAddBtn("ring", "Кольцо", "rgba(253, 224, 71, 0.55)"),
  ).style({
    display: "none",
    gap: 5,
    justifyContent: "center",
    alignItems: "center",
  })

  const moodBtnText = UIText("Тембр: Эфир").style({ color: "#38bdf8", fontSize: 10.5, fontWeight: 700 })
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
      paddingHorizontal: 7,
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
      paddingHorizontal: 7,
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
      paddingHorizontal: 7,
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

  const bottomHud = UIWidget(
    inspectorRow,
    paletteRow,
    UIRow(moodBtn, bpmBtn, gyroBtn, concertBtn, captureBtn, muteBtn).style({
      gap: 4,
      justifyContent: "center",
      alignItems: "center",
      flexWrap: "wrap",
    }),
  )
    .style({
      bottom: "safe-bottom",
      left: 10,
      right: 10,
      paddingTop: 8,
      paddingBottom: 10,
      paddingHorizontal: 9,
      gap: 7,
      borderRadius: 20,
      backgroundColor: "rgba(8, 13, 30, 0.82)",
      backdropBlur: 20,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.18)",
      colorScheme: "dark",
    })
    .named("hud-bottom")

  // --- Concert Mode Floating Controls ---
  const concertHud = UIWidget(
    UIRow(
      UIButton(UIText("Фото").style({ color: "#38bdf8", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 8,
          paddingHorizontal: 13,
          borderRadius: 99,
          backgroundColor: "rgba(15, 23, 42, 0.78)",
          backdropBlur: 18,
          borderWidth: 1,
          borderColor: "rgba(56, 189, 248, 0.45)",
        })
        .onClick(() => {
          void engine.captureAndShare()
        }),
      UIButton(
        UIText("Живой Концерт · Вернуть панель").style({
          color: "#f8fafc",
          fontSize: 12,
          fontWeight: 700,
        }),
      )
        .style({
          paddingVertical: 8,
          paddingHorizontal: 15,
          borderRadius: 99,
          backgroundColor: "rgba(15, 23, 42, 0.78)",
          backdropBlur: 18,
          borderWidth: 1,
          borderColor: "rgba(168, 85, 247, 0.45)",
        })
        .named("btn-exit-concert")
        .onClick(() => {
          soundEngine.playUiTick()
          engine.setConcertMode(false)
        }),
    ).style({ gap: 8, justifyContent: "center", alignItems: "center" }),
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
  const victoryNextLabel = UIText("Следующее созвездие →").style({
    color: "#090e1f",
    fontSize: 13,
    fontWeight: 800,
  })
  const victoryNextBtn = UIButton(victoryNextLabel)
    .style({
      paddingVertical: 10,
      paddingHorizontal: 18,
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
    UIText("Слушать дальше").style({ color: "#94a3b8", fontSize: 12, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 8,
      paddingHorizontal: 14,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.06)",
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
      width: 320,
      padding: 22,
      gap: 10,
      alignItems: "center",
      borderRadius: 24,
      backgroundColor: "rgba(10, 16, 36, 0.94)",
      backdropBlur: 24,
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

  // --- Built-in LeCodes AI Composer Modal (`ai.send<T>`) ---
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
    "LeCodes AI превратит 2–3 слова в живую 3D музыкальную скульптуру",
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
      toast("Не удалось связаться с AI — попробуй снова")
    } finally {
      aiBusy = false
      aiStatusText.text = "LeCodes AI превратит 2–3 слова в живую 3D музыкальную скульптуру"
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
    UIText("Создать скульптуру →").style({ color: "#090e1f", fontSize: 13, fontWeight: 800 }),
  )
    .style({
      paddingVertical: 10,
      paddingHorizontal: 18,
      borderRadius: 12,
      backgroundColor: "#c084fc",
      $pressed: { opacity: 0.85 },
    })
    .named("btn-ai-go")
    .onClick(() => {
      soundEngine.playUiTick()
      void runAiCompose(aiInput.value)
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
      aiSubmitBtn,
    ).style({
      width: 336,
      padding: 18,
      gap: 10,
      borderRadius: 24,
      backgroundColor: "rgba(12, 16, 36, 0.96)",
      backdropBlur: 24,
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

  // --- Cloud Gallery Modal (LeCodes Zero-Ops DB + Seeded Showcase) ---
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
      const chosenTitle = titleInput.value.trim() || engine.activeTitle || `Эфир #${Math.floor(100 + Math.random() * 899)}`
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
        toast("Скульптура опубликована в Галерею!")
        await loadGalleryList()
      } catch {
        toast("Сохранено в текущей сессии")
      }
    })

  const galleryListBox = UIScrollable(() =>
    galleryItemsSignal.value.map((item) =>
      UIRow(
        UIColumn(
          UIText(item.title).style({ color: "#f8fafc", fontSize: 13, fontWeight: 700 }),
          UIText(`${item.author} · ${item.bpm} BPM`).style({ color: "#94a3b8", fontSize: 11 }),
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
              // Optimistic increment so likes always respond snappily
              galleryItemsSignal.value = galleryItemsSignal.value.map((r) =>
                r.id === item.id ? { ...r, likes: r.likes + 1 } : r,
              )
              if (item.id > 0) {
                try {
                  await likeCreation(item.id)
                } catch {
                  // keep optimistic state offline
                }
              }
            }),
          UIButton(UIText("Открыть").style({ color: "#38bdf8", fontSize: 12, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 11,
              borderRadius: 99,
              backgroundColor: "rgba(56, 189, 248, 0.16)",
            })
            .onClick(() => {
              try {
                const em = JSON.parse(item.emitterJson) as EmitterSpec
                const pcs = JSON.parse(item.piecesJson) as PieceSpec[]
                const m = (MOOD_ORDER.includes(item.mood as MoodId) ? item.mood : "aether") as MoodId
                galleryModal.hide()
                engine.loadCustomPatch(m, em, pcs, item.title)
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
      }),
    ),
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
      backgroundColor: "rgba(11, 17, 34, 0.95)",
      backdropBlur: 24,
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

  const refresh = () => {
    if (engine.concertMode) {
      topHud.hide()
      bottomHud.hide()
      concertHud.show()
      return
    }
    concertHud.hide()
    topHud.show()
    bottomHud.show()

    const theme = MOOD_THEMES[engine.mood]
    const isHarmony = engine.mode === "harmony"

    modeHarmonyBtn.style({
      backgroundColor: isHarmony ? theme.primaryHex : "transparent",
    })
    modeSandboxBtn.style({
      backgroundColor: !isHarmony ? theme.primaryHex : "transparent",
    })

    harmonyBar.style({ display: isHarmony ? "flex" : "none" })
    sandboxBar.style({ display: !isHarmony ? "flex" : "none" })
    paletteRow.style({ display: !isHarmony ? "flex" : "none" })

    if (isHarmony) {
      const def = HARMONY_LEVELS[engine.levelIndex]
      levelTitleText.text = def.title
      ringBadgeText.text = engine.getRingProgressText()
      subtitleText.text = def.hint
    } else if (engine.activeTitle) {
      sandboxHintText.text = `${engine.activeTitle} · Тап — сфера · Свайп — арпеджио`
    }

    moodBtnText.text = `Тембр: ${theme.label}`
    moodBtnText.style({ color: theme.primaryHex })
    bpmText.text = `${engine.emitter.bpm} BPM`
    gyroText.text = engine.gyroEnabled ? "Гиро: ВКЛ" : "Гиро"
    gyroText.style({ color: engine.gyroEnabled ? "#fde047" : "#cbd5e1" })

    const sel = engine.getSelectedPiece()
    if (sel && !sel.locked) {
      const label = PIECE_LABELS[sel.kind] ?? "Модуль"
      selTitleText.text = `${label} · ${Math.round(sel.angle)}°`
      deletePieceBtn.style({ display: isHarmony ? "none" : "flex" })
      inspectorRow.style({ display: "flex" })
    } else {
      inspectorRow.style({ display: "none" })
    }
  }

  const showVictory = (lvlIdx: number, isFinal: boolean) => {
    const def = HARMONY_LEVELS[lvlIdx]
    victoryHeadline.text = isFinal ? "СИМФОНИЯ ЗАВЕРШЕНА!" : "СОЗВЕЗДИЕ ПРОБУЖДЕНО"
    victoryBody.text = isFinal
      ? "Все 6 гармонических созвездий открыты! Попробуй Свободный Синтез, AI Композитор и AR."
      : `Этап «${def.title}» зазвучал в полной гармонии.`
    victoryNextLabel.text = isFinal ? "Открыть Свободный Синтез →" : "Следующее созвездие →"
    victoryModal.show()
  }

  refresh()
  return { refresh, showVictory }
}

export function attachArUI(
  arScene: ARScene,
  engine: AetherEngine,
  onExitAR: () => void,
): void {
  const arTop = UIWidget(
    UIColumn(
      UIText("AETHER AR · Живая скульптура в комнате").style({
        color: "#fde047",
        fontSize: 13,
        fontWeight: 800,
        textAlign: "center",
      }),
      UIText("1 палец — двигать по столу · 2 пальца — масштаб и поворот").style({
        color: "#e2e8f0",
        fontSize: 11,
        textAlign: "center",
      }),
    ).style({
      paddingVertical: 8,
      paddingHorizontal: 14,
      gap: 2,
      borderRadius: 18,
      backgroundColor: "rgba(8, 13, 30, 0.8)",
      backdropBlur: 18,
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

  const arBottom = UIWidget(
    UIRow(
      UIButton(UIText("На стол").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 8,
          paddingHorizontal: 12,
          borderRadius: 99,
          backgroundColor: "rgba(56, 189, 248, 0.25)",
          borderWidth: 1,
          borderColor: "rgba(56, 189, 248, 0.5)",
        })
        .onClick(() => {
          soundEngine.playUiTick()
          arScene.placeRoot()
        }),
      UIButton(UIText("Тембр").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 8,
          paddingHorizontal: 12,
          borderRadius: 99,
          backgroundColor: "rgba(250, 204, 21, 0.18)",
          borderWidth: 1,
          borderColor: "rgba(250, 204, 21, 0.45)",
        })
        .onClick(() => {
          soundEngine.playUiTick()
          const nextIdx = (MOOD_ORDER.indexOf(engine.mood) + 1) % MOOD_ORDER.length
          engine.setMood(MOOD_ORDER[nextIdx], true)
          toast(`Тембр: ${MOOD_THEMES[engine.mood].label}`)
        }),
      UIButton(UIText("Фото").style({ color: "#c084fc", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 8,
          paddingHorizontal: 12,
          borderRadius: 99,
          backgroundColor: "rgba(168, 85, 247, 0.22)",
          borderWidth: 1,
          borderColor: "rgba(192, 132, 252, 0.45)",
        })
        .named("btn-ar-capture")
        .onClick(() => {
          void engine.captureAndShare()
        }),
      UIButton(UIText("← В 3D").style({ color: "#090e1f", fontSize: 12, fontWeight: 800 }))
        .style({
          paddingVertical: 8,
          paddingHorizontal: 13,
          borderRadius: 99,
          backgroundColor: "#38bdf8",
        })
        .named("btn-exit-ar")
        .onClick(() => {
          soundEngine.playUiTick()
          onExitAR()
        }),
    ).style({
      gap: 6,
      justifyContent: "center",
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(8, 13, 30, 0.84)",
      backdropBlur: 20,
    }),
  ).style({
    bottom: "safe-bottom",
    paddingBottom: 10,
    colorScheme: "dark",
  })

  arScene.widgets.append(arTop)
  arScene.widgets.append(arBottom)
}
