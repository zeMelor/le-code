import {
  composeSculpture,
  composeSculptureFromPhoto,
  likeCreation,
  listCreations,
  publishCreation,
  type CreationDto,
} from "../aether.server"
import type { AetherEngine, VictoryInfo } from "./engine"
import type { GeneratorDifficulty } from "./generator"
import { HARMONY_LEVELS, SANDBOX_PRESETS } from "./levels"
import { PERF } from "./perf"
import { soundEngine } from "./sound"
import {
  INSTRUMENT_LABELS,
  MOOD_THEMES,
  type EmitterSpec,
  type GameMode,
  type InstrumentId,
  type MoodId,
  type PieceKind,
  type PieceSpec,
  type PuzzleRule,
} from "./types"

// Minimalist Obsidian & Alabaster Design System (calm monochrome studio hardware, zero cheap mustard/neon)
const C_BG = PERF.opaqueHudBg ? "rgba(10, 12, 18, 0.93)" : "rgba(10, 12, 18, 0.8)"
const C_MODAL_BG = "rgba(12, 14, 21, 0.97)"
const C_SURFACE = "rgba(255, 255, 255, 0.06)"
const C_SURFACE_HI = "rgba(255, 255, 255, 0.13)"
const C_BORDER = "rgba(255, 255, 255, 0.09)"
const C_BORDER_HI = "rgba(255, 255, 255, 0.2)"
const C_INK = "#f4f5f7"
const C_MUTED = "#8b93a5"
const C_DARK = "#090b11"
const C_ACCENT = "#f4f5f7"
const C_ACCENT_SOFT = "rgba(255, 255, 255, 0.11)"
const C_ACCENT_BORDER = "rgba(255, 255, 255, 0.2)"
const C_SOLVED = "#38bdf8"

const HUD_BLUR = PERF.hudBlur
const HUD_BAR_BLUR = PERF.hudBarBlur
const HUD_MODAL_BLUR = PERF.hudModalBlur

const PIECE_LABELS: Record<PieceKind, string> = {
  prism: "Призма",
  bumper: "Батут",
  well: "Линза",
  splitter: "Сплит",
  ring: "Кольцо",
  wall: "Стена",
  portal: "Портал",
}

const RULE_SHORT: Record<PuzzleRule, string> = {
  flow: "Поток",
  oneshot: "1 выстр",
  keepalive: "Не урони",
  sequence: "1→2→3",
}

const RULE_TABS: Array<{ rule: PuzzleRule; label: string }> = [
  { rule: "oneshot", label: "1 выстр" },
  { rule: "keepalive", label: "Не урони" },
  { rule: "sequence", label: "Порядок" },
  { rule: "flow", label: "Поток" },
]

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
  showVictory(info: VictoryInfo): void
}

