// LeCodes Zero-Ops Backend: Cloud Gallery + Multimodal AI Vision/Text Composer (`ai.send<T>`)
// Note: Creation model schema is strictly locked to remain 100% compatible with LeCodes production DB.
const Creation = model({
  title: t.string(),
  author: t.string(),
  mood: t.string(),
  bpm: t.int(),
  emitterJson: t.string(),
  piecesJson: t.string(),
  likes: t.int().default(0),
  createdAt: t.date().default("now").index(),
})

const SEED_SCULPTURES = [
  {
    title: "Северная Арфа",
    author: "calmgnom",
    mood: "aether",
    bpm: 104,
    likes: 18,
    emitterJson: JSON.stringify({ x: 0, y: 3.75, angle: -90, speed: 3.2, bpm: 104 }),
    piecesJson: JSON.stringify([
      { id: "s1", kind: "splitter", x: 0, y: 2.35, angle: 0, size: 1.0 },
      { id: "p1", kind: "prism", x: -2.1, y: 0.35, angle: -34, size: 1.15 },
      { id: "p2", kind: "prism", x: 2.1, y: 0.35, angle: 34, size: 1.15 },
      { id: "g1", kind: "well", x: 0, y: -0.5, angle: 0, size: 1.0 },
      { id: "b1", kind: "bumper", x: 0, y: -2.55, angle: 0, size: 1.1 },
      { id: "r1", kind: "ring", x: -1.2, y: -1.4, angle: 0, size: 1.0 },
      { id: "r2", kind: "ring", x: 1.2, y: -1.4, angle: 0, size: 1.0 },
    ]),
  },
  {
    title: "Дождливый Токио",
    author: "Neon Pulse",
    mood: "neon",
    bpm: 128,
    likes: 14,
    emitterJson: JSON.stringify({ x: -1.85, y: 3.7, angle: -86, speed: 3.5, bpm: 128 }),
    piecesJson: JSON.stringify([
      { id: "p1", kind: "prism", x: -1.55, y: 1.55, angle: -30, size: 1.15 },
      { id: "s1", kind: "splitter", x: 0.1, y: 1.55, angle: 0, size: 1.0 },
      { id: "p2", kind: "prism", x: 2.05, y: -0.25, angle: 34, size: 1.15 },
      { id: "b1", kind: "bumper", x: -0.75, y: -2.05, angle: 0, size: 1.05 },
      { id: "b2", kind: "bumper", x: 0.85, y: -2.05, angle: 0, size: 1.05 },
      { id: "r1", kind: "ring", x: 0, y: -0.55, angle: 0, size: 1.0 },
    ]),
  },
  {
    title: "Рассвет Соляриса",
    author: "calmgnom",
    mood: "solar",
    bpm: 96,
    likes: 13,
    emitterJson: JSON.stringify({ x: 0, y: 3.75, angle: -90, speed: 3.1, bpm: 96 }),
    piecesJson: JSON.stringify([
      { id: "s1", kind: "splitter", x: 0, y: 2.25, angle: 0, size: 1.0 },
      { id: "p1", kind: "prism", x: -2.05, y: 0.45, angle: -35, size: 1.15 },
      { id: "p2", kind: "prism", x: 2.05, y: 0.45, angle: 35, size: 1.15 },
      { id: "r1", kind: "ring", x: 0, y: -0.35, angle: 0, size: 1.0 },
      { id: "b1", kind: "bumper", x: -0.95, y: -2.3, angle: 0, size: 1.0 },
      { id: "b2", kind: "bumper", x: 0.95, y: -2.3, angle: 0, size: 1.0 },
    ]),
  },
  {
    title: "Сад Хрустальной Росы",
    author: "Zen Flow",
    mood: "zen",
    bpm: 84,
    likes: 11,
    emitterJson: JSON.stringify({ x: 0, y: 3.75, angle: -90, speed: 3.0, bpm: 84 }),
    piecesJson: JSON.stringify([
      { id: "g1", kind: "well", x: -0.65, y: 1.65, angle: 0, size: 1.0 },
      { id: "g2", kind: "well", x: 0.75, y: -0.35, angle: 0, size: 1.0 },
      { id: "p1", kind: "prism", x: 1.75, y: 0.95, angle: 34, size: 1.15 },
      { id: "p2", kind: "prism", x: -1.75, y: -1.35, angle: -32, size: 1.15 },
      { id: "b1", kind: "bumper", x: 0, y: -2.65, angle: 0, size: 1.05 },
      { id: "r1", kind: "ring", x: 0, y: 0.45, angle: 0, size: 1.0 },
    ]),
  },
  {
    title: "Квантовая Петля",
    author: "calmgnom",
    mood: "aether",
    bpm: 88,
    likes: 16,
    emitterJson: JSON.stringify({ x: -2.0, y: 3.65, angle: -90, speed: 3.1, bpm: 88 }),
    piecesJson: JSON.stringify([
      { id: "pr1", kind: "prism", x: -1.85, y: 1.05, angle: -28, size: 1.15 },
      { id: "rg1", kind: "ring", x: 0.25, y: 1.95, angle: 0, size: 1.0 },
      { id: "pr2", kind: "prism", x: 1.85, y: -0.35, angle: 32, size: 1.15 },
      { id: "ptA", kind: "portal", x: -1.4, y: -2.4, angle: 0, size: 1.0, pairId: "ptB", portalRole: "in" },
      { id: "ptB", kind: "portal", x: -1.35, y: 2.85, angle: -110, size: 1.0, pairId: "ptA", portalRole: "out" },
      { id: "bm1", kind: "bumper", x: 1.65, y: -2.55, angle: 0, size: 1.0 },
    ]),
  },
]

