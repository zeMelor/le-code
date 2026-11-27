import { likeCreation, listCreations, publishCreation, type CreationDto } from "../aether.server"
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

export interface AetherUIHandle {
  refresh(): void
  showVictory(levelIndex: number, isFinal: boolean): void
}

export function attachStudioUI(
  studioScene: Scene,
  engine: AetherEngine,
  onEnterAR: () => void,
): AetherUIHandle {
  // --- Top HUD ---
  const modeHarmonyBtn = UIButton(
    UIText("Гармония").style({ color: "#ffffff", fontSize: 12, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 6,
      paddingHorizontal: 10,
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
      paddingVertical: 6,
      paddingHorizontal: 10,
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

  const arBtn = UIButton(UIText("AR").style({ color: "#fde047", fontSize: 12, fontWeight: 800 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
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
    UIText("Галерея").style({ color: "#e2e8f0", fontSize: 12, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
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

  const muteLabel = UIText("Звук").style({ color: "#94a3b8", fontSize: 11, fontWeight: 600 })
  const muteBtn = UIButton(muteLabel)
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.07)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-mute")
    .onClick(() => {
      const muted = soundEngine.toggleMute()
      muteLabel.text = muted ? "Без зв." : "Звук"
      muteLabel.style({ color: muted ? "#f87171" : "#94a3b8" })
    })

  // Harmony Context Sub-bar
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
      const maxReachable = Math.max(engine.unlockedLevel, engine.levelIndex)
      if (engine.levelIndex < HARMONY_LEVELS.length - 1 && engine.levelIndex < maxReachable + 1) {
        soundEngine.playUiTick()
        victoryModal.hide()
        engine.loadHarmonyLevel(engine.levelIndex + 1)
      } else if (engine.levelIndex >= HARMONY_LEVELS.length - 1) {
        engine.loadPreset(0)
      }
    })

  const resetBtn = UIButton(UIText("Сброс").style({ color: "#cbd5e1", fontSize: 11, fontWeight: 600 }))
    .style({
      paddingVertical: 5,
      paddingHorizontal: 10,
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
    backgroundColor: "rgba(9, 14, 31, 0.72)",
    backdropBlur: 18,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  // Sandbox Presets Sub-bar
  const makePresetBtn = (idx: number, label: string) =>
    UIButton(UIText(label).style({ color: "#e2e8f0", fontSize: 12, fontWeight: 600 }))
      .style({
        paddingVertical: 6,
        paddingHorizontal: 11,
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
      paddingVertical: 6,
      paddingHorizontal: 11,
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

  const sandboxBar = UIColumn(
    UIRow(
      makePresetBtn(0, "Орион"),
      makePresetBtn(1, "Кибер"),
      makePresetBtn(2, "Киото"),
      clearBtn,
    ).style({ gap: 6, justifyContent: "center", flexWrap: "wrap" }),
    UIText("Тап в пустое место — новая сфера · Перетаскивай модули и источник").style({
      color: "#94a3b8",
      fontSize: 11,
      textAlign: "center",
    }),
  ).style({
    display: "none",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "rgba(9, 14, 31, 0.72)",
    backdropBlur: 18,
    borderWidth: 1,
    borderColor: "rgba(148, 163, 184, 0.16)",
  })

  const topHud = UIWidget(
    UIRow(
      UIRow(
        UIText("✦ AETHER").style({
          color: "#f8fafc",
          fontSize: 13,
          fontWeight: 800,
          letterSpacing: 0.8,
          marginRight: 4,
        }),
        UIRow(modeHarmonyBtn, modeSandboxBtn).style({
          backgroundColor: "rgba(15, 23, 42, 0.85)",
          borderRadius: 99,
          padding: 3,
          borderWidth: 1,
          borderColor: "rgba(148, 163, 184, 0.2)",
        }),
      ).style({ alignItems: "center", gap: 4 }),
      UIRow(arBtn, galleryBtn).style({ alignItems: "center", gap: 5 }),
    ).style({
      justifyContent: "space-between",
      alignItems: "center",
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(9, 14, 31, 0.78)",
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

  // --- Floating Selected Contraption Inspector ---
  const selTitleText = UIText("Призма").style({
    color: "#38bdf8",
    fontSize: 12,
    fontWeight: 700,
  })

  const rotLeftBtn = UIButton(UIText("↺ -15°").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.12)",
      $pressed: { opacity: 0.75 },
    })
    .named("rot-left")
    .onClick(() => engine.rotateSelected(-15))

  const rotRightBtn = UIButton(UIText("↻ +15°").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: 99,
      backgroundColor: "rgba(255,255,255,0.12)",
      $pressed: { opacity: 0.75 },
    })
    .named("rot-right")
    .onClick(() => engine.rotateSelected(15))

  const tuneBtn = UIButton(UIText("♪ Тон").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 11,
      borderRadius: 99,
      backgroundColor: "rgba(250, 204, 21, 0.16)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-tune")
    .onClick(() => engine.tuneSelectedNote())

  const deletePieceBtn = UIButton(UIText("✕").style({ color: "#fca5a5", fontSize: 12, fontWeight: 800 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 99,
      backgroundColor: "rgba(244, 63, 94, 0.2)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-delete")
    .onClick(() => engine.deleteSelected())

  const inspectorHud = UIWidget(
    UIRow(selTitleText, rotLeftBtn, rotRightBtn, tuneBtn, deletePieceBtn).style({
      gap: 7,
      alignItems: "center",
      paddingVertical: 7,
      paddingHorizontal: 14,
      borderRadius: 99,
      backgroundColor: "rgba(15, 23, 42, 0.88)",
      backdropBlur: 20,
      borderWidth: 1,
      borderColor: "rgba(56, 189, 248, 0.42)",
    }),
  )
    .style({
      display: "none",
      bottom: 106,
      colorScheme: "dark",
    })
    .named("hud-inspector")

  // --- Bottom Dock (Palette in Sandbox + Live Controls) ---
  const makeAddBtn = (kind: PieceKind, label: string, accent: string) =>
    UIButton(UIText(`+ ${label}`).style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
      .style({
        paddingVertical: 7,
        paddingHorizontal: 11,
        borderRadius: 12,
        backgroundColor: "rgba(30, 41, 59, 0.85)",
        borderWidth: 1,
        borderColor: accent,
        $pressed: { opacity: 0.75 },
      })
      .named(`add-${kind}`)
      .onClick(() => engine.addPiece(kind))

  const paletteRow = UIRow(
    makeAddBtn("prism", "Призма", "rgba(56, 189, 248, 0.5)"),
    makeAddBtn("bumper", "Батут", "rgba(244, 63, 94, 0.5)"),
    makeAddBtn("well", "Линза", "rgba(168, 85, 247, 0.5)"),
    makeAddBtn("splitter", "Сплит", "rgba(251, 191, 36, 0.5)"),
    makeAddBtn("ring", "Кольцо", "rgba(253, 224, 71, 0.5)"),
  ).style({
    display: "none",
    gap: 5,
    justifyContent: "center",
    flexWrap: "wrap",
  })

  const moodBtnText = UIText("Тембр: Эфир").style({ color: "#38bdf8", fontSize: 11, fontWeight: 700 })
  const moodBtn = UIButton(moodBtnText)
    .style({
      paddingVertical: 6,
      paddingHorizontal: 10,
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

  const bpmText = UIText("92 BPM").style({ color: "#e2e8f0", fontSize: 11, fontWeight: 700 })
  const bpmBtn = UIButton(bpmText)
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
      borderRadius: 99,
      backgroundColor: "rgba(255, 255, 255, 0.08)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-bpm")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.cycleBpm()
    })

  const gyroText = UIText("Гиро").style({ color: "#cbd5e1", fontSize: 11, fontWeight: 600 })
  const gyroBtn = UIButton(gyroText)
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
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
    UIText("Концерт").style({ color: "#e2e8f0", fontSize: 11, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 6,
      paddingHorizontal: 9,
      borderRadius: 99,
      backgroundColor: "rgba(168, 85, 247, 0.18)",
      borderWidth: 1,
      borderColor: "rgba(168, 85, 247, 0.35)",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-concert")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.concertMode = true
      refresh()
    })

  const bottomHud = UIWidget(
    paletteRow,
    UIRow(moodBtn, bpmBtn, gyroBtn, concertBtn, muteBtn).style({
      gap: 6,
      justifyContent: "center",
      alignItems: "center",
      flexWrap: "wrap",
    }),
  )
    .style({
      bottom: 10,
      left: 10,
      right: 10,
      paddingVertical: 8,
      paddingHorizontal: 10,
      gap: 7,
      borderRadius: 20,
      backgroundColor: "rgba(9, 14, 31, 0.78)",
      backdropBlur: 20,
      borderWidth: 1,
      borderColor: "rgba(148, 163, 184, 0.18)",
      colorScheme: "dark",
    })
    .named("hud-bottom")

  // --- Concert Mode Floating Exit Pill ---
  const concertHud = UIWidget(
    UIButton(
      UIText("✦ Живой Концерт · Вернуть интерфейс").style({
        color: "#f8fafc",
        fontSize: 12,
        fontWeight: 700,
      }),
    )
      .style({
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 99,
        backgroundColor: "rgba(15, 23, 42, 0.78)",
        backdropBlur: 18,
        borderWidth: 1,
        borderColor: "rgba(168, 85, 247, 0.45)",
      })
      .named("btn-exit-concert")
      .onClick(() => {
        soundEngine.playUiTick()
        engine.concertMode = false
        refresh()
      }),
  ).style({
    display: "none",
    bottom: 18,
    colorScheme: "dark",
  })

  // --- Level Victory Modal ---
  const victoryHeadline = UIText("✦ СОЗВЕЗДИЕ ПРОБУЖДЕНО").style({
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
    fontSize: 14,
    fontWeight: 800,
  })
  const victoryNextBtn = UIButton(victoryNextLabel)
    .style({
      paddingVertical: 11,
      paddingHorizontal: 22,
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
    UIText("Слушать дальше").style({ color: "#94a3b8", fontSize: 13, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 8,
      paddingHorizontal: 16,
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
      UIRow(victoryStayBtn, victoryNextBtn).style({ gap: 10, marginTop: 8, justifyContent: "center" }),
    ).style({
      width: 320,
      padding: 22,
      gap: 10,
      alignItems: "center",
      borderRadius: 24,
      backgroundColor: "rgba(12, 18, 38, 0.94)",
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

  // --- Cloud Gallery Modal (LeCodes Zero-Ops DB + Offline Fallback) ---
  const titleInput = UIInput({
    placeholder: "Имя твоей скульптуры...",
    placeholderColor: "#64748b",
    maxLength: 36,
    keyboardShrink: false,
  })
    .style({
      width: 195,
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
      const merged = [...rows, ...fallbackGalleryRows()].slice(0, 8)
      galleryItemsSignal.value = merged
      galleryStatusText.text = `Доступно композиций: ${merged.length}`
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
      const chosenTitle = titleInput.value.trim() || `Эфир #${Math.floor(100 + Math.random() * 899)}`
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
          UIButton(UIText(`♥ ${item.likes}`).style({ color: "#f472b6", fontSize: 11, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 9,
              borderRadius: 99,
              backgroundColor: "rgba(244, 114, 182, 0.14)",
            })
            .onClick(async () => {
              soundEngine.playUiTick()
              if (item.id > 0) {
                try {
                  await likeCreation(item.id)
                  await loadGalleryList()
                } catch {
                  // ignore offline error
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
                engine.loadCustomPatch(m, em, pcs)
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
        UIText("✦ Галерея Эфира").style({ color: "#f8fafc", fontSize: 16, fontWeight: 800 }),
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
  studioScene.widgets.append(inspectorHud)
  studioScene.widgets.append(bottomHud)
  studioScene.widgets.append(concertHud)
  studioScene.widgets.append(victoryModal)
  studioScene.widgets.append(galleryModal)

  const refresh = () => {
    if (engine.concertMode) {
      topHud.hide()
      inspectorHud.hide()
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
      inspectorHud.show()
    } else {
      inspectorHud.hide()
    }
  }

  const showVictory = (lvlIdx: number, isFinal: boolean) => {
    const def = HARMONY_LEVELS[lvlIdx]
    victoryHeadline.text = isFinal ? "✦ СИМФОНИЯ ЗАВЕРШЕНА!" : "✦ СОЗВЕЗДИЕ ПРОБУЖДЕНО"
    victoryBody.text = isFinal
      ? "Все 6 гармонических созвездий открыты! Теперь тебе доступен полный Свободный Синтез и AR."
      : `Этап «${def.title}» зазвучал в полной гармонии.`
    victoryNextLabel.text = isFinal ? "Открыть Свободный Синтез ✦" : "Следующее созвездие →"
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
      UIText("✦ AETHER AR · Живая скульптура в комнате").style({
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
      backgroundColor: "rgba(9, 14, 31, 0.78)",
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
      UIButton(UIText("Перед собой").style({ color: "#f8fafc", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 9,
          paddingHorizontal: 14,
          borderRadius: 99,
          backgroundColor: "rgba(56, 189, 248, 0.25)",
          borderWidth: 1,
          borderColor: "rgba(56, 189, 248, 0.5)",
        })
        .onClick(() => {
          soundEngine.playUiTick()
          arScene.placeRoot()
        }),
      UIButton(UIText("Сменить тембр").style({ color: "#fde047", fontSize: 12, fontWeight: 700 }))
        .style({
          paddingVertical: 9,
          paddingHorizontal: 14,
          borderRadius: 99,
          backgroundColor: "rgba(250, 204, 21, 0.18)",
          borderWidth: 1,
          borderColor: "rgba(250, 204, 21, 0.45)",
        })
        .onClick(() => {
          soundEngine.playUiTick()
          const nextIdx = (MOOD_ORDER.indexOf(engine.mood) + 1) % MOOD_ORDER.length
          engine.setMood(MOOD_ORDER[nextIdx], false)
          toast(`Тембр: ${MOOD_THEMES[engine.mood].label}`)
        }),
      UIButton(UIText("← В 3D-студию").style({ color: "#090e1f", fontSize: 12, fontWeight: 800 }))
        .style({
          paddingVertical: 9,
          paddingHorizontal: 16,
          borderRadius: 99,
          backgroundColor: "#38bdf8",
        })
        .named("btn-exit-ar")
        .onClick(() => {
          soundEngine.playUiTick()
          onExitAR()
        }),
    ).style({
      gap: 8,
      justifyContent: "center",
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 99,
      backgroundColor: "rgba(9, 14, 31, 0.82)",
      backdropBlur: 20,
    }),
  ).style({
    bottom: 16,
    colorScheme: "dark",
  })

  arScene.widgets.append(arTop)
  arScene.widgets.append(arBottom)
}
