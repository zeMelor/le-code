/**
 * Procedural Sculpted 3D Geometry Factory for AETHER (native Filament `Geometry`).
 * Replaces basic primitive boxes/cylinders with faceted crystal bars, diamond octahedrons,
 * smooth 3D torus rings, sculpted resonant drums, and floating cosmic obelisks —
 * zero external GLB weight, 100% cached buffers, crisp PBR specular highlights.
 */

function computeFlatNormalsAndPack(
  tris: Array<[[number, number, number], [number, number, number], [number, number, number]]>,
): Geometry {
  const count = tris.length * 3
  const verts = new Float32Array(count * 3)
  const norms = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const idx = new Uint16Array(count)

  let vi = 0
  let ui = 0
  let ii = 0
  for (const [a, b, c] of tris) {
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = c[0] - a[0]
    const vy = c[1] - a[1]
    const vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len
    ny /= len
    nz /= len

    const pts = [a, b, c]
    const tcoords: Array<[number, number]> = [
      [0, 0],
      [1, 0],
      [0.5, 1],
    ]
    for (let k = 0; k < 3; k++) {
      const p = pts[k]
      verts[vi] = p[0]
      verts[vi + 1] = p[1]
      verts[vi + 2] = p[2]
      norms[vi] = nx
      norms[vi + 1] = ny
      norms[vi + 2] = nz
      vi += 3
      uvs[ui] = tcoords[k][0]
      uvs[ui + 1] = tcoords[k][1]
      ui += 2
      idx[ii] = ii
      ii++
    }
  }
  return new Geometry(verts, norms, idx, uvs)
}

/** Smooth 3D torus lying in the XY plane (hole faces +Z). */
export function createTorusGeometry(
  majorR: number,
  tubeR: number,
  segU = 36,
  segV = 12,
): Geometry {
  const vCount = (segU + 1) * (segV + 1)
  const verts = new Float32Array(vCount * 3)
  const norms = new Float32Array(vCount * 3)
  const uvs = new Float32Array(vCount * 2)
  const indices = new Uint16Array(segU * segV * 6)

  let vi = 0
  let ui = 0
  for (let i = 0; i <= segU; i++) {
    const u = (i / segU) * Math.PI * 2
    const cu = Math.cos(u)
    const su = Math.sin(u)
    for (let j = 0; j <= segV; j++) {
      const v = (j / segV) * Math.PI * 2
      const cv = Math.cos(v)
      const sv = Math.sin(v)
      const r = majorR + tubeR * cv
      verts[vi] = r * cu
      verts[vi + 1] = r * su
      verts[vi + 2] = tubeR * sv
      norms[vi] = cv * cu
      norms[vi + 1] = cv * su
      norms[vi + 2] = sv
      vi += 3
      uvs[ui] = i / segU
      uvs[ui + 1] = j / segV
      ui += 2
    }
  }

  let ii = 0
  const stride = segV + 1
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = i * stride + j
      const b = (i + 1) * stride + j
      const c = (i + 1) * stride + (j + 1)
      const d = i * stride + (j + 1)
      indices[ii++] = a
      indices[ii++] = b
      indices[ii++] = d
      indices[ii++] = b
      indices[ii++] = c
      indices[ii++] = d
    }
  }

  return new Geometry(verts, norms, indices, uvs)
}

