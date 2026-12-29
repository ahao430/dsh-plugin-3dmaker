const VERT_SHADER = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
uniform mat4 uMVP;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
void main() {
  vNormal = normalize(aNormal);
  vWorldPos = aPos;
  vColor = aColor;
  gl_Position = uMVP * vec4(aPos, 1.0);
}
`

const SHADER_PRESETS = {
  pbr: {
    name: 'PBR 物理光照',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 H = normalize(L + V);
  vec3 albedo = uBaseColor * vColor;
  float NdotL = max(dot(N, L), 0.0);
  float NdotH = max(dot(N, H), 0.0);
  float NdotV = max(dot(N, V), 0.0);
  float shininess = mix(128.0, 6.0, uRoughness);
  float spec = pow(NdotH, shininess) * mix(0.25, 1.35, 1.0 - uRoughness);
  vec3 F0 = mix(vec3(0.04), albedo, uMetallic);
  float fresnel = pow(1.0 - NdotV, 3.2);
  vec3 hemi = mix(vec3(0.11, 0.13, 0.18), vec3(0.32, 0.36, 0.44), N.y * 0.5 + 0.5);
  vec3 diff = albedo * (1.0 - uMetallic * 0.65) * (NdotL * 0.88 + hemi);
  vec3 specCol = mix(vec3(1.0), albedo, uMetallic) * spec * (0.4 + 0.6 * NdotL);
  vec3 rim = uRimColor * fresnel * mix(0.35, 0.9, uMetallic);
  vec3 col = diff + specCol + rim + F0 * fresnel * 0.25;
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(0.92)), 1.0);
}`,
  },
  clay: {
    name: 'ZBrush 雕刻红泥',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 H = normalize(L + V);
  float wrap = max(0.0, (dot(N, L) + 0.45) / 1.45);
  float backLight = max(0.0, dot(N, -L)) * 0.18;
  float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.28;
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.6) * 0.32;
  vec3 clay = uBaseColor * vColor * (0.22 + wrap * 0.85 + backLight);
  vec3 col = clay + vec3(1.0, 0.92, 0.88) * spec + uRimColor * rim;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
  toon: {
    name: '二次元卡通 Cel',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 H = normalize(L + V);
  float ndl = dot(N, L);
  float band = ndl > 0.55 ? 1.05 : (ndl > 0.1 ? 0.72 : 0.36);
  float spec = step(0.92, pow(max(dot(N, H), 0.0), 24.0)) * 0.45;
  float edge = 1.0 - max(dot(N, V), 0.0);
  vec3 col = uBaseColor * vColor * band + vec3(spec) + uRimColor * smoothstep(0.68, 0.82, edge) * 0.55;
  if (edge > 0.82) col *= 0.22;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
  hologram: {
    name: '赛博全息霓虹',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.1);
  float scan = 0.65 + 0.35 * sin(vWorldPos.y * 42.0 - uTime * 5.0);
  float pulse = 0.88 + 0.12 * sin(uTime * 3.0);
  vec3 base = mix(uBaseColor * 0.35, uRimColor * 1.25, fresnel) * vColor;
  vec3 col = base * scan * pulse + uRimColor * fresnel * 0.75;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
  normal: {
    name: '法线彩虹视图',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  gl_FragColor = vec4((N * 0.5 + 0.5) * vColor, 1.0);
}`,
  },
  lava: {
    name: '动态熔岩程序纹理',
    frag: `precision mediump float;
varying vec3 vNormal;
varying vec3 vWorldPos;
varying vec3 vColor;
uniform vec3 uBaseColor;
uniform vec3 uRimColor;
uniform vec3 uLightDir;
uniform vec3 uCamPos;
uniform float uMetallic;
uniform float uRoughness;
uniform float uTime;
void main() {
  vec3 N = normalize(vNormal);
  vec3 L = normalize(uLightDir);
  float n1 = sin(vWorldPos.x * 7.0 + uTime * 1.4) * cos(vWorldPos.y * 7.0 - uTime * 1.1) * sin(vWorldPos.z * 7.0 + uTime * 0.8);
  float n2 = sin((vWorldPos.x + vWorldPos.y) * 14.0 - uTime * 2.2) * 0.5 + 0.5;
  float vein = smoothstep(0.15, 0.78, abs(n1) * 0.7 + n2 * 0.45);
  float diff = max(dot(N, L), 0.15);
  vec3 rock = vec3(0.12, 0.1, 0.12) * diff;
  vec3 magma = mix(uBaseColor, uRimColor, vein) * (0.9 + 0.6 * vein);
  vec3 col = mix(rock, magma, smoothstep(0.35, 0.75, vein)) * vColor;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`,
  },
}

const MATERIAL_PRESETS = [
  { id: 'clay', label: '雕刻红泥', shaderId: 'clay', baseColor: '#c95b42', rimColor: '#ff9e7d', metallic: 0.05, roughness: 0.72 },
  { id: 'gold', label: '拉丝黄金', shaderId: 'pbr', baseColor: '#f5b942', rimColor: '#ffe8a3', metallic: 0.92, roughness: 0.24 },
  { id: 'chrome', label: '液态铬银', shaderId: 'pbr', baseColor: '#dce6f2', rimColor: '#7dd3fc', metallic: 0.96, roughness: 0.12 },
  { id: 'ceramic', label: '磨砂陶瓷', shaderId: 'pbr', baseColor: '#f1f5f9', rimColor: '#93c5fd', metallic: 0.05, roughness: 0.45 },
  { id: 'jade', label: '翡翠玉石', shaderId: 'pbr', baseColor: '#10b981', rimColor: '#a7f3d0', metallic: 0.18, roughness: 0.22 },
  { id: 'cyber', label: '赛博全息', shaderId: 'hologram', baseColor: '#0284c7', rimColor: '#22d3ee', metallic: 0.5, roughness: 0.2 },
  { id: 'toon', label: '二次元卡通', shaderId: 'toon', baseColor: '#fb7185', rimColor: '#fef08a', metallic: 0.0, roughness: 0.6 },
  { id: 'lava', label: '熔岩流动', shaderId: 'lava', baseColor: '#ea580c', rimColor: '#facc15', metallic: 0.2, roughness: 0.4 },
]

const WIRE_FRAG = `precision mediump float; void main() { gl_FragColor = vec4(0.08, 0.85, 0.95, 0.35); }`

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad / 2)
  const nf = 1 / (near - far)
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ])
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2]
  let len = Math.hypot(zx, zy, zz) || 1
  zx /= len; zy /= len; zz /= len
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx
  len = Math.hypot(xx, xy, xz) || 1
  xx /= len; xy /= len; xz /= len
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ])
}

function mat4Mul(a, b) {
  const out = new Float32Array(16)
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      out[j * 4 + i] = a[i] * b[j * 4] + a[4 + i] * b[j * 4 + 1] + a[8 + i] * b[j * 4 + 2] + a[12 + i] * b[j * 4 + 3]
    }
  }
  return out
}

function getCameraBasis(cam) {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch)
  const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw)
  const eye = [cam.distance * cp * sy, cam.distance * sp, cam.distance * cp * cy]
  const fwd = [-cp * sy, -sp, -cp * cy]
  const right = [cy, 0, -sy]
  const up = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ]
  return { eye, fwd, right, up }
}

function screenToRay(nx, ny, aspect, cam) {
  const { eye, fwd, right, up } = getCameraBasis(cam)
  const tanHalf = Math.tan((42 * Math.PI) / 360)
  const sx = nx * aspect * tanHalf
  const sy = ny * tanHalf
  let dx = fwd[0] + right[0] * sx + up[0] * sy
  let dy = fwd[1] + right[1] * sx + up[1] * sy
  let dz = fwd[2] + right[2] * sx + up[2] * sy
  const len = Math.hypot(dx, dy, dz) || 1
  return { origin: eye, dir: [dx / len, dy / len, dz / len], right, up }
}

function compileProgram(gl, vertSrc, fragSrc) {
  const compile = (type, src) => {
    const sh = gl.createShader(type)
    gl.shaderSource(sh, src)
    gl.compileShader(sh)
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'Shader compile error'
      gl.deleteShader(sh)
      throw new Error(log)
    }
    return sh
  }
  const vs = compile(gl.VERTEX_SHADER, vertSrc)
  const fs = compile(gl.FRAGMENT_SHADER, fragSrc)
  const prog = gl.createProgram()
  gl.attachShader(prog, vs)
  gl.attachShader(prog, fs)
  gl.linkProgram(prog)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'Program link error'
    gl.deleteProgram(prog)
    throw new Error(log)
  }
  return prog
}

function buildWireIndices(indices) {
  const lines = new Uint16Array(indices.length * 2)
  let ptr = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    lines[ptr++] = a; lines[ptr++] = b
    lines[ptr++] = b; lines[ptr++] = c
    lines[ptr++] = c; lines[ptr++] = a
  }
  return lines
}
