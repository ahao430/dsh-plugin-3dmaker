function buildAdjacency(vertexCount, indices) {
  const sets = Array.from({ length: vertexCount }, () => new Set())
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    sets[a].add(b); sets[a].add(c)
    sets[b].add(a); sets[b].add(c)
    sets[c].add(a); sets[c].add(b)
  }
  return sets.map(s => Array.from(s))
}

function recomputeMeshNormals(mesh) {
  const { positions, normals, indices } = mesh
  normals.fill(0)
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3
    const i1 = indices[i + 1] * 3
    const i2 = indices[i + 2] * 3
    const ax = positions[i1] - positions[i0]
    const ay = positions[i1 + 1] - positions[i0 + 1]
    const az = positions[i1 + 2] - positions[i0 + 2]
    const bx = positions[i2] - positions[i0]
    const by = positions[i2 + 1] - positions[i0 + 1]
    const bz = positions[i2 + 2] - positions[i0 + 2]
    const nx = ay * bz - az * by
    const ny = az * bx - ax * bz
    const nz = ax * by - ay * bx
    normals[i0] += nx; normals[i0 + 1] += ny; normals[i0 + 2] += nz
    normals[i1] += nx; normals[i1 + 1] += ny; normals[i1 + 2] += nz
    normals[i2] += nx; normals[i2 + 1] += ny; normals[i2 + 2] += nz
  }
  for (let i = 0; i < normals.length; i += 3) {
    let len = Math.hypot(normals[i], normals[i + 1], normals[i + 2])
    if (len < 1e-6) {
      normals[i] = positions[i]
      normals[i + 1] = positions[i + 1]
      normals[i + 2] = positions[i + 2]
      len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1
    }
    normals[i] /= len
    normals[i + 1] /= len
    normals[i + 2] /= len
  }
}

function finalizeMesh(name, positionsArr, indicesArr, colorsArr = null) {
  const positions = new Float32Array(positionsArr)
  const normals = new Float32Array(positions.length)
  const colors = colorsArr ? new Float32Array(colorsArr) : new Float32Array(positions.length).fill(1)
  const indices = new Uint16Array(indicesArr)
  const mesh = {
    name,
    positions,
    normals,
    colors,
    indices,
    adjacency: buildAdjacency(positions.length / 3, indices),
  }
  recomputeMeshNormals(mesh)
  return mesh
}