/** Faceted 8-sided diamond-beveled crystal prism bar along X. */
export function createCrystalPrismGeometry(halfW: number, halfH: number, halfD: number): Geometry {
  const bH = halfH * 0.62
  const bD = halfD * 0.62
  // 8-point chamfered octagon cross-section in YZ plane (CCW when viewed from +X)
  const profile: Array<[number, number]> = [
    [halfH, bD],
    [bH, halfD],
    [-bH, halfD],
    [-halfH, bD],
    [-halfH, -bD],
    [-bH, -halfD],
    [bH, -halfD],
    [halfH, -bD],
  ]
  const n = profile.length
  const tris: Array<[[number, number, number], [number, number, number], [number, number, number]]> = []

  // Side facets along X (outward CCW normals)
  for (let i = 0; i < n; i++) {
    const [y0, z0] = profile[i]
    const [y1, z1] = profile[(i + 1) % n]
    const a: [number, number, number] = [-halfW, y0, z0]
    const b: [number, number, number] = [halfW, y0, z0]
    const c: [number, number, number] = [halfW, y1, z1]
    const d: [number, number, number] = [-halfW, y1, z1]
    tris.push([a, c, b], [a, d, c])
  }

  // Tapered crystal tip caps on +X and -X (outward CCW normals)
  const tipL: [number, number, number] = [-halfW - halfH * 0.75, 0, 0]
  const tipR: [number, number, number] = [halfW + halfH * 0.75, 0, 0]
  for (let i = 0; i < n; i++) {
    const [y0, z0] = profile[i]
    const [y1, z1] = profile[(i + 1) % n]
    tris.push([tipR, [halfW, y0, z0], [halfW, y1, z1]])
    tris.push([tipL, [-halfW, y1, z1], [-halfW, y0, z0]])
  }

  return computeFlatNormalsAndPack(tris)
}

/** Razor-sharp faceted diamond octahedron for Quantum Splitters & cosmic shards. */
export function createOctahedronGeometry(rx: number, ry = rx, rz = rx): Geometry {
  const top: [number, number, number] = [0, ry, 0]
  const bot: [number, number, number] = [0, -ry, 0]
  const px: [number, number, number] = [rx, 0, 0]
  const nx: [number, number, number] = [-rx, 0, 0]
  const pz: [number, number, number] = [0, 0, rz]
  const nz: [number, number, number] = [0, 0, -rz]

  const tris: Array<[[number, number, number], [number, number, number], [number, number, number]]> = [
    [top, pz, px],
    [top, px, nz],
    [top, nz, nx],
    [top, nx, pz],
    [bot, px, pz],
    [bot, nz, px],
    [bot, nx, nz],
    [bot, pz, nx],
  ]
  return computeFlatNormalsAndPack(tris)
}

/** Sculpted faceted double-beveled resonant drum pad facing +Z (for Bumpers). */
export function createBumperDrumGeometry(radius: number, halfDepth = 0.14, sides = 16): Geometry {
  const innerR = radius * 0.76
  const tris: Array<[[number, number, number], [number, number, number], [number, number, number]]> = []
  const centerF: [number, number, number] = [0, 0, halfDepth]
  const centerB: [number, number, number] = [0, 0, -halfDepth]

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2
    const a1 = ((i + 1) / sides) * Math.PI * 2
    const c0 = Math.cos(a0)
    const s0 = Math.sin(a0)
    const c1 = Math.cos(a1)
    const s1 = Math.sin(a1)

    const f0: [number, number, number] = [c0 * innerR, s0 * innerR, halfDepth]
    const f1: [number, number, number] = [c1 * innerR, s1 * innerR, halfDepth]
    const m0: [number, number, number] = [c0 * radius, s0 * radius, 0]
    const m1: [number, number, number] = [c1 * radius, s1 * radius, 0]
    const b0: [number, number, number] = [c0 * innerR, s0 * innerR, -halfDepth]
    const b1: [number, number, number] = [c1 * innerR, s1 * innerR, -halfDepth]

    // Front face + front chamfer + back chamfer + back face
    tris.push([centerF, f0, f1])
    tris.push([f0, m0, m1], [f0, m1, f1])
    tris.push([m0, b0, b1], [m0, b1, m1])
    tris.push([centerB, b1, b0])
  }

  return computeFlatNormalsAndPack(tris)
}

