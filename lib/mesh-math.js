/**
 * Pure zero-dependency 3D Sculpt Mesh Geometry & Brush Math library.
 * Used for unit testing in Node and mirrored cleanly in the WebGL client bundle.
 */

export function createSubdividedSphere(latSegs = 40, lonSegs = 60, radius = 1.05) {
  const positions = []
  const colors = []
  const indices = []

  for (let lat = 0; lat <= latSegs; lat++) {
    const theta = (lat * Math.PI) / latSegs
    const sinT = Math.sin(theta)
    const cosT = Math.cos(theta)
    for (let lon = 0; lon <= lonSegs; lon++) {
      const phi = (lon * 2 * Math.PI) / lonSegs
      const x = radius * Math.cos(phi) * sinT
      const y = radius * cosT
      const z = radius * Math.sin(phi) * sinT
      positions.push(x, y, z)
      colors.push(1, 1, 1)
    }
  }

  for (let lat = 0; lat < latSegs; lat++) {
    for (let lon = 0; lon < lonSegs; lon++) {
      const a = lat * (lonSegs + 1) + lon
      const b = a + lonSegs + 1
      indices.push(a, a + 1, b)
      indices.push(b, a + 1, b + 1)
    }
  }

  const mesh = {
    name: '高细分球体',
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  }
  recomputeNormals(mesh)
  return mesh
}

export function createSubdividedTorus(majorSegs = 56, minorSegs = 28, majorR = 0.88, minorR = 0.34) {
  const positions = []
  const colors = []
  const indices = []
  for (let i = 0; i <= majorSegs; i++) {
    const u = (i / majorSegs) * Math.PI * 2
    const cu = Math.cos(u)
    const su = Math.sin(u)
    for (let j = 0; j <= minorSegs; j++) {
      const v = (j / minorSegs) * Math.PI * 2
      const cv = Math.cos(v)
      const sv = Math.sin(v)
      const r = majorR + minorR * cv
      positions.push(r * cu, minorR * sv, r * su)
      colors.push(1, 1, 1)
    }
  }
  for (let i = 0; i < majorSegs; i++) {
    for (let j = 0; j < minorSegs; j++) {
      const a = i * (minorSegs + 1) + j
      const b = a + minorSegs + 1
      indices.push(a, b, a + 1)
      indices.push(b, b + 1, a + 1)
    }
  }
  const mesh = {
    name: '圆环体',
    positions: new Float32Array(positions),
    normals: new Float32Array(positions.length),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
  }
  recomputeNormals(mesh)
  return mesh
}

export function recomputeNormals(mesh) {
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

export function applySculptBrush(mesh, {
  hitPoint,
  hitNormal = [0, 1, 0],
  brush = 'draw',
  radius = 0.35,
  strength = 0.08,
  symmetryX = false,
  paintRgb = [1, 0.4, 0.3],
  grabDelta = [0, 0, 0],
}) {
  const centers = symmetryX
    ? [{ p: hitPoint, n: hitNormal, d: grabDelta }, { p: [-hitPoint[0], hitPoint[1], hitPoint[2]], n: [-hitNormal[0], hitNormal[1], hitNormal[2]], d: [-grabDelta[0], grabDelta[1], grabDelta[2]] }]
    : [{ p: hitPoint, n: hitNormal, d: grabDelta }]

  const pos = mesh.positions
  const norm = mesh.normals
  const col = mesh.colors
  const r2 = radius * radius
  let affected = 0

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
      affected += 1

      if (brush === 'draw') {
        pos[i] += nx * w
        pos[i + 1] += ny * w
        pos[i + 2] += nz * w
      } else if (brush === 'carve') {
        pos[i] -= nx * w
        pos[i + 1] -= ny * w
        pos[i + 2] -= nz * w
      } else if (brush === 'inflate') {
        pos[i] += norm[i] * w
        pos[i + 1] += norm[i + 1] * w
        pos[i + 2] += norm[i + 2] * w
      } else if (brush === 'pinch') {
        pos[i] -= vx * w * 0.45
        pos[i + 1] -= vy * w * 0.45
        pos[i + 2] -= vz * w * 0.45
      } else if (brush === 'grab') {
        pos[i] += dx * falloff
        pos[i + 1] += dy * falloff
        pos[i + 2] += dz * falloff
      } else if (brush === 'paint') {
        const a = Math.min(1, falloff * Math.min(1, strength * 6))
        col[i] = col[i] * (1 - a) + paintRgb[0] * a
        col[i + 1] = col[i + 1] * (1 - a) + paintRgb[1] * a
        col[i + 2] = col[i + 2] * (1 - a) + paintRgb[2] * a
      }
    }
  }
  if (brush !== 'paint') recomputeNormals(mesh)
  return affected
}

export function exportMeshToObj(mesh, modelName = 'dsh_sculpt_model') {
  const lines = [`# Exported by dsh-plugin-3dmaker`, `o ${modelName}`]
  const pos = mesh.positions
  const norm = mesh.normals
  const col = mesh.colors
  const idx = mesh.indices
  for (let i = 0; i < pos.length; i += 3) {
    lines.push(`v ${pos[i].toFixed(5)} ${pos[i + 1].toFixed(5)} ${pos[i + 2].toFixed(5)} ${col[i].toFixed(3)} ${col[i + 1].toFixed(3)} ${col[i + 2].toFixed(3)}`)
  }
  for (let i = 0; i < norm.length; i += 3) {
    lines.push(`vn ${norm[i].toFixed(5)} ${norm[i + 1].toFixed(5)} ${norm[i + 2].toFixed(5)}`)
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] + 1
    const b = idx[i + 1] + 1
    const c = idx[i + 2] + 1
    lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`)
  }
  return `${lines.join('\n')}\n`
}
