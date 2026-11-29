import type { EmitterSpec, LevelDef, PieceSpec, PuzzleRule } from "./types"

export const SPHERE_RADIUS = 0.18
export const BASE_GRAVITY_Y = -5.6
export const PRISM_BOUNCE = 0.88
export const MAX_SPHERE_SPEED = 10.6
export const D2R = Math.PI / 180

export interface ArenaBounds {
  scale: number
  halfW: number
  topY: number
  bottomY: number
  floorKillY: number
}

export function getArenaBounds(arenaScale = 1): ArenaBounds {
  const s = Math.max(1, Math.min(2.2, arenaScale || 1))
  const halfW = 3.08 * s
  const topY = 4.08 * s
  const bottomY = -4.38 * s
  return {
    scale: s,
    halfW,
    topY,
    bottomY,
    floorKillY: bottomY - 0.18,
  }
}

export interface SimPoint {
  x: number
  y: number
  vx: number
  vy: number
  t: number
  bounces: number
}

export interface SimOutcome {
  solved: boolean
  surviveTime: number
  totalBounces: number
  ringHits: Record<string, number>
  hitOrder: string[]
  points: SimPoint[]
  dropped: boolean
}

interface SimBall {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  splitGen: number
  bounces: number
  hitUntil: Map<string, number>
}

/**
 * Pure deterministic 2.5D physics verifier matching `AetherEngine.stepSpheres()` 1:1.
 * Used by the procedural puzzle generator AND automated verification to prove every level
 * is un-solved initially and 100% solvable under exact runtime physics!
 */
