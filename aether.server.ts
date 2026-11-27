// LeCodes Zero-Ops Backend: Cloud Gallery + Built-in AI Composer (ai.send<T>)
// Note: Creation model schema is locked to stay 100% compatible with LeCodes production DB.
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
    emitterJson: JSON.stringify({ x: -1.85, y: 3.7, angle: -84, speed: 3.5, bpm: 128 }),
    piecesJson: JSON.stringify([
      { id: "p1", kind: "prism", x: -1.5, y: 1.6, angle: -32, size: 1.15 },
      { id: "s1", kind: "splitter", x: 0.65, y: 1.35, angle: 0, size: 1.0 },
      { id: "p2", kind: "prism", x: 2.15, y: -0.4, angle: 34, size: 1.15 },
      { id: "b1", kind: "bumper", x: -1.35, y: -1.85, angle: 0, size: 1.05 },
      { id: "b2", kind: "bumper", x: 1.25, y: -2.15, angle: 0, size: 1.05 },
      { id: "r1", kind: "ring", x: 0, y: -0.55, angle: 0, size: 1.0 },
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
      { id: "g1", kind: "well", x: -1.05, y: 1.65, angle: 0, size: 1.0 },
      { id: "g2", kind: "well", x: 1.05, y: -0.35, angle: 0, size: 1.0 },
      { id: "p1", kind: "prism", x: 1.75, y: 0.95, angle: 34, size: 1.15 },
      { id: "p2", kind: "prism", x: -1.75, y: -1.15, angle: -32, size: 1.15 },
      { id: "b1", kind: "bumper", x: 0, y: -2.55, angle: 0, size: 1.0 },
      { id: "r1", kind: "ring", x: 0, y: 0.45, angle: 0, size: 1.0 },
    ]),
  },
  {
    title: "Орбита Сатурна",
    author: "Aether Lab",
    mood: "aether",
    bpm: 96,
    likes: 9,
    emitterJson: JSON.stringify({ x: 1.6, y: 3.65, angle: -96, speed: 3.2, bpm: 96 }),
    piecesJson: JSON.stringify([
      { id: "p1", kind: "prism", x: 1.35, y: 1.35, angle: 36, size: 1.15 },
      { id: "g1", kind: "well", x: -0.2, y: 0.25, angle: 0, size: 1.05 },
      { id: "s1", kind: "splitter", x: -1.45, y: 0.85, angle: 12, size: 1.0 },
      { id: "p2", kind: "prism", x: -1.85, y: -1.45, angle: -34, size: 1.15 },
      { id: "b1", kind: "bumper", x: 1.15, y: -2.25, angle: 0, size: 1.05 },
      { id: "r1", kind: "ring", x: 0.15, y: -1.25, angle: 0, size: 1.0 },
    ]),
  },
]

const db = defineDb({ Creation }).seed(async (seedDb) => {
  for (const item of SEED_SCULPTURES) {
    await seedDb.creation.insert(item)
  }
})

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
  kind: "prism" | "bumper" | "well" | "splitter" | "ring"
  x: number
  y: number
  angle: number
  size: number
}

export interface ComposedSculptureDto {
  title: string
  poeticNote: string
  mood: "aether" | "neon" | "zen"
  bpm: number
  emitter: { x: number; y: number; angle: number; speed: number; bpm: number }
  pieces: ComposedPieceDto[]
  source: "ai" | "procedural"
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

  let mood: "aether" | "neon" | "zen" = "aether"
  if (/неон|кибер|ток|ноч|син|рейв|cyber|neon|tokyo|synth/.test(lower)) mood = "neon"
  else if (/дзен|лес|сад|бамбук|дожд|спок|калимб|zen|rain|forest|kyoto|calm/.test(lower)) mood = "zen"

  const bpm = mood === "neon" ? 124 + (h % 20) : mood === "zen" ? 80 + (h % 16) : 96 + (h % 20)
  const variant = h % 3
  const title = clean.slice(0, 28)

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
  mood: "aether" | "neon" | "zen"
  bpm: number
  emitterX: number
  emitterAngle: number
  pieces: Array<{
    kind: "prism" | "bumper" | "well" | "splitter" | "ring"
    x: number
    y: number
    angle: number
  }>
}

/**
 * Built-in LeCodes AI Composer (`ai.send<T>`): turns a short Russian/English mood prompt
 * into a musically balanced 3D kinetic sculpture directly on the platform Pro tier.
 */
export async function composeSculpture(prompt: string): Promise<ComposedSculptureDto> {
  const cleanPrompt = (prompt || "").trim().slice(0, 120)
  if (!cleanPrompt) {
    return proceduralSculpture("Северное сияние")
  }

  try {
    const reply = await ai.send<AiGeneratedSculpture>({
      system: [
        "Ты композитор 3D кинетических музыкальных скульптур AETHER.",
        "Сфера летит сверху из источника (emitterX в [-2.0..2.0], y=3.7, emitterAngle в [-105..-75], где -90 строго вниз, скорость 3.2, гравитация -5.6).",
        "Поле игры: x от -2.4 до 2.4, y от -2.9 до 2.5.",
        "Модули: prism (наклонная стеклянная панель, angle -36 направляет вправо, +36 влево), splitter (раздваивает поток влево/вправо, ставь прямо под источником на y=2.2), well (грави-линза), bumper (батут, подбрасывает вверх, ставь внизу y=-2.4..-1.8), ring (золотое кольцо гармонии).",
        "Создай 6-7 модулей так, чтобы поток сфер ГАРАНТИРОВАННО попадал в первый модуль под источником (x рядом с emitterX) и запускал красивую цепочку отскоков через остальные модули.",
        "Выбери подходящий лад mood: aether (космос/стекло), neon (кибер/ночь/синт), zen (природа/спокойствие/калимба).",
        "title и poeticNote пиши красиво по-русски (title до 26 символов, poeticNote до 68 символов).",
      ].join(" "),
      text: `Создай музыкальную скульптуру по образу: «${cleanPrompt}»`,
      maxTokens: 650,
    })

    const d = reply.data
    const mood: "aether" | "neon" | "zen" =
      d.mood === "neon" || d.mood === "zen" ? d.mood : "aether"
    const bpm = Math.round(clampNum(d.bpm, 76, 152))
    const emitterX = clampNum(d.emitterX, -2.0, 2.0)
    const emitterAngle = clampNum(d.emitterAngle, -102, -78)
    const allowedKinds = new Set(["prism", "bumper", "well", "splitter", "ring"])

    const pieces: ComposedPieceDto[] = (Array.isArray(d.pieces) ? d.pieces : [])
      .filter((p) => p && allowedKinds.has(p.kind))
      .slice(0, 8)
      .map((p, idx) => ({
        id: `ai${idx + 1}`,
        kind: p.kind,
        x: Number(clampNum(p.x, -2.4, 2.4).toFixed(2)),
        y: Number(clampNum(p.y, -2.9, 2.5).toFixed(2)),
        angle: Math.round(clampNum(p.angle, -60, 60)),
        size: p.kind === "prism" ? 1.15 : 1.0,
      }))

    if (pieces.length < 3) {
      return proceduralSculpture(cleanPrompt)
    }

    // Guarantee at least one piece intercepts the initial stream so the sculpture always sings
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
      title: (d.title || cleanPrompt).trim().slice(0, 32),
      poeticNote: (d.poeticNote || "Сгенерировано AI-композитором LeCodes").trim().slice(0, 80),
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
      source: "ai",
    }
  } catch {
    return proceduralSculpture(cleanPrompt)
  }
}
