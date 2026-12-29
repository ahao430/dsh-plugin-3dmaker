/**
 * AI Chat-to-3D Scene, Multimodal Image-to-3D & Concept Image Generator for dsh-plugin-3dmaker 2.1.
 * Uses DSH host `llm` service (multimodal image+text) & OpenAI-compatible image generation.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'

const DEFAULT_IMAGE_API_BASE = 'https://api.openai.com/v1'
const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

async function readJsonSafe(filePath, fallback) {
  try { return JSON.parse(await readFile(filePath, 'utf8')) } catch { return fallback }
}

async function writeFileAtomic(filePath, data) {
  await mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await writeFile(tmp, data, 'utf8')
    await rename(tmp, filePath)
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {})
    throw err
  }
}

export async function resolveImageProvider(dshHome) {
  const localFile = path.join(dshHome, 'dsh-3dmaker', 'image-config.json')
  const localCfg = await readJsonSafe(localFile, null)
  if (localCfg?.apiKey) {
    return {
      source: 'dsh-3dmaker',
      baseUrl: String(localCfg.baseUrl || DEFAULT_IMAGE_API_BASE).replace(/\/+$/, ''),
      apiKey: String(localCfg.apiKey).trim(),
      model: String(localCfg.model || 'gpt-image-1').trim(),
    }
  }
  return { source: 'unconfigured', baseUrl: DEFAULT_IMAGE_API_BASE, apiKey: '', model: 'gpt-image-1' }
}

export async function saveLocalImageConfig(dshHome, { baseUrl, apiKey, model }) {
  const localFile = path.join(dshHome, 'dsh-3dmaker', 'image-config.json')
  const prev = await readJsonSafe(localFile, {})
  const next = {
    baseUrl: String(baseUrl || prev.baseUrl || DEFAULT_IMAGE_API_BASE).trim().replace(/\/+$/, ''),
    apiKey: apiKey !== undefined && apiKey !== '' ? String(apiKey).trim() : String(prev.apiKey || ''),
    model: String(model || prev.model || 'gpt-image-1').trim(),
    updatedAt: new Date().toISOString(),
  }
  await writeFileAtomic(localFile, `${JSON.stringify(next, null, 2)}\n`)
  return { configured: Boolean(next.apiKey), source: 'dsh-3dmaker', baseUrl: next.baseUrl, model: next.model }
}

export async function generateConceptImage({ dshHome, prompt, style = '3D 盲盒手办三视图概念稿', fetchImpl = fetch }) {
  const text = String(prompt || '').trim()
  if (!text) throw new Error('请输入想要先绘制的 3D 概念图描述')
  const provider = await resolveImageProvider(dshHome)
  if (!provider.apiKey) {
    throw new Error('尚未配置生图模型 API Key，请点击「生图设置」填写OpenAI 兼容 Key')
  }
  const endpoint = provider.baseUrl.endsWith('/v1')
    ? `${provider.baseUrl}/images/generations`
    : `${provider.baseUrl}/v1/images/generations`

  const fullPrompt = `${style}：${text}。正面与侧面3D角色/物体设计参考图，纯色干净背景，清晰立体结构与鲜明材质配色，无文字水印，方便后续3D建模还原。`
  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${provider.apiKey}`, 'User-Agent': DEFAULT_UA },
    body: JSON.stringify({ model: provider.model, prompt: fullPrompt, size: '1024x1024', n: 1 }),
    signal: AbortSignal.timeout(120_000),
  })
  const rawText = await res.text()
  if (!res.ok) throw new Error(`生图请求失败（HTTP ${res.status}）：${rawText.slice(0, 200)}`)
  const parsed = JSON.parse(rawText || '{}')
  const item = parsed?.data?.[0]
  if (!item) throw new Error('生图接口未返回有效图片')

  let buffer
  if (item.b64_json) {
    buffer = Buffer.from(String(item.b64_json).replace(/^data:image\/\w+;base64,/, ''), 'base64')
  } else if (item.url) {
    const imgRes = await fetchImpl(item.url, { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(60_000) })
    if (!imgRes.ok) throw new Error(`下载概念图失败（HTTP ${imgRes.status}）`)
    buffer = Buffer.from(await imgRes.arrayBuffer())
  } else {
    throw new Error('生图响应缺少 b64_json 或 url')
  }

  const imagesDir = path.join(dshHome, 'dsh-3dmaker', 'concepts')
  await mkdir(imagesDir, { recursive: true })
  const filename = `c3d_${Date.now()}_${randomBytes(3).toString('hex')}.png`
  await writeFile(path.join(imagesDir, filename), buffer)
  return {
    filename,
    previewUrl: `/api/dsh-3dmaker/concept-image?file=${encodeURIComponent(filename)}`,
    dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
    model: provider.model,
    label: text.slice(0, 16),
  }
}

function parseDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
  if (!m) return null
  return { mimeType: m[1], data: m[2] }
}

export const BUILTIN_SCENE_TEMPLATES = {
  robot: {
    title: 'Q版赛博小机器人',
    summary: '已生成 Q 版赛博小机器人（含圆角机身、发光双眼、天线、双臂、底座），可继续对话修改部件或切换材质/着色器。',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#38bdf8', metallic: 0.72, roughness: 0.28 },
    parts: [
      { id: 'torso', name: '机身', shape: 'box', pos: [0, -0.05, 0], scale: [0.68, 0.78, 0.52], rot: [0, 0, 0], color: '#3b82f6' },
      { id: 'chest', name: '胸口核心', shape: 'torus', pos: [0, 0.05, 0.42], scale: [0.22, 0.22, 0.14], rot: [1.57, 0, 0], color: '#22d3ee' },
      { id: 'head', name: '头部', shape: 'box', pos: [0, 0.74, 0], scale: [0.58, 0.46, 0.48], rot: [0, 0, 0], color: '#e2e8f0' },
      { id: 'visor', name: '面罩', shape: 'box', pos: [0, 0.74, 0.32], scale: [0.44, 0.22, 0.16], rot: [0, 0, 0], color: '#0f172a' },
      { id: 'eye_l', name: '左眼', shape: 'sphere', pos: [-0.16, 0.75, 0.46], scale: [0.08, 0.08, 0.06], rot: [0, 0, 0], color: '#38bdf8' },
      { id: 'eye_r', name: '右眼', shape: 'sphere', pos: [0.16, 0.75, 0.46], scale: [0.08, 0.08, 0.06], rot: [0, 0, 0], color: '#38bdf8' },
      { id: 'antenna_s', name: '天线杆', shape: 'cylinder', pos: [0, 1.18, 0], scale: [0.05, 0.28, 0.05], rot: [0, 0, 0], color: '#94a3b8' },
      { id: 'antenna_b', name: '天线球', shape: 'sphere', pos: [0, 1.38, 0], scale: [0.11, 0.11, 0.11], rot: [0, 0, 0], color: '#facc15' },
      { id: 'arm_l', name: '左臂', shape: 'capsule', pos: [-0.78, 0.02, 0], scale: [0.18, 0.48, 0.18], rot: [0, 0, 0.22], color: '#60a5fa' },
      { id: 'arm_r', name: '右臂', shape: 'capsule', pos: [0.78, 0.02, 0], scale: [0.18, 0.48, 0.18], rot: [0, 0, -0.22], color: '#60a5fa' },
      { id: 'leg_l', name: '左腿', shape: 'capsule', pos: [-0.26, -0.82, 0], scale: [0.2, 0.42, 0.2], rot: [0, 0, 0], color: '#1e3a8a' },
      { id: 'leg_r', name: '右腿', shape: 'capsule', pos: [0.26, -0.82, 0], scale: [0.2, 0.42, 0.2], rot: [0, 0, 0], color: '#1e3a8a' },
    ],
  },
  cat: {
    title: 'Q版卡通小猫',
    summary: '已生成 Q 版卡通小猫（圆润头部、双耳、腮红、项圈铃铛、身体与尾巴），你可以继续对话调整或切到雕刻模式精修！',
    shaderId: 'toon',
    material: { baseColor: '#ffffff', rimColor: '#fef08a', metallic: 0.05, roughness: 0.55 },
    parts: [
      { id: 'body', name: '身体', shape: 'sphere', pos: [0, -0.35, 0], scale: [0.68, 0.72, 0.62], rot: [0, 0, 0], color: '#fef3c7' },
      { id: 'head', name: '头部', shape: 'sphere', pos: [0, 0.52, 0.05], scale: [0.66, 0.58, 0.6], rot: [0, 0, 0], color: '#fef3c7' },
      { id: 'ear_l', name: '左耳', shape: 'cone', pos: [-0.38, 1.05, 0.02], scale: [0.24, 0.34, 0.2], rot: [0, 0, 0.32], color: '#fb923c' },
      { id: 'ear_r', name: '右耳', shape: 'cone', pos: [0.38, 1.05, 0.02], scale: [0.24, 0.34, 0.2], rot: [0, 0, -0.32], color: '#fb923c' },
      { id: 'eye_l', name: '左眼', shape: 'sphere', pos: [-0.22, 0.56, 0.56], scale: [0.09, 0.11, 0.06], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'eye_r', name: '右眼', shape: 'sphere', pos: [0.22, 0.56, 0.56], scale: [0.09, 0.11, 0.06], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'nose', name: '鼻子', shape: 'sphere', pos: [0, 0.44, 0.62], scale: [0.07, 0.05, 0.05], rot: [0, 0, 0], color: '#fb7185' },
      { id: 'collar', name: '项圈', shape: 'torus', pos: [0, 0.08, 0.02], scale: [0.46, 0.46, 0.25], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'bell', name: '铃铛', shape: 'sphere', pos: [0, 0.02, 0.48], scale: [0.11, 0.11, 0.11], rot: [0, 0, 0], color: '#facc15' },
      { id: 'tail', name: '尾巴', shape: 'capsule', pos: [0.42, -0.45, -0.52], scale: [0.14, 0.48, 0.14], rot: [0.4, 0, -0.5], color: '#fb923c' },
    ],
  },
  island: {
    title: '赛博浮空水晶岛',
    summary: '已生成赛博浮空水晶岛（倒锥浮岛、发光水晶塔、能量光环），已匹配赛博霓虹光影。',
    shaderId: 'hologram',
    material: { baseColor: '#0284c7', rimColor: '#22d3ee', metallic: 0.6, roughness: 0.2 },
    parts: [
      { id: 'base', name: '浮岛岩体', shape: 'cone', pos: [0, -0.55, 0], scale: [1.05, 0.95, 1.05], rot: [3.14, 0, 0], color: '#334155' },
      { id: 'deck', name: '岛面平台', shape: 'cylinder', pos: [0, -0.02, 0], scale: [1.08, 0.16, 1.08], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'crystal_main', name: '主水晶', shape: 'cone', pos: [0, 0.62, 0], scale: [0.34, 0.95, 0.34], rot: [0, 0.4, 0], color: '#38bdf8' },
      { id: 'crystal_l', name: '左侧水晶', shape: 'cone', pos: [-0.46, 0.35, 0.18], scale: [0.2, 0.56, 0.2], rot: [0.15, 0, 0.28], color: '#a855f7' },
      { id: 'crystal_r', name: '右侧水晶', shape: 'cone', pos: [0.44, 0.3, -0.22], scale: [0.18, 0.48, 0.18], rot: [-0.15, 0, -0.24], color: '#22d3ee' },
      { id: 'ring', name: '能量光环', shape: 'torus', pos: [0, 0.55, 0], scale: [0.85, 0.85, 0.2], rot: [0.35, 0.2, 0], color: '#f472b6' },
    ],
  },
}

function buildFallbackCommand({ mode, prompt, currentScene }) {
  const text = String(prompt || '').trim()
  const lower = text.toLowerCase()

  // Material / Shader quick intent detection
  const matPatch = {}
  let shaderId = null
  if (/黄金|金色|gold/i.test(text)) {
    shaderId = 'pbr'
    Object.assign(matPatch, { baseColor: '#f5b942', rimColor: '#ffe8a3', metallic: 0.92, roughness: 0.22 })
  } else if (/铬|银色|金属|chrome|metal/i.test(text)) {
    shaderId = 'pbr'
    Object.assign(matPatch, { baseColor: '#dce6f2', rimColor: '#7dd3fc', metallic: 0.95, roughness: 0.14 })
  } else if (/玉|翡翠|jade/i.test(text)) {
    shaderId = 'pbr'
    Object.assign(matPatch, { baseColor: '#10b981', rimColor: '#a7f3d0', metallic: 0.18, roughness: 0.22 })
  } else if (/全息|赛博|霓虹|hologram|cyber/i.test(text)) {
    shaderId = 'hologram'
    Object.assign(matPatch, { baseColor: '#0284c7', rimColor: '#22d3ee', metallic: 0.5, roughness: 0.2 })
  } else if (/卡通|二次元|toon|cel/i.test(text)) {
    shaderId = 'toon'
    Object.assign(matPatch, { baseColor: '#fb7185', rimColor: '#fef08a', metallic: 0.0, roughness: 0.6 })
  } else if (/熔岩|火焰|lava/i.test(text)) {
    shaderId = 'lava'
    Object.assign(matPatch, { baseColor: '#ea580c', rimColor: '#facc15', metallic: 0.2, roughness: 0.4 })
  } else if (/红泥|粘土|clay/i.test(text)) {
    shaderId = 'clay'
    Object.assign(matPatch, { baseColor: '#c95b42', rimColor: '#ff9e7d', metallic: 0.05, roughness: 0.72 })
  }

  if (mode === 'sculpt') {
    const sculptOps = []
    if (/猫耳|耳朵|尖角|角/i.test(text)) {
      sculptOps.push(
        { brush: 'draw', hitPoint: [0.42, 0.85, 0.05], hitNormal: [0.3, 1, 0], radius: 0.35, strength: 0.28, symmetryX: true, repeats: 3 },
      )
    } else if (/拉高|变高|拉长/i.test(text)) {
      sculptOps.push(
        { brush: 'grab', hitPoint: [0, 0.9, 0], grabDelta: [0, 0.32, 0], radius: 0.95, strength: 0.12, symmetryX: false, repeats: 2 },
      )
    } else if (/平滑|圆润|smooth/i.test(text)) {
      sculptOps.push(
        { brush: 'smooth', hitPoint: [0, 0, 0], hitNormal: [0, 1, 0], radius: 1.5, strength: 0.12, symmetryX: false, repeats: 4 },
      )
    } else if (/凹|眼窝|眼睛|洞/i.test(text)) {
      sculptOps.push(
        { brush: 'carve', hitPoint: [0.34, 0.22, 0.88], hitNormal: [0.2, 0.1, 1], radius: 0.28, strength: 0.12, symmetryX: true, repeats: 2 },
      )
    } else if (!shaderId) {
      sculptOps.push(
        { brush: 'inflate', hitPoint: [0, 0.4, 0.85], hitNormal: [0, 0.3, 1], radius: 0.45, strength: 0.12, symmetryX: true, repeats: 2 },
      )
    }
    return {
      source: 'local-fallback',
      reply: `已在雕刻模式执行修改：${text}${shaderId ? `（并切换着色器为 ${shaderId}）` : ''}`,
      shaderId,
      material: Object.keys(matPatch).length ? matPatch : null,
      sculptOps,
    }
  }

  // Create mode fallback
  if (/猫|招财|cat|萌宠/i.test(lower)) {
    return { source: 'template:cat', reply: BUILTIN_SCENE_TEMPLATES.cat.summary, scene: BUILTIN_SCENE_TEMPLATES.cat, shaderId: shaderId || BUILTIN_SCENE_TEMPLATES.cat.shaderId, material: Object.keys(matPatch).length ? matPatch : BUILTIN_SCENE_TEMPLATES.cat.material }
  }
  if (/岛|水晶|塔|赛博|island|tower/i.test(lower)) {
    return { source: 'template:island', reply: BUILTIN_SCENE_TEMPLATES.island.summary, scene: BUILTIN_SCENE_TEMPLATES.island, shaderId: shaderId || BUILTIN_SCENE_TEMPLATES.island.shaderId, material: Object.keys(matPatch).length ? matPatch : BUILTIN_SCENE_TEMPLATES.island.material }
  }
  if (currentScene?.parts?.length && (shaderId || /加|皇冠|光环|底座|放大|变大/i.test(text))) {
    const nextParts = JSON.parse(JSON.stringify(currentScene.parts))
    if (/皇冠|王冠|crown/i.test(text)) {
      nextParts.push({ id: `crown_${Date.now()}`, name: '皇冠', shape: 'torus', pos: [0, 1.12, 0], scale: [0.36, 0.36, 0.16], rot: [0, 0, 0], color: '#facc15' })
    } else if (/光环|ring|halo/i.test(text)) {
      nextParts.push({ id: `halo_${Date.now()}`, name: '光环', shape: 'torus', pos: [0, 1.25, 0], scale: [0.55, 0.55, 0.14], rot: [0.2, 0, 0], color: '#22d3ee' })
    } else if (/底座|台子|base/i.test(text)) {
      nextParts.push({ id: `base_${Date.now()}`, name: '展示底座', shape: 'cylinder', pos: [0, -1.08, 0], scale: [0.95, 0.16, 0.95], rot: [0, 0, 0], color: '#334155' })
    }
    return {
      source: 'local-modify',
      reply: `已根据你的要求更新当前 3D 作品：${text}`,
      scene: { ...currentScene, parts: nextParts },
      shaderId,
      material: Object.keys(matPatch).length ? matPatch : null,
    }
  }
  return {
    source: 'template:robot',
    reply: BUILTIN_SCENE_TEMPLATES.robot.summary,
    scene: BUILTIN_SCENE_TEMPLATES.robot,
    shaderId: shaderId || BUILTIN_SCENE_TEMPLATES.robot.shaderId,
    material: Object.keys(matPatch).length ? matPatch : BUILTIN_SCENE_TEMPLATES.robot.material,
  }
}

export async function runAi3dEdit({ ctx, mode = 'create', prompt, currentScene = null, history = [], images = [] }) {
  const refImages = Array.isArray(images) ? images.slice(0, 4) : []
  const text = String(prompt || '').trim() || (refImages.length > 0 ? '请根据我提供的参考图，还原它的整体造型、部件比例、颜色与材质，生成对应的 3D 模型' : '')
  if (!text) throw new Error('请输入 3D 创作/修改指令，或上传至少一张参考图')

  const llm = ctx?.get?.('llm')
  if (llm && typeof llm.listProviders === 'function' && typeof llm.stream === 'function') {
    try {
      const providers = await llm.listProviders()
      let chosen = null
      for (const p of Array.isArray(providers) ? providers : []) {
        const models = await llm.listModels?.(p.id).catch(() => [])
        if (Array.isArray(models) && models.length > 0) {
          chosen = { provider: p.id, model: models[0].id }
          break
        }
      }
      if (chosen) {
        const sysPrompt = mode === 'create'
          ? [
            '你是 3D 建模与着色器引擎 AI。请严格只输出一个合法 JSON 对象（不要 Markdown 代码块、不要多余说明），格式如下：',
            '{',
            '  "reply": "一句话中文说明做了什么创作或修改",',
            '  "shaderId": "pbr" | "clay" | "toon" | "hologram" | "normal" | "lava" | "custom" | null,',
            '  "material": { "baseColor": "#hex", "rimColor": "#hex", "metallic": 0~1, "roughness": 0.05~1 } | null,',
            '  "customFrag": "可选：仅当 shaderId 为 custom 时提供 WebGL1 GLSL 片元着色器代码",',
            '  "scene": {',
            '    "title": "作品名称",',
            '    "parts": [',
            '      { "id": "p1", "name": "部件名", "shape": "sphere|box|cylinder|cone|torus|capsule", "pos": [x,y,z], "scale": [sx,sy,sz], "rot": [rx,ry,rz], "color": "#hex" }',
            '    ]',
            '  }',
            '}',
            '规则：坐标范围建议在 [-1.2, 1.2]，使用 8~22 个部件精心拼搭出立体、辨识度高、配色协调的 3D 造型；若附带了参考图（可能含正/侧/背多视角），请仔细观察图片中的主体轮廓、头身比、配件、配色和材质质感并高度还原；若是在现有 scene 上做局部修改，请保留未提及的部件。',
          ].join('\n')
          : [
            '你是 3D 雕刻与着色器引擎 AI。当前处于自由雕刻模式，请严格只输出一个合法 JSON 对象（不要 Markdown 代码块）：',
            '{',
            '  "reply": "一句话中文说明执行的雕刻/材质/着色器修改",',
            '  "shaderId": "pbr" | "clay" | "toon" | "hologram" | "normal" | "lava" | "custom" | null,',
            '  "material": { "baseColor": "#hex", "rimColor": "#hex", "metallic": 0~1, "roughness": 0.05~1 } | null,',
            '  "customFrag": "可选：仅当 shaderId 为 custom 时提供完整 WebGL1 GLSL 片元着色器代码（可用 vNormal, vWorldPos, vColor, uBaseColor, uRimColor, uLightDir, uCamPos, uMetallic, uRoughness, uTime）",',
            '  "sculptOps": [',
            '    { "brush": "draw|carve|inflate|smooth|grab|pinch|paint", "hitPoint": [x,y,z], "hitNormal": [nx,ny,nz], "grabDelta": [dx,dy,dz], "radius": 0.35, "strength": 0.08, "symmetryX": true, "paintColor": "#hex", "repeats": 2 }',
            '  ]',
            '}',
            '坐标在半径约 1.0 的球体表面附近。如果用户附带了参考图，请结合参考图的造型特征与配色生成对应的雕刻笔刷指令与材质。',
          ].join('\n')

        const userMsg = [
          currentScene ? `当前场景 JSON：${JSON.stringify(currentScene).slice(0, 2600)}` : '',
          history.length ? `最近对话：${history.slice(-4).map(h => `${h.role}: ${h.text}`).join(' | ')}` : '',
          refImages.length > 0 ? `用户附带了 ${refImages.length} 张参考图（${refImages.map((im, i) => `图${i + 1}:${im.label || '参考图'}`).join('，')}）。请结合图片视觉细节生成/修改 3D 模型。` : '',
          `用户指令：${text}`,
        ].filter(Boolean).join('\n\n')

        const contentBlocks = [{ type: 'text', text: `${sysPrompt}\n\n${userMsg}` }]
        for (const img of refImages) {
          const parsedImg = parseDataUrl(img?.dataUrl || img)
          if (parsedImg) {
            contentBlocks.push({ type: 'image', data: parsedImg.data, mimeType: parsedImg.mimeType })
          }
        }

        const stream = llm.stream({
          provider: chosen.provider,
          model: chosen.model,
          messages: [
            { role: 'user', content: contentBlocks },
          ],
        })
        let out = ''
        for await (const ev of stream) {
          if (ev?.type === 'text-delta' && ev.delta) out += ev.delta
          else if (ev?.type === 'text' && ev.text) out += ev.text
        }
        const match = out.match(/\{[\s\S]*\}/)
        if (match) {
          const parsed = JSON.parse(match[0])
          if (parsed && (parsed.scene?.parts || parsed.sculptOps || parsed.shaderId || parsed.material || parsed.customFrag)) {
            return {
              source: `dsh-llm:${chosen.provider}/${chosen.model}${refImages.length ? `+${refImages.length}img` : ''}`,
              reply: String(parsed.reply || '已按指令更新 3D 模型'),
              scene: parsed.scene || null,
              sculptOps: Array.isArray(parsed.sculptOps) ? parsed.sculptOps : [],
              shaderId: parsed.shaderId || null,
              material: parsed.material || null,
              customFrag: parsed.customFrag || '',
            }
          }
        }
      }
    } catch {
      // Fall through to deterministic fallback
    }
  }

  return buildFallbackCommand({ mode, prompt: text, currentScene })
}