export function simulatePuzzle(
  level: Pick<
    LevelDef,
    "rule" | "arenaScale" | "shotBudget" | "surviveSeconds" | "emitter" | "pieces"
  >,
  maxSeconds = 15,
  recordPoints = false,
): SimOutcome {
  const bounds = getArenaBounds(level.arenaScale ?? 1)
  const rule: PuzzleRule = level.rule
  const pieces = level.pieces
  const byId = new Map<string, PieceSpec>()
  const rings: PieceSpec[] = []
  for (const p of pieces) {
    byId.set(p.id, p)
    if (p.kind === "ring") rings.push(p)
  }
  rings.sort((a, b) => (a.order ?? 99) - (b.order ?? 99))

  const ringHits: Record<string, number> = {}
  for (const r of rings) ringHits[r.id] = 0
  const hitOrder: string[] = []
  let seqIndex = 0

  const dt = 1 / 60
  const maxSteps = Math.ceil(maxSeconds / dt)
  const balls: SimBall[] = []
  const points: SimPoint[] = []

  const spawnBall = (x: number, y: number, vx: number, vy: number, splitGen: number) => {
    if (balls.length >= 16) balls.shift()
    balls.push({ x, y, vx, vy, age: 0, splitGen, bounces: 0, hitUntil: new Map() })
  }

  const rad0 = level.emitter.angle * D2R
  const emVx = Math.cos(rad0) * level.emitter.speed
  const emVy = Math.sin(rad0) * level.emitter.speed

  const budget =
    rule === "flow" ? 999 : Math.max(1, level.shotBudget ?? 1)
  const beatInterval = rule === "flow" ? 60 / Math.max(40, level.emitter.bpm) : 0.4
  let launched = 0
  let spawnTimer = 0
  let simTime = 0
  let surviveTime = 0
  let totalBounces = 0
  let dropped = false
  let solved = false

  const checkSolved = (): boolean => {
    if (rule === "keepalive") {
      const needTime = level.surviveSeconds ?? 8
      if (surviveTime < needTime) return false
      return rings.every((r) => ringHits[r.id] >= (r.targetHits ?? 1))
    }
    if (rule === "sequence") {
      return rings.length > 0 && seqIndex >= rings.length
    }
    return rings.length > 0 && rings.every((r) => ringHits[r.id] >= (r.targetHits ?? (rule === "oneshot" ? 1 : 4)))
  }

  for (let step = 0; step < maxSteps; step++) {
    simTime += dt

    if (launched < budget) {
      spawnTimer -= dt
      if (spawnTimer <= 0) {
        spawnTimer = beatInterval
        launched++
        spawnBall(level.emitter.x, level.emitter.y, emVx, emVy, 0)
      }
    }

    const twins: Array<{ x: number; y: number; vx: number; vy: number }> = []

    for (let bi = balls.length - 1; bi >= 0; bi--) {
      const b = balls[bi]
      b.age += dt
      let sx = b.x
      let sy = b.y
      let vx = b.vx
      let vy = b.vy + BASE_GRAVITY_Y * dt

      for (const p of pieces) {
        if (p.kind !== "well") continue
        const dx = p.x - sx
        const dy = p.y - sy
        const dSq = dx * dx + dy * dy
        const maxR = 2.65 * (p.size ?? 1)
        if (dSq < maxR * maxR && dSq > 0.04) {
          const dist = Math.sqrt(dSq)
          const pull = (10.5 / Math.max(0.38, dSq)) * dt
          const swirl = (1.6 / Math.max(0.55, dist)) * dt
          vx += (dx / dist) * pull - (dy / dist) * swirl
          vy += (dy / dist) * pull + (dx / dist) * swirl
        }
      }

      sx += vx * dt
      sy += vy * dt

      if (sx < -bounds.halfW) {
        sx = -bounds.halfW
        vx = Math.abs(vx) * 0.88
      } else if (sx > bounds.halfW) {
        sx = bounds.halfW
        vx = -Math.abs(vx) * 0.88
      }
      if (sy > bounds.topY) {
        sy = bounds.topY
        vy = -Math.abs(vy) * 0.82
      }

      for (const p of pieces) {
        if (p.kind === "well") continue
        if ((b.hitUntil.get(p.id) ?? 0) > simTime) continue
        const size = p.size ?? 1.0

        if (p.kind === "prism" || p.kind === "wall") {
          const hx = (p.kind === "wall" ? 0.95 : 0.82) * size
          const hy = p.kind === "wall" ? 0.13 : 0.105
          const rad = p.angle * D2R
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
              const bounce = p.kind === "wall" ? 0.78 : PRISM_BOUNCE
              vx = (vx - 2 * vn * wnx) * bounce
              vy = (vy - 2 * vn * wny) * bounce
              const spd = Math.hypot(vx, vy)
              if (p.kind === "prism" && spd < 3.4) {
                const boost = 3.4 / Math.max(0.1, spd)
                vx *= boost
                vy *= boost
              }
            }
            b.hitUntil.set(p.id, simTime + 0.085)
            b.bounces++
            totalBounces++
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
            const targetSpd = Math.min(9.4, Math.max(7.2, curSpd * 1.32))
            vx = (vx / curSpd) * targetSpd
            vy = (vy / curSpd) * targetSpd
            b.hitUntil.set(p.id, simTime + 0.11)
            b.bounces++
            totalBounces++
          }
        } else if (p.kind === "splitter") {
          const rs = 0.36 * size + SPHERE_RADIUS
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rs * rs) {
            b.hitUntil.set(p.id, simTime + 0.38)
            const rad = p.angle * D2R
            const cos = Math.cos(rad)
            const sin = Math.sin(rad)
            const outSpdX = 2.65
            const outSpdY = 2.05
            vx = -outSpdX * cos - outSpdY * sin
            vy = -outSpdX * sin + outSpdY * cos
            sx = p.x + vx * 0.05
            sy = p.y + vy * 0.05
            if (b.splitGen < 2) {
              const rvx = outSpdX * cos - outSpdY * sin
              const rvy = outSpdX * sin + outSpdY * cos
              twins.push({ x: p.x + rvx * 0.05, y: p.y + rvy * 0.05, vx: rvx, vy: rvy })
            }
            b.bounces++
            totalBounces++
          }
        } else if (p.kind === "portal" && p.pairId) {
          const rp = 0.48 * size
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rp * rp) {
            const partner = byId.get(p.pairId)
            if (partner) {
              b.hitUntil.set(p.id, simTime + 0.5)
              b.hitUntil.set(partner.id, simTime + 0.5)
              const spd = Math.max(4.6, Math.min(9.0, Math.hypot(vx, vy) * 1.06))
              const outRad = partner.angle * D2R
              vx = Math.cos(outRad) * spd
              vy = Math.sin(outRad) * spd
              sx = partner.x + Math.cos(outRad) * 0.46
              sy = partner.y + Math.sin(outRad) * 0.46
              b.bounces++
              totalBounces++
            }
          }
        } else if (p.kind === "ring") {
          const rr = 0.58 * size
          const dx = sx - p.x
          const dy = sy - p.y
          if (dx * dx + dy * dy < rr * rr) {
            b.hitUntil.set(p.id, simTime + 0.45)
            if (rule === "sequence") {
              const expected = rings[seqIndex]
              if (expected && expected.id === p.id) {
                ringHits[p.id] = (ringHits[p.id] ?? 0) + 1
                hitOrder.push(p.id)
                seqIndex++
              }
            } else {
              ringHits[p.id] = (ringHits[p.id] ?? 0) + 1
              hitOrder.push(p.id)
            }
          }
        }
      }

      const spd = Math.hypot(vx, vy)
      if (spd > MAX_SPHERE_SPEED) {
        vx = (vx / spd) * MAX_SPHERE_SPEED
        vy = (vy / spd) * MAX_SPHERE_SPEED
      }

      if (sy < bounds.floorKillY || (rule !== "keepalive" && b.age > 14)) {
        balls.splice(bi, 1)
        if (sy < bounds.floorKillY) dropped = true
        continue
      }

      b.x = sx
      b.y = sy
      b.vx = vx
      b.vy = vy
      if (recordPoints && bi === 0 && step % 3 === 0) {
        points.push({ x: sx, y: sy, vx, vy, t: simTime, bounces: b.bounces })
      }
    }

    for (const tw of twins) {
      spawnBall(tw.x, tw.y, tw.vx, tw.vy, 1)
      const created = balls[balls.length - 1]
      if (created) {
        for (const p of pieces) {
          if (p.kind === "splitter") created.hitUntil.set(p.id, simTime + 0.35)
        }
      }
    }

    if (rule === "keepalive") {
      if (dropped) break
      if (balls.length > 0) surviveTime += dt
    }

    if (checkSolved()) {
      solved = true
      break
    }

    if (launched >= budget && balls.length === 0) {
      break
    }
  }

  return {
    solved,
    surviveTime,
    totalBounces,
    ringHits,
    hitOrder,
    points,
    dropped,
  }
}

export function applySolutionToLevel(level: LevelDef): LevelDef {
  if (!level.solution || level.solution.length === 0) return level
  const solMap = new Map(level.solution.map((s) => [s.id, s]))
  return {
    ...level,
    pieces: level.pieces.map((p) => {
      const s = solMap.get(p.id)
      return s ? { ...p, x: s.x, y: s.y, angle: s.angle } : { ...p }
    }),
  }
}