const db = defineDb({ Creation }).seed(async (seedDb) => {
  for (const item of SEED_SCULPTURES) {
    await seedDb.creation.insert(item)
  }
})

export type ValidMood = "aether" | "neon" | "zen" | "solar"

export interface CreationDto {
  id: number
  title: string
  author: string
  mood: string
  bpm: number
  emitterJson: string
  piecesJson: string
  likes: number
  createdAt: number
}

export interface ComposedPieceDto {
  id: string
  kind: "prism" | "bumper" | "well" | "splitter" | "ring" | "portal"
  x: number
  y: number
  angle: number
  size: number
  pairId?: string
  portalRole?: "in" | "out"
}

export interface ComposedSculptureDto {
  title: string
  poeticNote: string
  mood: ValidMood
  bpm: number
  emitter: { x: number; y: number; angle: number; speed: number; bpm: number }
  pieces: ComposedPieceDto[]
  source: "ai" | "vision" | "procedural"
}

export async function listCreations(): Promise<CreationDto[]> {
  const rows = await db.creation.select({
    $order: [{ likes: "desc" }, { createdAt: "desc" }],
    $limit: 20,
  })
  return rows as CreationDto[]
}

export async function publishCreation(input: {
  title: string
  author: string
  mood: string
  bpm: number
  emitterJson: string
  piecesJson: string
}): Promise<CreationDto> {
  const cleanTitle = (input.title || "Безымянное созвездие").trim().slice(0, 40)
  const cleanAuthor = (input.author || "Путник Эфира").trim().slice(0, 28)
  const created = await db.creation.insert(
    {
      title: cleanTitle,
      author: cleanAuthor,
      mood: input.mood || "aether",
      bpm: Math.max(60, Math.min(180, Math.round(input.bpm || 100))),
      emitterJson: input.emitterJson,
      piecesJson: input.piecesJson,
      likes: 1,
    },
    { select: {} },
  )
  return created as CreationDto
}

export async function likeCreation(id: number): Promise<{ ok: boolean; likes?: number }> {
  const row = await db.creation.select({ $where: { id } }).first()
  if (!row) return { ok: false }
  await db.creation.update(id, { likes: { $increment: 1 } })
  return { ok: true, likes: (row.likes ?? 0) + 1 }
}

function clampNum(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return (lo + hi) * 0.5
  return Math.max(lo, Math.min(hi, v))
}