function createBaseMesh(kind = 'sphere') {
  if (kind === 'torus') {
    const majorSegs = 54, minorSegs = 28, R = 0.85, r = 0.34
    const pos = [], idx = []
    for (let i = 0; i <= majorSegs; i++) {
      const u = (i / majorSegs) * Math.PI * 2
      const cu = Math.cos(u), su = Math.sin(u)
      for (let j = 0; j <= minorSegs; j++) {
        const v = (j / minorSegs) * Math.PI * 2
        const cv = Math.cos(v), sv = Math.sin(v)
        const rr = R + r * cv
        pos.push(rr * cu, r * sv, rr * su)
      }
    }
    for (let i = 0; i < majorSegs; i++) {
      for (let j = 0; j < minorSegs; j++) {
        const a = i * (minorSegs + 1) + j
        const b = a + minorSegs + 1
        idx.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    return finalizeMesh('圆环素模', pos, idx)
  }

  if (kind === 'box') {
    // Subdivided rounded cube mapped onto sphere-blended box
    const seg = 16
    const pos = [], idx = []
    const faces = [
      [0, 0, 1, 1, 0, 0, 0, 1, 0],
      [0, 0, -1, -1, 0, 0, 0, 1, 0],
      [1, 0, 0, 0, 0, -1, 0, 1, 0],
      [-1, 0, 0, 0, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 0, 0, 0, -1],
      [0, -1, 0, 1, 0, 0, 0, 0, 1],
    ]
    let baseV = 0
    for (const [nx, ny, nz, ux, uy, uz, vx, vy, vz] of faces) {
      for (let j = 0; j <= seg; j++) {
        const tv = (j / seg) * 2 - 1
        for (let i = 0; i <= seg; i++) {
          const tu = (i / seg) * 2 - 1
          let x = nx + tu * ux + tv * vx
          let y = ny + tu * uy + tv * vy
          let z = nz + tu * uz + tv * vz
          const len = Math.hypot(x, y, z) || 1
          // Blend 35% toward sphere for sculptural rounded edges
          x = x * 0.68 + (x / len) * 0.32
          y = y * 0.68 + (y / len) * 0.32
          z = z * 0.68 + (z / len) * 0.32
          pos.push(x * 0.92, y * 0.92, z * 0.92)
        }
      }
      for (let j = 0; j < seg; j++) {
        for (let i = 0; i < seg; i++) {
          const a = baseV + j * (seg + 1) + i
          const b = a + seg + 1
          idx.push(a, a + 1, b, b, a + 1, b + 1)
        }
      }
      baseV += (seg + 1) * (seg + 1)
    }
    return finalizeMesh('圆角方块', pos, idx)
  }

  if (kind === 'cylinder') {
    const radSegs = 48, hSegs = 32, radius = 0.72, height = 1.75
    const pos = [], idx = []
    for (let y = 0; y <= hSegs; y++) {
      const t = y / hSegs
      const py = (0.5 - t) * height
      const rScale = 0.85 + 0.18 * Math.sin(t * Math.PI)
      for (let x = 0; x <= radSegs; x++) {
        const phi = (x / radSegs) * Math.PI * 2
        pos.push(Math.cos(phi) * radius * rScale, py, Math.sin(phi) * radius * rScale)
      }
    }
    for (let y = 0; y < hSegs; y++) {
      for (let x = 0; x < radSegs; x++) {
        const a = y * (radSegs + 1) + x
        const b = a + radSegs + 1
        idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    return finalizeMesh('花瓶/圆柱', pos, idx)
  }

  if (kind === 'capsule') {
    const latSegs = 44, lonSegs = 56, radius = 0.68, halfCyl = 0.55
    const pos = [], idx = []
    for (let lat = 0; lat <= latSegs; lat++) {
      const theta = (lat * Math.PI) / latSegs
      const sinT = Math.sin(theta), cosT = Math.cos(theta)
      const yOff = cosT >= 0 ? halfCyl : -halfCyl
      for (let lon = 0; lon <= lonSegs; lon++) {
        const phi = (lon * 2 * Math.PI) / lonSegs
        pos.push(radius * Math.cos(phi) * sinT, radius * cosT + yOff, radius * Math.sin(phi) * sinT)
      }
    }
    for (let lat = 0; lat < latSegs; lat++) {
      for (let lon = 0; lon < lonSegs; lon++) {
        const a = lat * (lonSegs + 1) + lon
        const b = a + lonSegs + 1
        idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    return finalizeMesh('胶囊体', pos, idx)
  }

  // Default: High-resolution UV Sphere (great for character head / organic sculpting)
  const latSegs = 42, lonSegs = 60, radius = 1.05
  const pos = [], idx = []
  for (let lat = 0; lat <= latSegs; lat++) {
    const theta = (lat * Math.PI) / latSegs
    const sinT = Math.sin(theta), cosT = Math.cos(theta)
    for (let lon = 0; lon <= lonSegs; lon++) {
      const phi = (lon * 2 * Math.PI) / lonSegs
      pos.push(radius * Math.cos(phi) * sinT, radius * cosT, radius * Math.sin(phi) * sinT)
    }
  }
  for (let lat = 0; lat < latSegs; lat++) {
    for (let lon = 0; lon < lonSegs; lon++) {
      const a = lat * (lonSegs + 1) + lon
      const b = a + lonSegs + 1
      idx.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  return finalizeMesh('高细分球体', pos, idx)
}

function raycastMesh(mesh, rayOrigin, rayDir) {
  const { positions, indices } = mesh
  const [ox, oy, oz] = rayOrigin
  const [dx, dy, dz] = rayDir
  let bestT = Infinity
  let hitTri = -1
  const EPS = 1e-6

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3
    const i1 = indices[i + 1] * 3
    const i2 = indices[i + 2] * 3
    const v0x = positions[i0], v0y = positions[i0 + 1], v0z = positions[i0 + 2]
    const e1x = positions[i1] - v0x, e1y = positions[i1 + 1] - v0y, e1z = positions[i1 + 2] - v0z
    const e2x = positions[i2] - v0x, e2y = positions[i2 + 1] - v0y, e2z = positions[i2 + 2] - v0z

    const hx = dy * e2z - dz * e2y
    const hy = dz * e2x - dx * e2z
    const hz = dx * e2y - dy * e2x
    const a = e1x * hx + e1y * hy + e1z * hz
    if (a > -EPS && a < EPS) continue
    const f = 1 / a
    const sx = ox - v0x, sy = oy - v0y, sz = oz - v0z
    const u = f * (sx * hx + sy * hy + sz * hz)
    if (u < 0 || u > 1) continue
    const qx = sy * e1z - sz * e1y
    const qy = sz * e1x - sx * e1z
    const qz = sx * e1y - sy * e1x
    const v = f * (dx * qx + dy * qy + dz * qz)
    if (v < 0 || u + v > 1) continue
    const t = f * (e2x * qx + e2y * qy + e2z * qz)
    if (t > EPS && t < bestT) {
      bestT = t
      hitTri = i
    }
  }

  if (hitTri < 0) return null
  const i0 = indices[hitTri] * 3
  const i1 = indices[hitTri + 1] * 3
  const i2 = indices[hitTri + 2] * 3
  const ax = positions[i1] - positions[i0], ay = positions[i1 + 1] - positions[i0 + 1], az = positions[i1 + 2] - positions[i0 + 2]
  const bx = positions[i2] - positions[i0], by = positions[i2 + 1] - positions[i0 + 1], bz = positions[i2 + 2] - positions[i0 + 2]
  let nx = ay * bz - az * by
  let ny = az * bx - ax * bz
  let nz = ax * by - ay * bx
  const nlen = Math.hypot(nx, ny, nz) || 1
  nx /= nlen; ny /= nlen; nz /= nlen
  // Ensure normal faces camera
  if (nx * dx + ny * dy + nz * dz > 0) { nx = -nx; ny = -ny; nz = -nz }

  return {
    t: bestT,
    point: [ox + dx * bestT, oy + dy * bestT, oz + dz * bestT],
    normal: [nx, ny, nz],
  }
}

function sculptMeshStroke(mesh, { hitPoint, hitNormal, brush, radius, strength, symmetryX, paintRgb, grabDelta }) {
  const centers = symmetryX
    ? [
      { p: hitPoint, n: hitNormal, d: grabDelta || [0, 0, 0] },
      { p: [-hitPoint[0], hitPoint[1], hitPoint[2]], n: [-hitNormal[0], hitNormal[1], hitNormal[2]], d: [-(grabDelta?.[0] || 0), grabDelta?.[1] || 0, grabDelta?.[2] || 0] },
    ]
    : [{ p: hitPoint, n: hitNormal, d: grabDelta || [0, 0, 0] }]

  const pos = mesh.positions
  const norm = mesh.normals
  const col = mesh.colors
  const adj = mesh.adjacency
  const r2 = radius * radius

  if (brush === 'smooth') {
    const snap = new Float32Array(pos)
    for (const c of centers) {
      const [cx, cy, cz] = c.p
      for (let v = 0; v < adj.length; v++) {
        const i = v * 3
        const dist2 = (snap[i] - cx) ** 2 + (snap[i + 1] - cy) ** 2 + (snap[i + 2] - cz) ** 2
        if (dist2 >= r2) continue
        const nb = adj[v]
        if (!nb || nb.length === 0) continue
        const t = 1 - Math.sqrt(dist2) / radius
        const w = Math.min(0.65, t * t * (3 - 2 * t) * strength * 4.5)
        let ax = 0, ay = 0, az = 0
        for (const nIdx of nb) {
          ax += snap[nIdx * 3]; ay += snap[nIdx * 3 + 1]; az += snap[nIdx * 3 + 2]
        }
        ax /= nb.length; ay /= nb.length; az /= nb.length
        pos[i] = pos[i] * (1 - w) + ax * w
        pos[i + 1] = pos[i + 1] * (1 - w) + ay * w
        pos[i + 2] = pos[i + 2] * (1 - w) + az * w
      }
    }
    recomputeMeshNormals(mesh)
    return
  }

  for (const c of centers) {
    const [cx, cy, cz] = c.p
    const [nx, ny, nz] = c.n
    const [dx, dy, dz] = c.d
    for (let i = 0; i < pos.length; i += 3) {
      const vx = pos[i] - cx
      const vy = pos[i + 1] - cy
      const vz = pos[i + 2] - cz
      const dist2 = vx * vx + vy * vy + vz * vz
      if (dist2 >= r2) continue
      const t = 1 - Math.sqrt(dist2) / radius
      const falloff = t * t * (3 - 2 * t)
      const w = falloff * strength

      if (brush === 'draw') {
        pos[i] += nx * w; pos[i + 1] += ny * w; pos[i + 2] += nz * w
      } else if (brush === 'carve') {
        pos[i] -= nx * w; pos[i + 1] -= ny * w; pos[i + 2] -= nz * w
      } else if (brush === 'inflate') {
        pos[i] += norm[i] * w; pos[i + 1] += norm[i + 1] * w; pos[i + 2] += norm[i + 2] * w
      } else if (brush === 'pinch') {
        pos[i] -= vx * w * 0.45; pos[i + 1] -= vy * w * 0.45; pos[i + 2] -= vz * w * 0.45
      } else if (brush === 'grab') {
        pos[i] += dx * falloff; pos[i + 1] += dy * falloff; pos[i + 2] += dz * falloff
      } else if (brush === 'paint') {
        const a = Math.min(1, falloff * Math.min(1, strength * 8))
        col[i] = col[i] * (1 - a) + paintRgb[0] * a
        col[i + 1] = col[i + 1] * (1 - a) + paintRgb[1] * a
        col[i + 2] = col[i + 2] * (1 - a) + paintRgb[2] * a
      }
    }
  }
  if (brush !== 'paint') recomputeMeshNormals(mesh)
}

function createPrimitiveUnit(shape = 'sphere') {
  if (shape === 'cone') {
    const radSegs = 28, hSegs = 10
    const pos = [], idx = []
    for (let y = 0; y <= hSegs; y++) {
      const t = y / hSegs
      const py = (0.5 - t) * 1.8
      const r = Math.max(0.001, t * 0.85)
      for (let x = 0; x <= radSegs; x++) {
        const phi = (x / radSegs) * Math.PI * 2
        pos.push(Math.cos(phi) * r, py, Math.sin(phi) * r)
      }
    }
    for (let y = 0; y < hSegs; y++) {
      for (let x = 0; x < radSegs; x++) {
        const a = y * (radSegs + 1) + x
        const b = a + radSegs + 1
        idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    // Bottom cap center
    const centerIdx = pos.length / 3
    pos.push(0, -0.9, 0)
    const ringStart = hSegs * (radSegs + 1)
    for (let x = 0; x < radSegs; x++) {
      idx.push(centerIdx, ringStart + x + 1, ringStart + x)
    }
    return { pos, idx }
  }

  if (shape === 'box') {
    const seg = 6
    const pos = [], idx = []
    const faces = [
      [0, 0, 1, 1, 0, 0, 0, 1, 0],
      [0, 0, -1, -1, 0, 0, 0, 1, 0],
      [1, 0, 0, 0, 0, -1, 0, 1, 0],
      [-1, 0, 0, 0, 0, 1, 0, 1, 0],
      [0, 1, 0, 1, 0, 0, 0, 0, -1],
      [0, -1, 0, 1, 0, 0, 0, 0, 1],
    ]
    let baseV = 0
    for (const [nx, ny, nz, ux, uy, uz, vx, vy, vz] of faces) {
      for (let j = 0; j <= seg; j++) {
        const tv = (j / seg) * 2 - 1
        for (let i = 0; i <= seg; i++) {
          const tu = (i / seg) * 2 - 1
          let x = nx + tu * ux + tv * vx
          let y = ny + tu * uy + tv * vy
          let z = nz + tu * uz + tv * vz
          const len = Math.hypot(x, y, z) || 1
          x = x * 0.8 + (x / len) * 0.2
          y = y * 0.8 + (y / len) * 0.2
          z = z * 0.8 + (z / len) * 0.2
          pos.push(x * 0.85, y * 0.85, z * 0.85)
        }
      }
      for (let j = 0; j < seg; j++) {
        for (let i = 0; i < seg; i++) {
          const a = baseV + j * (seg + 1) + i
          const b = a + seg + 1
          idx.push(a, a + 1, b, b, a + 1, b + 1)
        }
      }
      baseV += (seg + 1) * (seg + 1)
    }
    return { pos, idx }
  }

  if (shape === 'torus') {
    const majorSegs = 28, minorSegs = 14, R = 0.85, r = 0.26
    const pos = [], idx = []
    for (let i = 0; i <= majorSegs; i++) {
      const u = (i / majorSegs) * Math.PI * 2
      const cu = Math.cos(u), su = Math.sin(u)
      for (let j = 0; j <= minorSegs; j++) {
        const v = (j / minorSegs) * Math.PI * 2
        const rr = R + r * Math.cos(v)
        pos.push(rr * cu, r * Math.sin(v), rr * su)
      }
    }
    for (let i = 0; i < majorSegs; i++) {
      for (let j = 0; j < minorSegs; j++) {
        const a = i * (minorSegs + 1) + j
        const b = a + minorSegs + 1
        idx.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    return { pos, idx }
  }

  if (shape === 'cylinder') {
    const radSegs = 26, hSegs = 10, radius = 0.8, height = 1.6
    const pos = [], idx = []
    for (let y = 0; y <= hSegs; y++) {
      const py = (0.5 - y / hSegs) * height
      for (let x = 0; x <= radSegs; x++) {
        const phi = (x / radSegs) * Math.PI * 2
        pos.push(Math.cos(phi) * radius, py, Math.sin(phi) * radius)
      }
    }
    for (let y = 0; y < hSegs; y++) {
      for (let x = 0; x < radSegs; x++) {
        const a = y * (radSegs + 1) + x
        const b = a + radSegs + 1
        idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    return { pos, idx }
  }

  if (shape === 'capsule') {
    const latSegs = 18, lonSegs = 22, radius = 0.65, halfCyl = 0.55
    const pos = [], idx = []
    for (let lat = 0; lat <= latSegs; lat++) {
      const theta = (lat * Math.PI) / latSegs
      const sinT = Math.sin(theta), cosT = Math.cos(theta)
      const yOff = cosT >= 0 ? halfCyl : -halfCyl
      for (let lon = 0; lon <= lonSegs; lon++) {
        const phi = (lon * 2 * Math.PI) / lonSegs
        pos.push(radius * Math.cos(phi) * sinT, radius * cosT + yOff, radius * Math.sin(phi) * sinT)
      }
    }
    for (let lat = 0; lat < latSegs; lat++) {
      for (let lon = 0; lon < lonSegs; lon++) {
        const a = lat * (lonSegs + 1) + lon
        const b = a + lonSegs + 1
        idx.push(a, a + 1, b, b, a + 1, b + 1)
      }
    }
    return { pos, idx }
  }

  // sphere
  const latSegs = 18, lonSegs = 26, radius = 0.95
  const pos = [], idx = []
  for (let lat = 0; lat <= latSegs; lat++) {
    const theta = (lat * Math.PI) / latSegs
    const sinT = Math.sin(theta), cosT = Math.cos(theta)
    for (let lon = 0; lon <= lonSegs; lon++) {
      const phi = (lon * 2 * Math.PI) / lonSegs
      pos.push(radius * Math.cos(phi) * sinT, radius * cosT, radius * Math.sin(phi) * sinT)
    }
  }
  for (let lat = 0; lat < latSegs; lat++) {
    for (let lon = 0; lon < lonSegs; lon++) {
      const a = lat * (lonSegs + 1) + lon
      const b = a + lonSegs + 1
      idx.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  return { pos, idx }
}

function buildSceneMesh(sceneSpec) {
  const parts = Array.isArray(sceneSpec?.parts) ? sceneSpec.parts : []
  if (parts.length === 0) return createBaseMesh('sphere')
  const allPos = []
  const allCol = []
  const allIdx = []
  let vertexOffset = 0

  for (const part of parts) {
    const unit = createPrimitiveUnit(part.shape || 'sphere')
    const [px, py, pz] = Array.isArray(part.pos) ? part.pos : [0, 0, 0]
    const [sx, sy, sz] = Array.isArray(part.scale) ? part.scale : [1, 1, 1]
    const [rx, ry, rz] = Array.isArray(part.rot) ? part.rot : [0, 0, 0]
    const [cr, cg, cb] = hexToRgb01(part.color || '#e2e8f0')

    const cx = Math.cos(rx), sxr = Math.sin(rx)
    const cy = Math.cos(ry), syr = Math.sin(ry)
    const cz = Math.cos(rz), szr = Math.sin(rz)

    for (let i = 0; i < unit.pos.length; i += 3) {
      let x = unit.pos[i] * sx
      let y = unit.pos[i + 1] * sy
      let z = unit.pos[i + 2] * sz
      // Rotate X -> Y -> Z
      const y1 = y * cx - z * sxr
      const z1 = y * sxr + z * cx
      const x2 = x * cy + z1 * syr
      const z2 = -x * syr + z1 * cy
      const x3 = x2 * cz - y1 * szr
      const y3 = x2 * szr + y1 * cz
      allPos.push(x3 + px, y3 + py, z2 + pz)
      allCol.push(cr, cg, cb)
    }
    for (let i = 0; i < unit.idx.length; i++) {
      allIdx.push(unit.idx[i] + vertexOffset)
    }
    vertexOffset += unit.pos.length / 3
  }
  return finalizeMesh(sceneSpec?.title || 'AI 创作 3D 模型', allPos, allIdx, allCol)
}

function serializeMeshToObj(mesh, modelName = 'dsh_sculpt_model') {
  const lines = ['# Exported by dsh-plugin-3dmaker', `o ${modelName}`]
  const { positions, normals, colors, indices } = mesh
  for (let i = 0; i < positions.length; i += 3) {
    lines.push(`v ${positions[i].toFixed(5)} ${positions[i + 1].toFixed(5)} ${positions[i + 2].toFixed(5)} ${colors[i].toFixed(3)} ${colors[i + 1].toFixed(3)} ${colors[i + 2].toFixed(3)}`)
  }
  for (let i = 0; i < normals.length; i += 3) {
    lines.push(`vn ${normals[i].toFixed(5)} ${normals[i + 1].toFixed(5)} ${normals[i + 2].toFixed(5)}`)
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] + 1, b = indices[i + 1] + 1, c = indices[i + 2] + 1
    lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`)
  }
  return `${lines.join('\n')}\n`
}
