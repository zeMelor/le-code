// LeCodes Zero-Ops Backend: Cloud Gallery of Community Kinetic Sculptures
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

const db = defineDb({ Creation })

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

export async function likeCreation(id: number): Promise<{ ok: boolean }> {
  const row = await db.creation.select({ $where: { id } }).first()
  if (!row) return { ok: false }
  await db.creation.update(id, { likes: (row.likes ?? 0) + 1 })
  return { ok: true }
}