function hashPrompt(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function proceduralSculpture(prompt: string): ComposedSculptureDto {
  const clean = prompt.trim() || "Созвездие Эфира"
  const lower = clean.toLowerCase()
  const h = hashPrompt(lower)

  let mood: ValidMood = "aether"
  if (/неон|кибер|ток|ноч|син|рейв|cyber|neon|tokyo|synth/.test(lower)) mood = "neon"
  else if (/дзен|лес|сад|бамбук|дожд|спок|калимб|zen|rain|forest|kyoto|calm/.test(lower)) mood = "zen"
  else if (/солн|закат|рассвет|золот|огон|тепл|янтар|solar|sun|gold|warm|sunset/.test(lower)) mood = "solar"

  const bpm =
    mood === "neon"
      ? 124 + (h % 20)
      : mood === "zen"
        ? 80 + (h % 16)
        : mood === "solar"
          ? 92 + (h % 18)
          : 96 + (h % 20)
  const wantsPortal = /портал|вечн|цикл|петл|время|червоточ|квант|бесконеч|portal|loop|infinity|quantum/.test(lower)
  const variant = wantsPortal ? 3 : h % 4
  const title = clean.slice(0, 28)

  if (variant === 3) {
    return {
      title,
      poeticNote: "Замкнутый квантовый цикл: сфера бесконечно телепортируется сквозь порталы A → B",
      mood,
      bpm,
      emitter: { x: -2.0, y: 3.65, angle: -90, speed: 3.1, bpm },
      pieces: [
        { id: "ai1", kind: "prism", x: -1.85, y: 1.05, angle: -28, size: 1.15 },
        { id: "ai2", kind: "ring", x: 0.25, y: 1.95, angle: 0, size: 1.0 },
        { id: "ai3", kind: "prism", x: 1.85, y: -0.35, angle: 32, size: 1.15 },
        { id: "ai4", kind: "portal", x: -1.4, y: -2.4, angle: 0, size: 1.0, pairId: "ai5", portalRole: "in" },
        { id: "ai5", kind: "portal", x: -1.35, y: 2.85, angle: -110, size: 1.0, pairId: "ai4", portalRole: "out" },
        { id: "ai6", kind: "bumper", x: 1.65, y: -2.55, angle: 0, size: 1.0 },
      ],
      source: "procedural",
    }
  }

  if (variant === 0) {
    return {
      title,
      poeticNote: "Симметричный каскад с квантовым сплиттером и гравитационным сердцем",
      mood,
      bpm,
      emitter: { x: 0, y: 3.75, angle: -90, speed: 3.2, bpm },
      pieces: [
        { id: "ai1", kind: "splitter", x: 0, y: 2.35, angle: 0, size: 1.0 },
        { id: "ai2", kind: "prism", x: -2.1, y: 0.4, angle: -34, size: 1.15 },
        { id: "ai3", kind: "prism", x: 2.1, y: 0.4, angle: 34, size: 1.15 },
        { id: "ai4", kind: "well", x: 0, y: -0.45, angle: 0, size: 1.0 },
        { id: "ai5", kind: "bumper", x: -0.95, y: -2.35, angle: 0, size: 1.0 },
        { id: "ai6", kind: "bumper", x: 0.95, y: -2.35, angle: 0, size: 1.0 },
        { id: "ai7", kind: "ring", x: 0, y: -1.45, angle: 0, size: 1.0 },
      ],
      source: "procedural",
    }
  }
  if (variant === 1) {
    return {
      title,
      poeticNote: "Диагональное арпеджио с вихревой линзой и отскоками к зениту",
      mood,
      bpm,
      emitter: { x: -1.75, y: 3.65, angle: -86, speed: 3.3, bpm },
      pieces: [
        { id: "ai1", kind: "prism", x: -1.55, y: 1.45, angle: -36, size: 1.15 },
        { id: "ai2", kind: "ring", x: 0.55, y: 1.55, angle: 0, size: 1.0 },
        { id: "ai3", kind: "splitter", x: 1.45, y: 0.75, angle: -10, size: 1.0 },
        { id: "ai4", kind: "well", x: -0.15, y: -0.65, angle: 0, size: 1.0 },
        { id: "ai5", kind: "bumper", x: -1.55, y: -2.15, angle: 0, size: 1.05 },
        { id: "ai6", kind: "bumper", x: 1.35, y: -2.2, angle: 0, size: 1.05 },
      ],
      source: "procedural",
    }
  }
  return {
    title,
    poeticNote: "Двойная гравитационная орбита с перекрёстным эхом призм",
    mood,
    bpm,
    emitter: { x: 0, y: 3.75, angle: -90, speed: 3.1, bpm },
    pieces: [
      { id: "ai1", kind: "well", x: -1.1, y: 1.75, angle: 0, size: 1.0 },
      { id: "ai2", kind: "well", x: 1.1, y: -0.25, angle: 0, size: 1.0 },
      { id: "ai3", kind: "prism", x: 1.85, y: 0.9, angle: 34, size: 1.15 },
      { id: "ai4", kind: "prism", x: -1.85, y: -1.05, angle: -32, size: 1.15 },
      { id: "ai5", kind: "bumper", x: 0, y: -2.55, angle: 0, size: 1.05 },
      { id: "ai6", kind: "ring", x: 0, y: 0.5, angle: 0, size: 1.0 },
    ],
    source: "procedural",
  }
}

interface AiGeneratedSculpture {
  title: string
  poeticNote: string
  mood: "aether" | "neon" | "zen" | "solar"
  bpm: number
  emitterX: number
  emitterAngle: number
  pieces: Array<{
    kind: "prism" | "bumper" | "well" | "splitter" | "ring" | "portal"
    x: number
    y: number
    angle: number
  }>
}

const AI_COMPOSER_SYSTEM = [
  "Ты композитор и архитектор 3D кинетических музыкальных скульптур AETHER.",
  "Сферы вылетают сверху из источника (emitterX в [-2.0..2.0], y=3.7, emitterAngle в [-102..-78], где -90 строго вниз, скорость 3.2, гравитация -5.6).",
  "Поле игры: x от -2.4 до 2.4, y от -2.7 до 2.4.",
  "Модули: splitter (раздваивает поток влево/вправо, ставь прямо под источником на y=2.25), prism (хрустальная призма: слева x<0 ставь angle=-34..-38 чтобы отбивать к центру вправо; справа x>0 ставь angle=+34..+38 чтобы отбивать к центру влево), well (гравитационная астролябия), bumper (импульсный батут внизу y=-2.4..-1.8), ring (золотое кольцо гармонии), portal (парные квантовые порталы — всегда ровно 2 штуки: первый внизу как вход, второй наверху с angle=-110..-70 как выход).",
  "Собери 6–7 модулей так, чтобы поток сфер ГАРАНТИРОВАННО попадал в первый модуль под источником (x рядом с emitterX) и запускал богатую непрерывную цепную реакцию отскоков и мелодий.",
  "Лады mood: aether (космос/синий/стекло), neon (киберпанк/ночь/фиолетовый/розовый), zen (природа/лес/дождь/зелёный/спокойствие), solar (закат/золото/тёплый свет/лампа/арфа).",
  "title (до 24 символов) и poeticNote (1 короткая законченная фраза до 56 символов) пиши поэтично по-русски.",
].join(" ")

function trimClean(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= maxLen) return clean
  const cut = clean.slice(0, maxLen)
  const sp = cut.lastIndexOf(" ")
  return (sp > maxLen * 0.55 ? cut.slice(0, sp) : cut).replace(/[,:;—\-]+$/, "")
}