/** Low-poly smooth UV sphere (avoids Filament's 32x32=2048-tri default Mesh.sphere). */
export function createSphereGeometry(radius: number, segW = 16, segH = 12): Geometry {
  const vCount = (segW + 1) * (segH + 1)
  const verts = new Float32Array(vCount * 3)
  const norms = new Float32Array(vCount * 3)
  const uvs = new Float32Array(vCount * 2)
  const indices = new Uint16Array(segW * segH * 6)

  let vi = 0
  let ui = 0
  for (let y = 0; y <= segH; y++) {
    const v = y / segH
    const theta = v * Math.PI
    const st = Math.sin(theta)
    const ct = Math.cos(theta)
    for (let x = 0; x <= segW; x++) {
      const u = x / segW
      const phi = u * Math.PI * 2
      const nx = -Math.cos(phi) * st
      const ny = ct
      const nz = Math.sin(phi) * st
      verts[vi] = nx * radius
      verts[vi + 1] = ny * radius
      verts[vi + 2] = nz * radius
      norms[vi] = nx
      norms[vi + 1] = ny
      norms[vi + 2] = nz
      vi += 3
      uvs[ui] = u
      uvs[ui + 1] = v
      ui += 2
    }
  }

  let ii = 0
  const stride = segW + 1
  for (let y = 0; y < segH; y++) {
    for (let x = 0; x < segW; x++) {
      const a = y * stride + x
      const b = (y + 1) * stride + x
      const c = (y + 1) * stride + (x + 1)
      const d = y * stride + (x + 1)
      indices[ii++] = a
      indices[ii++] = b
      indices[ii++] = d
      indices[ii++] = b
      indices[ii++] = c
      indices[ii++] = d
    }
  }

  return new Geometry(verts, norms, indices, uvs)
}

// Cached geometry singletons so repeated spawns/rebuilds reuse GPU buffers cleanly
const sphereCache = new Map<string, Geometry>()
export function getCachedSphere(radius: number, segW = 16, segH = 12): Geometry {
  const key = `${radius.toFixed(3)}_${segW}_${segH}`
  let g = sphereCache.get(key)
  if (!g) {
    g = createSphereGeometry(radius, segW, segH)
    sphereCache.set(key, g)
  }
  return g
}

const prismCache = new Map<string, Geometry>()
export function getCachedCrystalPrism(halfW: number, halfH: number, halfD: number): Geometry {
  const key = `${halfW.toFixed(3)}_${halfH.toFixed(3)}_${halfD.toFixed(3)}`
  let g = prismCache.get(key)
  if (!g) {
    g = createCrystalPrismGeometry(halfW, halfH, halfD)
    prismCache.set(key, g)
  }
  return g
}

const bumperCache = new Map<string, Geometry>()
export function getCachedBumperDrum(radius: number, halfDepth = 0.16, sides = 18): Geometry {
  const key = `${radius.toFixed(3)}_${halfDepth.toFixed(3)}_${sides}`
  let g = bumperCache.get(key)
  if (!g) {
    g = createBumperDrumGeometry(radius, halfDepth, sides)
    bumperCache.set(key, g)
  }
  return g
}

const torusCache = new Map<string, Geometry>()
export function getCachedTorus(majorR: number, tubeR: number, segU = 32, segV = 10): Geometry {
  const key = `${majorR.toFixed(3)}_${tubeR.toFixed(3)}_${segU}_${segV}`
  let g = torusCache.get(key)
  if (!g) {
    g = createTorusGeometry(majorR, tubeR, segU, segV)
    torusCache.set(key, g)
  }
  return g
}

let cachedOcta: Geometry | null = null
export function getCachedOctahedron(): Geometry {
  if (!cachedOcta) cachedOcta = createOctahedronGeometry(0.38, 0.44, 0.38)
  return cachedOcta
}

let cachedShard: Geometry | null = null
export function getCachedCosmicShard(): Geometry {
  if (!cachedShard) cachedShard = createOctahedronGeometry(0.26, 0.85, 0.26)
  return cachedShard
}

let cachedShockwave: Geometry | null = null
export function getCachedShockwaveTorus(): Geometry {
  if (!cachedShockwave) cachedShockwave = createTorusGeometry(0.46, 0.017, 32, 8)
  return cachedShockwave
}