export function attachStudioUI(
  studioScene: Scene,
  engine: AetherEngine,
  onEnterAR: () => void,
): AetherUIHandle {
  // --- Top Row 1: Full-Width 3-Tab Mode Switcher (ИГРА | ГЕНЕРАТОР | СВОБОДА) — NEVER clips on Android! ---
  const modeHarmonyLabel = UIText("ИГРА").style({ color: C_DARK, fontSize: 11, fontWeight: 800, letterSpacing: 0.4 })
  const modeHarmonyBtn = UIButton(modeHarmonyLabel)
    .style({
      flex: 1,
      paddingVertical: 6,
      paddingHorizontal: 6,
      borderRadius: 8,
      backgroundColor: C_INK,
      justifyContent: "center",
      alignItems: "center",
      $pressed: { opacity: 0.8 },
    })
    .named("mode-harmony")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      engine.loadHarmonyLevel(engine.levelIndex)
    })

  const modeGenLabel = UIText("ГЕНЕРАТОР").style({ color: "#b6becf", fontSize: 11, fontWeight: 700, letterSpacing: 0.3 })
  const modeGenBtn = UIButton(modeGenLabel)
    .style({
      flex: 1,
      paddingVertical: 6,
      paddingHorizontal: 6,
      borderRadius: 8,
      backgroundColor: "transparent",
      justifyContent: "center",
      alignItems: "center",
      $pressed: { opacity: 0.8 },
    })
    .named("mode-generator")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.mode !== "generator") {
        engine.loadGeneratedPuzzle(engine.genRule, engine.genDifficulty, false)
      }
    })

  const modeSandboxLabel = UIText("СВОБОДА").style({ color: "#b6becf", fontSize: 11, fontWeight: 700, letterSpacing: 0.3 })
  const modeSandboxBtn = UIButton(modeSandboxLabel)
    .style({
      flex: 1,
      paddingVertical: 6,
      paddingHorizontal: 6,
      borderRadius: 8,
      backgroundColor: "transparent",
      justifyContent: "center",
      alignItems: "center",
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

  const makePlatformAction = (label: string, name: string, onTap: () => void) =>
    UIButton(UIText(label).style({ color: C_INK, fontSize: 10, fontWeight: 700 }))
      .style({
        flex: 1,
        paddingVertical: 5,
        paddingHorizontal: 4,
        borderRadius: 7,
        backgroundColor: C_SURFACE,
        borderWidth: 1,
        borderColor: C_BORDER,
        justifyContent: "center",
        alignItems: "center",
        $pressed: { opacity: 0.75 },
      })
      .named(name)
      .onClick(() => {
        soundEngine.playUiTick()
        onTap()
      })

  const aiBtn = makePlatformAction("AI", "btn-ai", () => aiModal.show())
  const arBtn = makePlatformAction("AR", "btn-ar", () => onEnterAR())
  const galleryBtn = makePlatformAction("Галерея", "btn-gallery", () => openGallery())

  let hudCollapsed = false
  let manualCollapseOverride = false

  const collapseHudBtn = UIButton(UIText("−").style({ color: C_MUTED, fontSize: 13, fontWeight: 800 }))
    .style({
      width: 28,
      height: 26,
      borderRadius: 8,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
      $pressed: { opacity: 0.7 },
    })
    .named("btn-hud-collapse")
    .onClick(() => {
      soundEngine.playUiTick()
      manualCollapseOverride = true
      hudCollapsed = true
      applyHudCollapse()
    })

  const expandPillLabel = UIText("Меню ›").style({ color: C_INK, fontSize: 11, fontWeight: 700 })
  const expandHudPill = UIButton(expandPillLabel)
    .style({
      display: "none",
      alignSelf: "flex-start",
      paddingVertical: 5,
      paddingHorizontal: 11,
      borderRadius: 9,
      backgroundColor: C_BG,
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
      $pressed: { opacity: 0.75 },
    })
    .named("btn-hud-expand")
    .onClick(() => {
      soundEngine.playUiTick()
      manualCollapseOverride = true
      hudCollapsed = false
      applyHudCollapse()
    })

  const topRowMain = UIRow(modeHarmonyBtn, modeGenBtn, modeSandboxBtn, collapseHudBtn).style({
    width: "100%",
    alignItems: "center",
    padding: 3,
    gap: 3,
    borderRadius: 11,
    backgroundColor: C_BG,
    backdropBlur: HUD_BAR_BLUR,
    borderWidth: 1,
    borderColor: C_BORDER,
  })

  // --- Top Row 2A: Campaign Bar (minimal single line + 2.5px 12-segment track) ---
  const levelTitleText = UIText("01/12 · Первая искра").style({
    color: C_INK,
    fontSize: 12,
    fontWeight: 700,
    textAlign: "center",
  })

  const ruleTagText = UIText("Поток").style({
    color: "#cbd5e1",
    fontSize: 10,
    fontWeight: 700,
  })
  const ruleTagBadge = UIRow(ruleTagText).style({
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: C_ACCENT_SOFT,
    borderWidth: 1,
    borderColor: C_BORDER,
  })

  const levelHintText = UIText("Сдвинь призму влево в контур").style({
    color: C_MUTED,
    fontSize: 10.5,
    fontWeight: 500,
    textAlign: "center",
  })

  const prevLvlBtn = UIButton(UIText("‹").style({ color: C_INK, fontSize: 16, fontWeight: 700 }))
    .style({
      width: 26,
      height: 26,
      borderRadius: 8,
      backgroundColor: C_SURFACE,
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

  const nextLvlBtn = UIButton(UIText("›").style({ color: C_INK, fontSize: 16, fontWeight: 700 }))
    .style({
      width: 26,
      height: 26,
      borderRadius: 8,
      backgroundColor: C_SURFACE,
      $pressed: { opacity: 0.7 },
    })
    .named("lvl-next")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.levelIndex < HARMONY_LEVELS.length - 1) {
        engine.loadHarmonyLevel(engine.levelIndex + 1)
      } else {
        engine.loadGeneratedPuzzle("oneshot", 2, true)
      }
    })

  const hintBtnLabel = UIText("?").style({ color: C_MUTED, fontSize: 11.5, fontWeight: 800 })
  const hintBtn = UIButton(hintBtnLabel)
    .style({
      width: 24,
      height: 24,
      borderRadius: 7,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
      $pressed: { opacity: 0.7 },
    })
    .named("btn-hint")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleHint()
    })

  const progressBars = HARMONY_LEVELS.map((_, i) =>
    UIRow().style({
      flex: 1,
      height: 2.5,
      borderRadius: 2,
      backgroundColor: i === 0 ? C_INK : "rgba(255, 255, 255, 0.12)",
    }),
  )
  const progressTrack = UIRow(...progressBars).style({
    width: "100%",
    gap: 3,
    paddingHorizontal: 2,
  })

  const harmonyBar = UIColumn(
    UIRow(
      prevLvlBtn,
      UIRow(levelTitleText, ruleTagBadge).style({
        flex: 1,
        justifyContent: "center",
        alignItems: "center",
        gap: 6,
      }),
      UIRow(hintBtn, nextLvlBtn).style({ gap: 4, alignItems: "center" }),
    ).style({ justifyContent: "space-between", alignItems: "center", width: "100%", gap: 4 }),
    levelHintText,
    progressTrack,
  ).style({
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 11,
    backgroundColor: C_BG,
    backdropBlur: HUD_BLUR,
    borderWidth: 1,
    borderColor: C_BORDER,
  })

  // --- Top Row 2B: Procedural Generator Bar ---
  const genRuleButtons: Array<{ rule: PuzzleRule; btn: ReturnType<typeof UIButton>; lbl: ReturnType<typeof UIText> }> = []
  for (const item of RULE_TABS) {
    const lbl = UIText(item.label).style({ color: C_MUTED, fontSize: 10, fontWeight: 700 })
    const btn = UIButton(lbl)
      .style({
        paddingVertical: 4,
        paddingHorizontal: 7,
        borderRadius: 7,
        backgroundColor: "transparent",
        $pressed: { opacity: 0.75 },
      })
      .named(`gen-rule-${item.rule}`)
      .onClick(() => {
        soundEngine.playUiTick()
        victoryModal.hide()
        engine.loadGeneratedPuzzle(item.rule, engine.genDifficulty, true)
      })
    genRuleButtons.push({ rule: item.rule, btn, lbl })
  }

  const diffLabels: Array<{ diff: GeneratorDifficulty; text: string }> = [
    { diff: 1, text: "I" },
    { diff: 2, text: "II" },
    { diff: 3, text: "III" },
  ]
  const genDiffButtons: Array<{ diff: GeneratorDifficulty; btn: ReturnType<typeof UIButton>; lbl: ReturnType<typeof UIText> }> = []
  for (const d of diffLabels) {
    const lbl = UIText(d.text).style({ color: C_MUTED, fontSize: 10, fontWeight: 800 })
    const btn = UIButton(lbl)
      .style({
        paddingVertical: 3,
        paddingHorizontal: 7,
        borderRadius: 6,
        backgroundColor: C_SURFACE,
        $pressed: { opacity: 0.75 },
      })
      .named(`gen-diff-${d.diff}`)
      .onClick(() => {
        soundEngine.playUiTick()
        victoryModal.hide()
        engine.loadGeneratedPuzzle(engine.genRule, d.diff, true)
      })
    genDiffButtons.push({ diff: d.diff, btn, lbl })
  }

  const genTitleText = UIText("Генератор").style({
    color: C_MUTED,
    fontSize: 10.5,
    fontWeight: 600,
    flex: 1,
  })

  const genHintBtnLabel = UIText("?").style({ color: C_MUTED, fontSize: 10.5, fontWeight: 800 })
  const genHintBtn = UIButton(genHintBtnLabel)
    .style({
      width: 24,
      height: 22,
      borderRadius: 6,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
      $pressed: { opacity: 0.75 },
    })
    .named("btn-gen-hint")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleHint()
    })

  const genNewBtn = UIButton(UIText("Новый").style({ color: C_DARK, fontSize: 10.5, fontWeight: 800 }))
    .style({
      paddingVertical: 4,
      paddingHorizontal: 10,
      borderRadius: 7,
      backgroundColor: C_ACCENT,
      $pressed: { opacity: 0.78 },
    })
    .named("btn-gen-new")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      engine.loadGeneratedPuzzle(engine.genRule, engine.genDifficulty, true)
    })

  const generatorBar = UIColumn(
    UIRow(...genRuleButtons.map((r) => r.btn)).style({
      gap: 3,
      justifyContent: "space-between",
      width: "100%",
    }),
    UIRow(
      UIRow(...genDiffButtons.map((d) => d.btn)).style({ gap: 3, alignItems: "center" }),
      genTitleText,
      genHintBtn,
      genNewBtn,
    ).style({ gap: 6, alignItems: "center", width: "100%" }),
  ).style({
    display: "none",
    gap: 5,
    paddingVertical: 5,
    paddingHorizontal: 7,
    borderRadius: 11,
    backgroundColor: C_BG,
    backdropBlur: HUD_BLUR,
    borderWidth: 1,
    borderColor: C_BORDER,
  })

  // --- Top Row 2C: Sandbox Preset Strip (strictly monochrome, clear active selection highlight!) ---
  const presetBtnItems: Array<{
    title: string
    btn: ReturnType<typeof UIButton>
    lbl: ReturnType<typeof UIText>
  }> = []

  const makePresetBtn = (idx: number, label: string) => {
    const lbl = UIText(label).style({ color: C_MUTED, fontSize: 9.5, fontWeight: 700 })
    const btn = UIButton(lbl)
      .style({
        flex: label.length >= 7 ? 1.35 : 1,
        paddingVertical: 5,
        paddingHorizontal: 2,
        borderRadius: 7,
        backgroundColor: "transparent",
        borderWidth: 1,
        borderColor: "transparent",
        justifyContent: "center",
        alignItems: "center",
        $pressed: { opacity: 0.75 },
      })
      .named(`preset-${idx}`)
      .onClick(() => {
        soundEngine.playUiTick()
        engine.loadPreset(idx)
      })
    presetBtnItems.push({ title: SANDBOX_PRESETS[idx]?.title ?? label, btn, lbl })
    return btn
  }

  const clearBtnLabel = UIText("Чисто").style({ color: C_MUTED, fontSize: 9.5, fontWeight: 600 })
  const clearBtn = UIButton(clearBtnLabel)
    .style({
      flex: 1,
      paddingVertical: 5,
      paddingHorizontal: 2,
      borderRadius: 7,
      backgroundColor: "transparent",
      borderWidth: 1,
      borderColor: "transparent",
      justifyContent: "center",
      alignItems: "center",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-clear")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.clearSandbox()
    })

  const sandboxBar = UIRow(
    makePresetBtn(0, "Орион"),
    makePresetBtn(1, "Кибер"),
    makePresetBtn(2, "Киото"),
    makePresetBtn(3, "Солярис"),
    makePresetBtn(4, "Петля"),
    clearBtn,
  ).style({
    display: "none",
    width: "100%",
    gap: 3,
    alignItems: "center",
    paddingVertical: 4,
    paddingHorizontal: 5,
    borderRadius: 11,
    backgroundColor: C_BG,
    backdropBlur: HUD_BLUR,
    borderWidth: 1,
    borderColor: C_BORDER,
  })

  const topHud = UIWidget(expandHudPill, topRowMain, harmonyBar, generatorBar, sandboxBar)
    .style({
      top: "safe-top",
      left: 8,
      right: 8,
      paddingTop: 5,
      gap: 5,
      colorScheme: "dark",
    })
    .named("hud-top")

  // --- Bottom Inspector Row (precision +-5 deg + +-15 deg rotation!) ---
  const selTitleText = UIText("Призма · -20°").style({
    color: C_INK,
    fontSize: 11,
    fontWeight: 700,
  })

  const makeRotBtn = (label: string, delta: number, name: string) =>
    UIButton(UIText(label).style({ color: C_INK, fontSize: 11, fontWeight: 700 }))
      .style({
        paddingVertical: 4,
        paddingHorizontal: 7,
        borderRadius: 7,
        backgroundColor: C_SURFACE_HI,
        $pressed: { opacity: 0.7 },
      })
      .named(name)
      .onClick(() => engine.rotateSelected(delta))

  const rotLeftBigBtn = makeRotBtn("−15°", -15, "rot-left")
  const rotLeftFineBtn = makeRotBtn("−5°", -5, "rot-left-fine")
  const rotRightFineBtn = makeRotBtn("+5°", 5, "rot-right-fine")
  const rotRightBigBtn = makeRotBtn("+15°", 15, "rot-right")

  const tuneBtn = UIButton(UIText("Тон").style({ color: C_MUTED, fontSize: 10.5, fontWeight: 700 }))
    .style({
      paddingVertical: 4,
      paddingHorizontal: 7,
      borderRadius: 7,
      backgroundColor: C_SURFACE,
      $pressed: { opacity: 0.7 },
    })
    .named("btn-tune")
    .onClick(() => engine.tuneSelectedNote())

  const deletePieceBtn = UIButton(UIText("×").style({ color: C_MUTED, fontSize: 14, fontWeight: 800 }))
    .style({
      paddingVertical: 2,
      paddingHorizontal: 8,
      borderRadius: 7,
      backgroundColor: C_SURFACE,
      $pressed: { opacity: 0.7 },
    })
    .named("btn-delete")
    .onClick(() => engine.deleteSelected())

  const inspectorRow = UIRow(
    selTitleText,
    rotLeftBigBtn,
    rotLeftFineBtn,
    rotRightFineBtn,
    rotRightBigBtn,
    tuneBtn,
    deletePieceBtn,
  )
    .style({
      display: "none",
      gap: 4,
      justifyContent: "center",
      alignItems: "center",
      flexWrap: "wrap",
      paddingVertical: 5,
      paddingHorizontal: 8,
      borderRadius: 10,
      backgroundColor: "rgba(255, 255, 255, 0.05)",
      borderWidth: 1,
      borderColor: C_ACCENT_BORDER,
    })
    .named("hud-inspector")

  // --- Bottom Puzzle Action Row (status telemetry + Reset + Hero Gold ПУСК / СТОП CTA) ---
  const statusTelemetryText = UIText("Поток 0/3").style({
    color: C_INK,
    fontSize: 11.5,
    fontWeight: 700,
    flex: 1,
  })

  const resetPuzzleBtn = UIButton(UIText("Сброс").style({ color: C_MUTED, fontSize: 10.5, fontWeight: 700 }))
    .style({
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
      $pressed: { opacity: 0.75 },
    })
    .named("btn-reset")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.resetCurrent()
    })

  const launchBtnLabel = UIText("ПУСК").style({
    color: C_DARK,
    fontSize: 11.5,
    fontWeight: 800,
    letterSpacing: 0.6,
  })
  const launchBtn = UIButton(launchBtnLabel)
    .style({
      paddingVertical: 6,
      paddingHorizontal: 18,
      borderRadius: 8,
      backgroundColor: C_ACCENT,
      $pressed: { opacity: 0.82 },
    })
    .named("btn-launch")
    .onClick(() => {
      engine.launchAttempt()
    })

  const puzzleActionRow = UIRow(statusTelemetryText, resetPuzzleBtn, launchBtn).style({
    width: "100%",
    gap: 6,
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  })

  // --- Bottom Sandbox Palette Row (strictly monochrome obsidian — zero rainbow!) ---
  const makeAddBtn = (kind: PieceKind, label: string) =>
    UIButton(UIText(`+${label}`).style({ color: C_INK, fontSize: 9, fontWeight: 700 }))
      .style({
        paddingVertical: 5,
        paddingHorizontal: 3.5,
        borderRadius: 7,
        backgroundColor: C_SURFACE,
        borderWidth: 1,
        borderColor: C_BORDER,
        $pressed: { opacity: 0.75 },
      })
      .named(`add-${kind}`)
      .onClick(() => engine.addPiece(kind))

  const conductorBtnText = UIText("Кисть").style({ color: C_INK, fontSize: 9, fontWeight: 700 })
  const conductorBtn = UIButton(conductorBtnText)
    .style({
      paddingVertical: 5,
      paddingHorizontal: 4.5,
      borderRadius: 7,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
      $pressed: { opacity: 0.75 },
    })
    .named("btn-conductor")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleConductor()
    })

  const paletteRow = UIRow(
    makeAddBtn("prism", "Призма"),
    makeAddBtn("bumper", "Батут"),
    makeAddBtn("well", "Линза"),
    makeAddBtn("splitter", "Сплит"),
    makeAddBtn("portal", "Портал"),
    makeAddBtn("ring", "Кольцо"),
    conductorBtn,
  ).style({
    display: "none",
    gap: 2.5,
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
  })

  // --- Bottom Utility Rows (2 balanced full-width rows — ZERO clipping/orphan-wrap on Android!) ---
  const makeUtilStyle = () => ({
    flex: 1,
    paddingVertical: 5,
    paddingHorizontal: 4,
    borderRadius: 7,
    backgroundColor: C_SURFACE,
    borderWidth: 1,
    borderColor: C_BORDER,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    $pressed: { opacity: 0.75 },
  })

  const moodBtnText = UIText("Эфир").style({ color: C_INK, fontSize: 10, fontWeight: 700 })
  const moodBtn = UIButton(moodBtnText)
    .style(makeUtilStyle())
    .named("btn-mood")
    .onClick(() => {
      soundEngine.playUiTick()
      const nextIdx = (MOOD_ORDER.indexOf(engine.mood) + 1) % MOOD_ORDER.length
      engine.setMood(MOOD_ORDER[nextIdx], true)
    })

  const instBtnText = UIText(INSTRUMENT_LABELS[soundEngine.instrument]).style({
    color: C_INK,
    fontSize: 10,
    fontWeight: 700,
  })
  const instBtn = UIButton(instBtnText)
    .style({
      flex: 1.2,
      paddingVertical: 5,
      paddingHorizontal: 5,
      borderRadius: 7,
      backgroundColor: C_SURFACE_HI,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
      justifyContent: "center",
      alignItems: "center",
      $pressed: { opacity: 0.75 },
    })
    .named("btn-instrument")
    .onClick(() => {
      soundEngine.playUiTick()
      const next = soundEngine.cycleInstrument()
      instBtnText.text = INSTRUMENT_LABELS[next]
      lastInstrument = next
      concertChordText.text = `Концерт · ${INSTRUMENT_LABELS[next]} · ${engine.emitter.bpm} BPM`
    })

  const zoomBtnText = UIText("Обзор").style({ color: C_INK, fontSize: 10, fontWeight: 700 })
  const zoomBtn = UIButton(zoomBtnText)
    .style({
      ...makeUtilStyle(),
      display: "none",
    })
    .named("btn-zoom")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleCameraZoom()
    })

  const hallBtnText = UIText("2×").style({ color: C_INK, fontSize: 10, fontWeight: 700 })
  const hallBtn = UIButton(hallBtnText)
    .style({
      ...makeUtilStyle(),
      flex: 0.7,
      display: "none",
    })
    .named("btn-hall-size")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.toggleSandboxHallSize()
    })

  const bpmText = UIText("88 BPM").style({ color: C_INK, fontSize: 10, fontWeight: 700 })
  const bpmBtn = UIButton(bpmText)
    .style(makeUtilStyle())
    .named("btn-bpm")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.cycleBpm()
    })

  const gyroText = UIText("Гиро").style({ color: C_MUTED, fontSize: 10, fontWeight: 600 })
  const gyroBtn = UIButton(gyroText)
    .style(makeUtilStyle())
    .named("btn-gyro")
    .onClick(() => {
      soundEngine.playUiTick()
      void engine.toggleGyro()
    })

  const concertBtn = UIButton(UIText("Концерт").style({ color: C_MUTED, fontSize: 10, fontWeight: 600 }))
    .style(makeUtilStyle())
    .named("btn-concert")
    .onClick(() => {
      soundEngine.playUiTick()
      engine.setConcertMode(true)
    })

  const captureBtn = UIButton(UIText("Фото").style({ color: C_MUTED, fontSize: 10, fontWeight: 600 }))
    .style(makeUtilStyle())
    .named("btn-capture")
    .onClick(() => {
      void engine.captureAndShare()
    })

  const muteLabel = UIText("Звук").style({ color: C_MUTED, fontSize: 10, fontWeight: 600 })
  const muteBtn = UIButton(muteLabel)
    .style(makeUtilStyle())
    .named("btn-mute")
    .onClick(() => {
      const muted = soundEngine.toggleMute()
      muteLabel.text = muted ? "Тихо" : "Звук"
      muteLabel.style({ color: muted ? C_INK : C_MUTED })
    })

  // Ultra-slim 2px resonance hairline (shown in Flow & Sandbox only)
  const resonanceFill = UIRow().style({
    width: "0%",
    height: 2,
    borderRadius: 2,
    backgroundColor: C_INK,
  })
  const resonanceTrack = UIRow(resonanceFill).style({
    width: "100%",
    height: 2,
    borderRadius: 2,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    overflow: "hidden",
  })

  // Row A: Sound & Camera controls (equal cells -> guaranteed 1 clean line!)
  const soundUtilRow = UIRow(instBtn, moodBtn, hallBtn, zoomBtn, bpmBtn, gyroBtn, muteBtn).style({
    width: "100%",
    gap: 3,
    alignItems: "center",
  })

  // Row B: Platform & Studio features (5 equal cells -> AI, AR, Галерея, Концерт, Фото ALWAYS visible!)
  const platformUtilRow = UIRow(aiBtn, arBtn, galleryBtn, concertBtn, captureBtn).style({
    width: "100%",
    gap: 4,
    alignItems: "center",
  })

  const bottomHud = UIWidget(
    resonanceTrack,
    inspectorRow,
    puzzleActionRow,
    paletteRow,
    soundUtilRow,
    platformUtilRow,
  )
    .style({
      bottom: "safe-bottom",
      left: 8,
      right: 8,
      paddingTop: 6,
      paddingBottom: 8,
      paddingHorizontal: 7,
      gap: 6,
      borderRadius: 14,
      backgroundColor: C_BG,
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER,
      colorScheme: "dark",
    })
    .named("hud-bottom")

  // --- Concert Mode Floating Controls ---
  const concertChordText = UIText("Концерт · Эфир · 88 BPM").style({
    color: C_MUTED,
    fontSize: 11,
    fontWeight: 600,
    textAlign: "center",
  })

  const concertHud = UIWidget(
    UIColumn(
      concertChordText,
      UIRow(
        UIButton(UIText("Волна").style({ color: C_DARK, fontSize: 11.5, fontWeight: 800 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 14,
            borderRadius: 9,
            backgroundColor: C_ACCENT,
          })
          .onClick(() => engine.triggerArpeggioBurst()),
        UIButton(UIText("Фото").style({ color: C_INK, fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 13,
            borderRadius: 9,
            backgroundColor: C_BG,
            backdropBlur: HUD_BLUR,
            borderWidth: 1,
            borderColor: C_BORDER_HI,
          })
          .onClick(() => {
            void engine.captureAndShare()
          }),
        UIButton(UIText("Назад").style({ color: C_INK, fontSize: 11.5, fontWeight: 700 }))
          .style({
            paddingVertical: 7,
            paddingHorizontal: 14,
            borderRadius: 9,
            backgroundColor: C_BG,
            backdropBlur: HUD_BLUR,
            borderWidth: 1,
            borderColor: C_BORDER_HI,
          })
          .named("btn-exit-concert")
          .onClick(() => {
            soundEngine.playUiTick()
            engine.setConcertMode(false)
          }),
      ).style({ gap: 6, justifyContent: "center", alignItems: "center" }),
    ).style({ gap: 6, alignItems: "center" }),
  ).style({
    display: "none",
    bottom: "safe-bottom",
    paddingBottom: 12,
    colorScheme: "dark",
  })

  // --- Minimal Victory Modal (crisp monochrome editorial card, zero cheap mustard) ---
  const victoryKicker = UIText("ЭТАП ЗАВЕРШЁН").style({
    color: C_MUTED,
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.6,
    textAlign: "center",
  })
  const victoryHeadline = UIText("ПРОЙДЕНО").style({
    color: C_INK,
    fontSize: 18,
    fontWeight: 800,
    letterSpacing: 0.6,
    textAlign: "center",
  })
  const victoryBody = UIText("").style({
    color: C_MUTED,
    fontSize: 12.5,
    fontWeight: 500,
    textAlign: "center",
  })
  const victoryNextLabel = UIText("Дальше →").style({
    color: C_DARK,
    fontSize: 12,
    fontWeight: 800,
  })
  const victoryNextBtn = UIButton(victoryNextLabel)
    .style({
      paddingVertical: 9,
      paddingHorizontal: 18,
      borderRadius: 10,
      backgroundColor: C_ACCENT,
      $pressed: { opacity: 0.85 },
    })
    .named("btn-next-level")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      if (engine.mode === "generator") {
        engine.loadGeneratedPuzzle(engine.genRule, engine.genDifficulty, true)
      } else if (engine.levelIndex < HARMONY_LEVELS.length - 1) {
        engine.loadHarmonyLevel(engine.levelIndex + 1)
      } else {
        engine.loadGeneratedPuzzle("oneshot", 3, true)
      }
    })

  const victoryStayBtn = UIButton(
    UIText("Ещё раз").style({ color: C_INK, fontSize: 12, fontWeight: 600 }),
  )
    .style({
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 10,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER,
    })
    .named("btn-stay")
    .onClick(() => {
      soundEngine.playUiTick()
      victoryModal.hide()
      engine.resetCurrent()
    })

  const victoryModal = UIWidget(
    UIColumn(
      victoryKicker,
      victoryHeadline,
      victoryBody,
      UIRow(victoryStayBtn, victoryNextBtn).style({ gap: 8, marginTop: 8, justifyContent: "center" }),
    ).style({
      width: 304,
      padding: 20,
      gap: 6,
      alignItems: "center",
      borderRadius: 18,
      backgroundColor: C_MODAL_BG,
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
      boxShadow: "0 18px 44px rgba(0,0,0,0.65)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 6, 12, 0.62)",
      colorScheme: "dark",
    })
    .named("modal-victory")
    .onOverlayTap(() => victoryModal.hide())
    .onBack(() => victoryModal.hide())

  // --- Multimodal LeCodes AI Composer Modal (Text + Vision Photo Synesthesia) ---
  const aiInput = UIInput({
    placeholder: "Образ: космос, дождь, закат...",
    placeholderColor: "#64748b",
    maxLength: 80,
    keyboardShrink: false,
  })
    .style({
      width: 296,
      paddingVertical: 9,
      paddingHorizontal: 11,
      borderRadius: 10,
      color: C_INK,
      fontSize: 13,
      backgroundColor: "rgba(255, 255, 255, 0.05)",
      borderWidth: 1,
      borderColor: C_BORDER_HI,
    })
    .named("input-ai-prompt")

  const aiStatusText = UIText("Текст или фото → 3D-скульптура").style({
    color: C_MUTED,
    fontSize: 11.5,
  })

  let aiBusy = false
  const runAiCompose = async (promptText: string) => {
    if (aiBusy) return
    const query = promptText.trim() || "Северное сияние"
    aiBusy = true
    aiStatusText.text = `Сборка «${query}»...`
    try {
      const res = await composeSculpture(query)
      aiModal.hide()
      engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
      toast(res.title)
      console.log(`AETHER:ai=${res.source}:${res.title}`)
    } catch {
      toast("Не удалось связаться с AI")
    } finally {
      aiBusy = false
      aiStatusText.text = "Текст или фото → 3D-скульптура"
    }
  }

  const runAiPhotoCompose = async () => {
    if (aiBusy) return
    try {
      const photo = await openFilePicker({ accept: "image/*" })
      if (!photo) return
      aiBusy = true
      aiStatusText.text = "Анализ фото..."
      const res = await composeSculptureFromPhoto(photo, aiInput.value)
      aiModal.hide()
      engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
      toast(`Фото → ${res.title}`)
      console.log(`AETHER:vision=${res.source}:${res.title}`)
    } catch {
      toast("Выбор фото доступен на устройстве")
    } finally {
      aiBusy = false
      aiStatusText.text = "Текст или фото → 3D-скульптура"
    }
  }

  const aiChipsRow = UIRow(
    ...AI_QUICK_PROMPTS.map((chip, idx) =>
      UIButton(UIText(chip).style({ color: C_INK, fontSize: 11, fontWeight: 600 }))
        .style({
          paddingVertical: 5,
          paddingHorizontal: 9,
          borderRadius: 8,
          backgroundColor: C_SURFACE,
          borderWidth: 1,
          borderColor: C_BORDER,
          $pressed: { opacity: 0.75 },
        })
        .named(`ai-chip-${idx}`)
        .onClick(() => {
          soundEngine.playUiTick()
          aiInput.value = chip
          void runAiCompose(chip)
        }),
    ),
  ).style({ gap: 5, flexWrap: "wrap", justifyContent: "center" })

  const aiSubmitBtn = UIButton(
    UIText("Создать →").style({ color: C_DARK, fontSize: 12, fontWeight: 800 }),
  )
    .style({
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 9,
      backgroundColor: C_ACCENT,
      $pressed: { opacity: 0.85 },
    })
    .named("btn-ai-go")
    .onClick(() => {
      soundEngine.playUiTick()
      void runAiCompose(aiInput.value)
    })

  const aiPhotoBtn = UIButton(
    UIText("Из фото").style({ color: C_INK, fontSize: 12, fontWeight: 700 }),
  )
    .style({
      paddingVertical: 9,
      paddingHorizontal: 13,
      borderRadius: 9,
      backgroundColor: C_SURFACE,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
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
        UIText("AI Композитор").style({ color: C_INK, fontSize: 15, fontWeight: 800 }),
        UIButton(UIText("×").style({ color: C_MUTED, fontSize: 16, fontWeight: 700 }))
          .style({
            width: 28,
            height: 28,
            borderRadius: 8,
            backgroundColor: C_SURFACE,
          })
          .named("btn-close-ai")
          .onClick(() => aiModal.hide()),
      ).style({ justifyContent: "space-between", alignItems: "center" }),
      aiStatusText,
      aiChipsRow,
      aiInput,
      UIRow(aiPhotoBtn, aiSubmitBtn).style({ gap: 8, justifyContent: "space-between", alignItems: "center" }),
    ).style({
      width: 332,
      padding: 16,
      gap: 10,
      borderRadius: 16,
      backgroundColor: C_MODAL_BG,
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
      boxShadow: "0 16px 40px rgba(0,0,0,0.65)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 6, 12, 0.65)",
      colorScheme: "dark",
    })
    .named("modal-ai")
    .onOverlayTap(() => aiModal.hide())
    .onBack(() => aiModal.hide())

  // --- Cloud Gallery Modal ---
  const titleInput = UIInput({
    placeholder: "Название скульптуры...",
    placeholderColor: "#64748b",
    maxLength: 36,
    keyboardShrink: false,
  })
    .style({
      width: 196,
      paddingVertical: 8,
      paddingHorizontal: 11,
      borderRadius: 9,
      color: C_INK,
      fontSize: 12.5,
      backgroundColor: "rgba(255, 255, 255, 0.05)",
      borderWidth: 1,
      borderColor: C_BORDER_HI,
    })
    .named("input-title")

  const galleryStatusText = UIText("Облако LeCodes").style({
    color: C_MUTED,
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
    galleryStatusText.text = "Загрузка..."
    try {
      const rows = await listCreations()
      const list = rows.length > 0 ? rows : fallbackGalleryRows()
      galleryItemsSignal.value = list.slice(0, 12)
      galleryStatusText.text = `Сохранено: ${list.length}`
    } catch {
      const local = fallbackGalleryRows()
      galleryItemsSignal.value = local
      galleryStatusText.text = "Локальная коллекция"
    }
  }

  const publishBtn = UIButton(
    UIText("Сохранить").style({ color: C_DARK, fontSize: 11.5, fontWeight: 800 }),
  )
    .style({
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 9,
      backgroundColor: C_ACCENT,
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
        toast("Опубликовано")
        await loadGalleryList()
      } catch {
        toast("Сохранено локально")
      }
    })

  const galleryListBox = UIScrollable(() =>
    galleryItemsSignal.value.map((item) => {
      const moodKey = (MOOD_ORDER.includes(item.mood as MoodId) ? item.mood : "aether") as MoodId
      const moodInfo = MOOD_THEMES[moodKey]
      return UIRow(
        UIColumn(
          UIText(item.title).style({ color: C_INK, fontSize: 12.5, fontWeight: 700 }),
          UIText(`${item.author} · ${moodInfo.label} · ${item.bpm} BPM`).style({
            color: C_MUTED,
            fontSize: 10.5,
          }),
        ).style({ gap: 2 }),
        UIRow(
          UIButton(UIText(`+ ${item.likes}`).style({ color: C_MUTED, fontSize: 10.5, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 8,
              borderRadius: 7,
              backgroundColor: C_SURFACE,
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
          UIButton(UIText("Открыть").style({ color: C_INK, fontSize: 11, fontWeight: 700 }))
            .style({
              paddingVertical: 5,
              paddingHorizontal: 10,
              borderRadius: 7,
              backgroundColor: C_SURFACE_HI,
            })
            .onClick(() => {
              try {
                const em = JSON.parse(item.emitterJson) as EmitterSpec
                const pcs = JSON.parse(item.piecesJson) as PieceSpec[]
                galleryModal.hide()
                engine.loadCustomPatch(moodKey, em, pcs, item.title)
                toast(item.title)
              } catch {
                toast("Ошибка чтения")
              }
            }),
        ).style({ gap: 5, alignItems: "center" }),
      ).style({
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 7,
        paddingHorizontal: 9,
        borderRadius: 10,
        backgroundColor: "rgba(255, 255, 255, 0.04)",
        borderWidth: 1,
        borderColor: C_BORDER,
      })
    }),
  ).style({
    maxHeight: 220,
    gap: 6,
  })

  const galleryModal = UIWidget(
    UIColumn(
      UIRow(
        UIText("Галерея Эфира").style({ color: C_INK, fontSize: 15, fontWeight: 800 }),
        UIButton(UIText("×").style({ color: C_MUTED, fontSize: 16, fontWeight: 700 }))
          .style({
            width: 28,
            height: 28,
            borderRadius: 8,
            backgroundColor: C_SURFACE,
          })
          .named("btn-close-gallery")
          .onClick(() => galleryModal.hide()),
      ).style({ justifyContent: "space-between", alignItems: "center" }),
      galleryStatusText,
      UIRow(titleInput, publishBtn).style({ gap: 6, alignItems: "center", justifyContent: "space-between" }),
      galleryListBox,
    ).style({
      width: 332,
      padding: 16,
      gap: 9,
      borderRadius: 16,
      backgroundColor: C_MODAL_BG,
      backdropBlur: HUD_MODAL_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER_HI,
      boxShadow: "0 16px 40px rgba(0,0,0,0.65)",
    }),
  )
    .style({
      display: "none",
      overlayColor: "rgba(4, 6, 12, 0.65)",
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

  // --- Dirty-checked UI Refresh State ---
  let lastConcertMode: boolean | null = null
  let lastMode: GameMode | null = null
  let lastMood: MoodId | null = null
  let lastInstrument: InstrumentId | null = null
  let lastBpm = -1
  let lastConductor: boolean | null = null
  let lastGyro: boolean | null = null
  let lastLevelKey = ""
  let lastGenKey = ""
  let lastSandboxPresetKey = ""
  let lastActionKey = ""
  let lastZoomKey = ""
  let lastHintState: boolean | null = null
  let lastSelKey = ""
  let lastResPct = -1
  let lastResColor = ""
  let lastRingText = ""

  const updateResonance = (pct: number, overdrive: boolean) => {
    const clamped = Math.max(0, Math.min(100, pct))
    const color = overdrive ? C_SOLVED : C_INK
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
    statusTelemetryText.text = text
  }

  const updateSelectedAngle = (kind: PieceKind, angle: number) => {
    const label = PIECE_LABELS[kind] ?? "Модуль"
    const key = `${kind}:${Math.round(angle)}`
    if (key === lastSelKey) return
    lastSelKey = key
    selTitleText.text = `${label} · ${Math.round(angle)}°`
  }

  const applyHudCollapse = () => {
    const mode = engine.mode
    const isHarmony = mode === "harmony"
    const isGen = mode === "generator"
    const isSandbox = mode === "sandbox"

    expandHudPill.style({ display: hudCollapsed ? "flex" : "none" })
    topRowMain.style({ display: hudCollapsed ? "none" : "flex" })
    harmonyBar.style({ display: !hudCollapsed && isHarmony ? "flex" : "none" })
    generatorBar.style({ display: !hudCollapsed && isGen ? "flex" : "none" })
    sandboxBar.style({ display: !hudCollapsed && isSandbox ? "flex" : "none" })
    soundUtilRow.style({ display: hudCollapsed ? "none" : "flex" })
    platformUtilRow.style({ display: hudCollapsed ? "none" : "flex" })

    if (hudCollapsed) {
      if (isHarmony) {
        const num = String(engine.levelIndex + 1).padStart(2, "0")
        expandPillLabel.text = `Меню › · ${num}/${HARMONY_LEVELS.length}`
      } else if (isGen) {
        expandPillLabel.text = "Меню › · Ген"
      } else {
        expandPillLabel.text = "Меню › · Свобода"
      }
    }
  }

  const syncViewportCollapse = () => {
    const w = device.width
    const h = device.height
    const isCompactLandscape = w > 0 && h > 0 && w > h && h < 540
    if (isCompactLandscape) {
      if (!manualCollapseOverride) {
        hudCollapsed = true
        applyHudCollapse()
      }
    } else {
      manualCollapseOverride = false
      if (hudCollapsed) {
        hudCollapsed = false
        applyHudCollapse()
      }
    }
  }
  device.addEventListener("resize", syncViewportCollapse)

  const refresh = () => {
    const theme = MOOD_THEMES[engine.mood]
    if (engine.mood !== lastMood || engine.emitter.bpm !== lastBpm) {
      concertChordText.text = `Концерт · ${theme.label} · ${engine.emitter.bpm} BPM`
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

    const mode = engine.mode
    const isHarmony = mode === "harmony"
    const isGen = mode === "generator"
    const isSandbox = mode === "sandbox"
    const isPuzzle = isHarmony || isGen
    const isPlanned = engine.isPlannedRule()

    if (mode !== lastMode) {
      lastMode = mode
      modeHarmonyBtn.style({ backgroundColor: isHarmony ? C_INK : "transparent" })
      modeHarmonyLabel.style({ color: isHarmony ? C_DARK : "#b6becf" })
      modeGenBtn.style({ backgroundColor: isGen ? C_INK : "transparent" })
      modeGenLabel.style({ color: isGen ? C_DARK : "#b6becf" })
      modeSandboxBtn.style({ backgroundColor: isSandbox ? C_INK : "transparent" })
      modeSandboxLabel.style({ color: isSandbox ? C_DARK : "#b6becf" })

      harmonyBar.style({ display: !hudCollapsed && isHarmony ? "flex" : "none" })
      generatorBar.style({ display: !hudCollapsed && isGen ? "flex" : "none" })
      sandboxBar.style({ display: !hudCollapsed && isSandbox ? "flex" : "none" })
      paletteRow.style({ display: isSandbox ? "flex" : "none" })
      puzzleActionRow.style({ display: isPuzzle ? "flex" : "none" })
      hallBtn.style({ display: isSandbox ? "flex" : "none" })
      if (hudCollapsed) applyHudCollapse()
    }

    // Campaign bar updates
    if (isHarmony) {
      const def = HARMONY_LEVELS[engine.levelIndex]
      const lvlKey = `${engine.levelIndex}:${engine.solvedLevels.size}:${def.rule}`
      if (lvlKey !== lastLevelKey) {
        lastLevelKey = lvlKey
        const num = String(engine.levelIndex + 1).padStart(2, "0")
        levelTitleText.text = `${num}/${HARMONY_LEVELS.length} · ${def.title}`
        const baseTag = def.rule === "keepalive" ? `${def.surviveSeconds ?? 8} с` : RULE_SHORT[def.rule]
        ruleTagText.text = engine.arenaScale >= 1.3 ? `${baseTag} · ${engine.arenaScale.toFixed(1)}×` : baseTag
        levelHintText.text =
          engine.arenaScale >= 1.3 ? `${def.hint} · свайп по фону листает зал` : def.hint
        if (hudCollapsed) applyHudCollapse()
        progressBars.forEach((bar, i) => {
          const solved = engine.solvedLevels.has(i)
          const current = i === engine.levelIndex
          bar.style({
            backgroundColor: solved ? C_SOLVED : current ? C_INK : "rgba(255, 255, 255, 0.12)",
          })
        })
      }
    }

    // Sandbox active preset highlight
    if (isSandbox) {
      const pKey = engine.activeTitle || ""
      if (pKey !== lastSandboxPresetKey) {
        lastSandboxPresetKey = pKey
        let anyMatched = false
        for (const item of presetBtnItems) {
          const on = item.title === pKey
          if (on) anyMatched = true
          item.btn.style({
            backgroundColor: on ? C_INK : "transparent",
            borderColor: on ? C_INK : "transparent",
          })
          item.lbl.style({ color: on ? C_DARK : C_MUTED })
        }
        const isClean = !anyMatched && (pKey === "Чистый лист" || engine.pieces.length === 0)
        clearBtn.style({
          backgroundColor: isClean ? C_SURFACE_HI : "transparent",
          borderColor: isClean ? C_BORDER_HI : "transparent",
        })
        clearBtnLabel.style({ color: isClean ? C_INK : C_MUTED })
      }
    }

    // Generator bar updates
    if (isGen) {
      const genKey = `${engine.genRule}:${engine.genDifficulty}:${engine.genSeed}`
      if (genKey !== lastGenKey) {
        lastGenKey = genKey
        genTitleText.text = engine.activeTitle
        for (const r of genRuleButtons) {
          const on = r.rule === engine.genRule
          r.btn.style({ backgroundColor: on ? C_INK : "transparent" })
          r.lbl.style({ color: on ? C_DARK : C_MUTED })
        }
        for (const d of genDiffButtons) {
          const on = d.diff === engine.genDifficulty
          d.btn.style({
            backgroundColor: on ? C_INK : C_SURFACE,
            borderWidth: 1,
            borderColor: on ? C_INK : "transparent",
          })
          d.lbl.style({ color: on ? C_DARK : C_MUTED })
        }
      }
    }

    // Hint button highlight
    if (isPuzzle && engine.hintVisible !== lastHintState) {
      lastHintState = engine.hintVisible
      const hBg = engine.hintVisible ? C_INK : C_SURFACE
      const hBorder = engine.hintVisible ? C_INK : C_BORDER
      const hCol = engine.hintVisible ? C_DARK : C_MUTED
      hintBtn.style({ backgroundColor: hBg, borderColor: hBorder })
      hintBtnLabel.style({ color: hCol })
      genHintBtn.style({ backgroundColor: hBg, borderColor: hBorder })
      genHintBtnLabel.style({ color: hCol })
    }

    // Puzzle action row (ПУСК / ПАУЗА + telemetry + visibility of BPM & Resonance line)
    if (isPuzzle) {
      updateRingProgress(engine.getRingProgressText())
    }
    const isBigHall = engine.arenaScale >= 1.3
    const actionKey = `${isPlanned ? 1 : 0}:${engine.relayRunning ? 1 : 0}:${engine.attemptPhase}:${isSandbox ? 1 : 0}:${isBigHall ? 1 : 0}`
    if (actionKey !== lastActionKey) {
      lastActionKey = actionKey
      launchBtn.style({ display: isPlanned ? "flex" : "none" })
      bpmBtn.style({ display: isPlanned || (isSandbox && isBigHall) ? "none" : "flex" })
      gyroBtn.style({ display: isSandbox && !isBigHall ? "flex" : "none" })
      resonanceTrack.style({ display: isPlanned ? "none" : "flex" })
      if (isPlanned) {
        const running = engine.relayRunning
        launchBtnLabel.text = running ? "ПАУЗА" : "ПУСК"
        launchBtnLabel.style({ color: running ? C_INK : C_DARK })
        launchBtn.style({
          backgroundColor: running ? C_SURFACE_HI : C_ACCENT,
          borderWidth: running ? 1 : 0,
          borderColor: running ? C_BORDER_HI : "transparent",
        })
        statusTelemetryText.style({ color: running ? C_SOLVED : C_INK })
      } else {
        statusTelemetryText.style({ color: C_INK })
      }
    }

    // Camera zoom & Sandbox hall size toggles (shown on large scrollable halls >= 1.3x)
    const canZoom = engine.arenaScale >= 1.3
    const zoomKey = `${canZoom ? 1 : 0}:${engine.cameraZoomed ? 1 : 0}:${isSandbox ? 1 : 0}`
    if (zoomKey !== lastZoomKey) {
      lastZoomKey = zoomKey
      zoomBtn.style({
        display: canZoom ? "flex" : "none",
        backgroundColor: !engine.cameraZoomed ? C_INK : C_SURFACE_HI,
        borderColor: !engine.cameraZoomed ? C_INK : C_BORDER_HI,
      })
      zoomBtnText.text = engine.cameraZoomed ? "Обзор" : "Ближе"
      zoomBtnText.style({ color: !engine.cameraZoomed ? C_DARK : C_INK })
      hallBtnText.text = canZoom ? "1×" : "2×"
      hallBtn.style({
        backgroundColor: canZoom ? C_INK : C_SURFACE,
        borderColor: canZoom ? C_INK : C_BORDER,
      })
      hallBtnText.style({ color: canZoom ? C_DARK : C_INK })
    }

    if (engine.conductorMode !== lastConductor) {
      lastConductor = engine.conductorMode
      conductorBtnText.text = engine.conductorMode ? "Кисть*" : "Кисть"
      conductorBtnText.style({ color: engine.conductorMode ? C_DARK : C_INK })
      conductorBtn.style({
        backgroundColor: engine.conductorMode ? C_ACCENT : C_SURFACE,
        borderColor: engine.conductorMode ? C_ACCENT : C_BORDER,
      })
    }

    if (engine.mood !== lastMood) {
      lastMood = engine.mood
      moodBtnText.text = theme.label
    }
    if (soundEngine.instrument !== lastInstrument) {
      lastInstrument = soundEngine.instrument
      instBtnText.text = INSTRUMENT_LABELS[soundEngine.instrument]
    }
    if (engine.emitter.bpm !== lastBpm) {
      lastBpm = engine.emitter.bpm
      bpmText.text = `${engine.emitter.bpm} BPM`
    }
    if (engine.gyroEnabled !== lastGyro) {
      lastGyro = engine.gyroEnabled
      gyroText.text = engine.gyroEnabled ? "Гиро*" : "Гиро"
      gyroText.style({ color: engine.gyroEnabled ? C_INK : C_MUTED })
    }

    if (!isPlanned) {
      updateResonance(Math.round(engine.getSupernovaProgress() * 100), engine.overdriveTimer > 0)
    }

    const sel = engine.getSelectedPiece()
    if (sel && !sel.locked) {
      const selKey = `${sel.id}:${Math.round(sel.angle)}:${isSandbox ? 1 : 0}`
      if (selKey !== lastSelKey) {
        lastSelKey = selKey
        const label = PIECE_LABELS[sel.kind] ?? "Модуль"
        selTitleText.text = `${label} · ${Math.round(sel.angle)}°`
        const canRotate = sel.kind === "prism" || sel.kind === "splitter" || sel.kind === "portal"
        rotLeftBigBtn.style({ display: canRotate ? "flex" : "none" })
        rotLeftFineBtn.style({ display: canRotate ? "flex" : "none" })
        rotRightFineBtn.style({ display: canRotate ? "flex" : "none" })
        rotRightBigBtn.style({ display: canRotate ? "flex" : "none" })
        tuneBtn.style({ display: isSandbox ? "flex" : "none" })
        deletePieceBtn.style({ display: isSandbox ? "flex" : "none" })
        inspectorRow.style({ display: "flex" })
      }
    } else if (lastSelKey !== "none") {
      lastSelKey = "none"
      inspectorRow.style({ display: "none" })
    }
  }

  const showVictory = (info: VictoryInfo) => {
    if (info.mode === "generator") {
      victoryHeadline.text = "РЕШЕНО"
      victoryBody.text = `${info.title} · попыток: ${info.attempts}`
      victoryNextLabel.text = "Новый →"
    } else if (info.isFinal) {
      victoryHeadline.text = "КАМПАНИЯ ЗАВЕРШЕНА"
      victoryBody.text = `Все ${HARMONY_LEVELS.length} залов пройдены`
      victoryNextLabel.text = "В Генератор →"
    } else {
      victoryHeadline.text = "ПРОЙДЕНО"
      const num = String(info.levelIndex + 1).padStart(2, "0")
      const attemptPart = info.rule === "flow" ? "" : ` · попыток: ${info.attempts}`
      victoryBody.text = `${num} · ${info.title}${attemptPart}`
      victoryNextLabel.text = "Дальше →"
    }
    victoryModal.show()
  }

  syncViewportCollapse()
  refresh()
  return { refresh, updateResonance, updateRingProgress, updateSelectedAngle, showVictory }
}

export function attachArUI(
  arScene: ARScene,
  engine: AetherEngine,
  onExitAR: () => void,
): void {
  const arSubtitle = UIText("Перемещение 1 пальцем · Масштаб 2 пальцами").style({
    color: C_MUTED,
    fontSize: 10.5,
    textAlign: "center",
  })

  const arTop = UIWidget(
    UIColumn(
      UIText("AETHER AR").style({
        color: C_INK,
        fontSize: 12,
        fontWeight: 800,
        letterSpacing: 1.4,
        textAlign: "center",
      }),
      arSubtitle,
    ).style({
      paddingVertical: 7,
      paddingHorizontal: 14,
      gap: 2,
      borderRadius: 12,
      backgroundColor: C_BG,
      backdropBlur: HUD_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER,
    }),
  ).style({
    top: "safe-top",
    left: 14,
    right: 14,
    paddingTop: 8,
    colorScheme: "dark",
  })

  let arVisionBusy = false

  const makeArBtn = (label: string, name: string, primary: boolean, onTap: () => void) =>
    UIButton(UIText(label).style({ color: primary ? C_DARK : C_INK, fontSize: 11, fontWeight: primary ? 800 : 700 }))
      .style({
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: 9,
        backgroundColor: primary ? C_ACCENT : C_SURFACE_HI,
        borderWidth: primary ? 0 : 1,
        borderColor: C_BORDER_HI,
      })
      .named(name)
      .onClick(onTap)

  const arBottom = UIWidget(
    UIColumn(
      UIRow(
        makeArBtn("Волна", "btn-ar-burst", true, () => engine.triggerArpeggioBurst()),
        makeArBtn("AI комнаты", "btn-ar-vision", false, async () => {
          if (arVisionBusy) return
          arVisionBusy = true
          soundEngine.playUiTick()
          arSubtitle.text = "AI Vision анализирует комнату..."
          try {
            const frame = await arScene.captureFrame()
            const res = await composeSculptureFromPhoto(frame, "Моя комната в AR")
            engine.loadCustomPatch(res.mood, res.emitter, res.pieces, res.title)
            arSubtitle.text = res.title
            toast(`Комната → ${res.title}`)
          } catch {
            arSubtitle.text = "Перемещение 1 пальцем · Масштаб 2 пальцами"
            toast("Не удалось считать кадр AR")
          } finally {
            arVisionBusy = false
          }
        }),
        makeArBtn("Фото", "btn-ar-capture", false, () => {
          void engine.captureAndShare()
        }),
      ).style({ gap: 6, justifyContent: "center" }),
      UIRow(
        makeArBtn("На стол", "btn-ar-place", false, () => {
          soundEngine.playUiTick()
          arScene.placeRoot()
        }),
        makeArBtn(INSTRUMENT_LABELS[soundEngine.instrument], "btn-ar-inst", false, () => {
          soundEngine.playUiTick()
          const next = soundEngine.cycleInstrument()
          toast(INSTRUMENT_LABELS[next])
        }),
        makeArBtn("← В 3D", "btn-exit-ar", false, () => {
          soundEngine.playUiTick()
          onExitAR()
        }),
      ).style({ gap: 6, justifyContent: "center" }),
    ).style({
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 10,
      borderRadius: 14,
      backgroundColor: C_BG,
      backdropBlur: HUD_BAR_BLUR,
      borderWidth: 1,
      borderColor: C_BORDER,
    }),
  ).style({
    bottom: "safe-bottom",
    paddingBottom: 10,
    colorScheme: "dark",
  })

  arScene.widgets.append(arTop)
  arScene.widgets.append(arBottom)
}