function sanitizeAiReply(
  d: AiGeneratedSculpture,
  fallbackTitle: string,
  source: "ai" | "vision",
): ComposedSculptureDto {
  const mood: ValidMood =
    d.mood === "neon" || d.mood === "zen" || d.mood === "solar" ? d.mood : "aether"
  const bpm = Math.round(clampNum(d.bpm, 76, 152))
  const emitterX = clampNum(d.emitterX, -2.0, 2.0)
  const emitterAngle = clampNum(d.emitterAngle, -102, -78)
  const allowedKinds = new Set(["prism", "bumper", "well", "splitter", "ring", "portal"])

  const rawPieces: ComposedPieceDto[] = (Array.isArray(d.pieces) ? d.pieces : [])
    .filter((p) => p && allowedKinds.has(p.kind))
    .slice(0, 8)
    .map((p, idx) => {
      const px = Number(clampNum(p.x, -2.35, 2.35).toFixed(2))
      const py = Number(clampNum(p.y, -2.75, 2.85).toFixed(2))
      let ang = p.kind === "portal"
        ? Math.round(clampNum(p.angle, -180, 180))
        : Math.round(clampNum(p.angle, -55, 55))
      // Gently ensure outer prisms bounce spheres inward toward the musical stage
      if (p.kind === "prism" && px < -1.1 && ang > 0) ang = -ang
      if (p.kind === "prism" && px > 1.1 && ang < 0) ang = -ang
      return {
        id: `ai${idx + 1}`,
        kind: p.kind,
        x: px,
        y: py,
        angle: ang,
        size: p.kind === "prism" ? 1.15 : 1.0,
      }
    })

  // Ensure quantum portals are always linked in valid pairs (drop any stray unpaired portal)
  const portals = rawPieces.filter((p) => p.kind === "portal")
  for (let i = 0; i + 1 < portals.length; i += 2) {
    portals[i].pairId = portals[i + 1].id
    portals[i].portalRole = "in"
    portals[i + 1].pairId = portals[i].id
    portals[i + 1].portalRole = "out"
  }
  const strayPortalId = portals.length % 2 === 1 ? portals[portals.length - 1].id : null
  const pieces = strayPortalId ? rawPieces.filter((p) => p.id !== strayPortalId) : rawPieces

  if (pieces.length < 3) {
    return proceduralSculpture(fallbackTitle)
  }

  const hasCatcher = pieces.some(
    (p) => Math.abs(p.x - emitterX) < 0.85 && p.y > 0.2 && p.y < 2.9,
  )
  if (!hasCatcher) {
    pieces.unshift({
      id: "ai0",
      kind: "splitter",
      x: Number(emitterX.toFixed(2)),
      y: 2.25,
      angle: 0,
      size: 1.0,
    })
  }

  return {
    title: trimClean(d.title || fallbackTitle, 30),
    poeticNote: trimClean(d.poeticNote || "Сгенерировано AI-композитором LeCodes", 86),
    mood,
    bpm,
    emitter: {
      x: Number(emitterX.toFixed(2)),
      y: 3.7,
      angle: Math.round(emitterAngle),
      speed: 3.2,
      bpm,
    },
    pieces,
    source,
  }
}

/** Text-to-Sculpture AI Composer powered by LeCodes built-in `ai.send<T>`. */
export async function composeSculpture(prompt: string): Promise<ComposedSculptureDto> {
  const cleanPrompt = (prompt || "").trim().slice(0, 120)
  if (!cleanPrompt) {
    return proceduralSculpture("Северное сияние")
  }
  try {
    const reply = await ai.send<AiGeneratedSculpture>({
      system: AI_COMPOSER_SYSTEM,
      text: `Создай музыкальную скульптуру по образу: «${cleanPrompt}»`,
      maxTokens: 650,
    })
    return sanitizeAiReply(reply.data, cleanPrompt, "ai")
  } catch {
    return proceduralSculpture(cleanPrompt)
  }
}

/**
 * Multimodal Vision Synesthesia (`ai.send<T>` + `images: [photo]`):
 * Reads colors, lighting, objects and atmosphere of a user's photo or live AR camera frame
 * and composes a playable 3D kinetic musical sculpture reflecting the scene!
 */
export async function composeSculptureFromPhoto(
  photo: File,
  hint?: string,
): Promise<ComposedSculptureDto> {
  const cleanHint = (hint || "").trim().slice(0, 80)
  const promptText = cleanHint
    ? `Взгляни на это фото (контекст: «${cleanHint}»). Прочитай его цветовую палитру, освещение, настроение и геометрию объектов, и преврати увиденное в 3D кинетическую музыкальную скульптуру AETHER. В poeticNote коротко упомяни реальную деталь с фото!`
    : "Взгляни на это фото: прочитай его цвета, свет, геометрию и настроение, и преврати увиденное в 3D кинетическую музыкальную скульптуру AETHER. В poeticNote поэтично упомяни то, что ты увидел на фото!"
  try {
    const reply = await ai.send<AiGeneratedSculpture>({
      system: AI_COMPOSER_SYSTEM,
      text: promptText,
      images: [photo],
      maxTokens: 680,
    })
    return sanitizeAiReply(reply.data, cleanHint || "Эхо кадра", "vision")
  } catch {
    return proceduralSculpture(cleanHint || "Эхо реального мира")
  }
}
