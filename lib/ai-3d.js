/**
 * AI Chat-to-3D Scene, Multimodal Image-to-3D & Concept Image Generator for dsh-plugin-3dmaker.
 * Uses DSH host `llm` service (with proper default model resolution & text-delta.text streaming)
 * and OpenAI-compatible image generation.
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
    throw new Error('尚未配置生图模型 API Key，请点击「生图设置」填写 OpenAI 兼容 Key')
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
    id: 'robot',
    icon: '🤖',
    title: 'Q版赛博小机器人',
    summary: '已加载 Q 版赛博小机器人（圆角机身、发光双眼、天线、双臂与胸口核心），可直接对话修改或点击左侧部件微调。',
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
    id: 'cat',
    icon: '🐱',
    title: 'Q版卡通招财猫',
    summary: '已加载 Q 版卡通招财猫（圆润头部、双耳、腮红、项圈铃铛、招财爪与尾巴），可继续对话修改配色或配件！',
    shaderId: 'toon',
    material: { baseColor: '#ffffff', rimColor: '#fef08a', metallic: 0.05, roughness: 0.55 },
    parts: [
      { id: 'body', name: '身体', shape: 'sphere', pos: [0, -0.35, 0], scale: [0.68, 0.72, 0.62], rot: [0, 0, 0], color: '#fef3c7' },
      { id: 'belly', name: '肚皮', shape: 'sphere', pos: [0, -0.36, 0.36], scale: [0.44, 0.46, 0.3], rot: [0, 0, 0], color: '#ffffff' },
      { id: 'head', name: '头部', shape: 'sphere', pos: [0, 0.52, 0.05], scale: [0.66, 0.58, 0.6], rot: [0, 0, 0], color: '#fef3c7' },
      { id: 'ear_l', name: '左耳', shape: 'cone', pos: [-0.38, 1.05, 0.02], scale: [0.24, 0.34, 0.2], rot: [0, 0, 0.32], color: '#fb923c' },
      { id: 'ear_r', name: '右耳', shape: 'cone', pos: [0.38, 1.05, 0.02], scale: [0.24, 0.34, 0.2], rot: [0, 0, -0.32], color: '#fb923c' },
      { id: 'eye_l', name: '左眼', shape: 'sphere', pos: [-0.22, 0.56, 0.56], scale: [0.09, 0.11, 0.06], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'eye_r', name: '右眼', shape: 'sphere', pos: [0.22, 0.56, 0.56], scale: [0.09, 0.11, 0.06], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'nose', name: '鼻子', shape: 'sphere', pos: [0, 0.44, 0.62], scale: [0.07, 0.05, 0.05], rot: [0, 0, 0], color: '#fb7185' },
      { id: 'collar', name: '项圈', shape: 'torus', pos: [0, 0.08, 0.02], scale: [0.46, 0.46, 0.25], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'bell', name: '金铃铛', shape: 'sphere', pos: [0, 0.02, 0.48], scale: [0.11, 0.11, 0.11], rot: [0, 0, 0], color: '#facc15' },
      { id: 'paw_r', name: '招财右爪', shape: 'capsule', pos: [0.64, 0.05, 0.24], scale: [0.16, 0.34, 0.16], rot: [-0.4, 0, -0.35], color: '#fef3c7' },
      { id: 'paw_l', name: '左爪', shape: 'capsule', pos: [-0.58, -0.25, 0.26], scale: [0.15, 0.28, 0.15], rot: [-0.5, 0, 0.2], color: '#fef3c7' },
      { id: 'tail', name: '尾巴', shape: 'capsule', pos: [0.42, -0.45, -0.52], scale: [0.14, 0.48, 0.14], rot: [0.4, 0, -0.5], color: '#fb923c' },
    ],
  },
  rocket: {
    id: 'rocket',
    icon: '🚀',
    title: '星际探索火箭',
    summary: '已加载星际探索火箭（流线箭体、整流罩、舷窗、三翼尾舵与双助推器），可继续对话涂装或改装！',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#38bdf8', metallic: 0.65, roughness: 0.25 },
    parts: [
      { id: 'nose', name: '整流罩', shape: 'cone', pos: [0, 1.05, 0], scale: [0.46, 0.56, 0.46], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'body', name: '主箭体', shape: 'cylinder', pos: [0, 0.12, 0], scale: [0.48, 0.78, 0.48], rot: [0, 0, 0], color: '#f8fafc' },
      { id: 'stripe', name: '赤道环', shape: 'torus', pos: [0, 0.52, 0], scale: [0.45, 0.45, 0.24], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'window_rim', name: '舷窗框', shape: 'torus', pos: [0, 0.22, 0.36], scale: [0.18, 0.18, 0.14], rot: [1.57, 0, 0], color: '#94a3b8' },
      { id: 'window', name: '观察舷窗', shape: 'sphere', pos: [0, 0.22, 0.36], scale: [0.14, 0.14, 0.08], rot: [0, 0, 0], color: '#38bdf8' },
      { id: 'boost_l', name: '左助推器', shape: 'capsule', pos: [-0.55, -0.32, 0], scale: [0.18, 0.52, 0.18], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'boost_r', name: '右助推器', shape: 'capsule', pos: [0.55, -0.32, 0], scale: [0.18, 0.52, 0.18], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'fin_l', name: '左尾翼', shape: 'box', pos: [-0.62, -0.68, 0], scale: [0.28, 0.38, 0.08], rot: [0, 0, 0.35], color: '#ef4444' },
      { id: 'fin_r', name: '右尾翼', shape: 'box', pos: [0.62, -0.68, 0], scale: [0.28, 0.38, 0.08], rot: [0, 0, -0.35], color: '#ef4444' },
      { id: 'nozzle', name: '主喷口', shape: 'cone', pos: [0, -0.64, 0], scale: [0.34, 0.26, 0.34], rot: [0, 0, 0], color: '#334155' },
      { id: 'flame', name: '离子尾焰', shape: 'cone', pos: [0, -1.06, 0], scale: [0.26, 0.42, 0.26], rot: [3.14, 0, 0], color: '#f97316' },
    ],
  },
  island: {
    id: 'island',
    icon: '💎',
    title: '赛博浮空水晶岛',
    summary: '已加载赛博浮空水晶岛（倒锥浮岛、发光水晶簇、能量光环），已匹配赛博霓虹光影。',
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
  castle: {
    id: 'castle',
    icon: '🏰',
    title: '奇幻魔法城堡',
    summary: '已加载奇幻魔法城堡（主殿、四座尖顶哨塔、城门与底座），可继续对话添砖加瓦或切换风格。',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#fde68a', metallic: 0.12, roughness: 0.65 },
    parts: [
      { id: 'ground', name: '城堡石基', shape: 'cylinder', pos: [0, -0.78, 0], scale: [1.32, 0.18, 1.32], rot: [0, 0, 0], color: '#475569' },
      { id: 'keep', name: '中央主殿', shape: 'box', pos: [0, -0.1, 0], scale: [0.76, 0.72, 0.72], rot: [0, 0, 0], color: '#e2e8f0' },
      { id: 'keep_spire', name: '主殿尖顶', shape: 'cone', pos: [0, 0.92, 0], scale: [0.44, 0.58, 0.44], rot: [0, 0, 0], color: '#3b82f6' },
      { id: 'keep_tower', name: '中央主塔', shape: 'cylinder', pos: [0, 0.42, 0], scale: [0.38, 0.48, 0.38], rot: [0, 0, 0], color: '#f1f5f9' },
      { id: 't_fl', name: '前左塔楼', shape: 'cylinder', pos: [-0.72, -0.08, 0.65], scale: [0.24, 0.68, 0.24], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'r_fl', name: '前左塔顶', shape: 'cone', pos: [-0.72, 0.64, 0.65], scale: [0.28, 0.36, 0.28], rot: [0, 0, 0], color: '#6366f1' },
      { id: 't_fr', name: '前右塔楼', shape: 'cylinder', pos: [0.72, -0.08, 0.65], scale: [0.24, 0.68, 0.24], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'r_fr', name: '前右塔顶', shape: 'cone', pos: [0.72, 0.64, 0.65], scale: [0.28, 0.36, 0.28], rot: [0, 0, 0], color: '#6366f1' },
      { id: 't_bl', name: '后左塔楼', shape: 'cylinder', pos: [-0.72, 0.05, -0.65], scale: [0.24, 0.8, 0.24], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'r_bl', name: '后左塔顶', shape: 'cone', pos: [-0.72, 0.86, -0.65], scale: [0.28, 0.36, 0.28], rot: [0, 0, 0], color: '#2563eb' },
      { id: 't_br', name: '后右塔楼', shape: 'cylinder', pos: [0.72, 0.05, -0.65], scale: [0.24, 0.8, 0.24], rot: [0, 0, 0], color: '#cbd5e1' },
      { id: 'r_br', name: '后右塔顶', shape: 'cone', pos: [0.72, 0.86, -0.65], scale: [0.28, 0.36, 0.28], rot: [0, 0, 0], color: '#2563eb' },
      { id: 'gate', name: '城堡大门', shape: 'box', pos: [0, -0.44, 0.62], scale: [0.3, 0.36, 0.14], rot: [0, 0, 0], color: '#92400e' },
    ],
  },
  car: {
    id: 'car',
    icon: '🏎️',
    title: '未来赛博跑车',
    summary: '已加载未来赛博跑车（低趴流线车身、座舱玻璃、尾翼、四轮毂与贯穿车灯），支持对话改装配色或加配件！',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#f43f5e', metallic: 0.86, roughness: 0.18 },
    parts: [
      { id: 'chassis', name: '流线车身', shape: 'box', pos: [0, -0.15, 0], scale: [0.72, 0.26, 1.38], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'hood', name: '前引擎盖', shape: 'box', pos: [0, -0.06, 0.62], scale: [0.64, 0.18, 0.58], rot: [0.12, 0, 0], color: '#dc2626' },
      { id: 'cabin', name: '流线座舱', shape: 'sphere', pos: [0, 0.14, -0.08], scale: [0.54, 0.32, 0.72], rot: [0, 0, 0], color: '#0f172a' },
      { id: 'spoiler_l', name: '尾翼左柱', shape: 'box', pos: [-0.42, 0.18, -1.04], scale: [0.06, 0.24, 0.12], rot: [-0.2, 0, 0], color: '#1e293b' },
      { id: 'spoiler_r', name: '尾翼右柱', shape: 'box', pos: [0.42, 0.18, -1.04], scale: [0.06, 0.24, 0.12], rot: [-0.2, 0, 0], color: '#1e293b' },
      { id: 'spoiler', name: '竞速大尾翼', shape: 'box', pos: [0, 0.34, -1.1], scale: [0.74, 0.05, 0.22], rot: [0.08, 0, 0], color: '#1e293b' },
      { id: 'w_fl', name: '前左轮', shape: 'torus', pos: [-0.66, -0.34, 0.72], scale: [0.24, 0.24, 0.28], rot: [0, 0, 1.57], color: '#0f172a' },
      { id: 'w_fr', name: '前右轮', shape: 'torus', pos: [0.66, -0.34, 0.72], scale: [0.24, 0.24, 0.28], rot: [0, 0, 1.57], color: '#0f172a' },
      { id: 'w_bl', name: '后左轮', shape: 'torus', pos: [-0.68, -0.34, -0.72], scale: [0.27, 0.27, 0.32], rot: [0, 0, 1.57], color: '#0f172a' },
      { id: 'w_br', name: '后右轮', shape: 'torus', pos: [0.68, -0.34, -0.72], scale: [0.27, 0.27, 0.32], rot: [0, 0, 1.57], color: '#0f172a' },
      { id: 'headlight', name: '贯穿前灯', shape: 'box', pos: [0, -0.1, 1.18], scale: [0.58, 0.06, 0.06], rot: [0, 0, 0], color: '#38bdf8' },
      { id: 'taillight', name: '贯穿尾灯', shape: 'box', pos: [0, -0.08, -1.18], scale: [0.62, 0.06, 0.06], rot: [0, 0, 0], color: '#fb7185' },
    ],
  },
  dragon: {
    id: 'dragon',
    icon: '🐉',
    title: 'Q版萌系小飞龙',
    summary: '已加载 Q 版萌系小飞龙（龙头双角、展开双翼、金色肚皮与长尾），可继续对话修改龙翼或配色。',
    shaderId: 'toon',
    material: { baseColor: '#ffffff', rimColor: '#a7f3d0', metallic: 0.1, roughness: 0.45 },
    parts: [
      { id: 'body', name: '龙身', shape: 'sphere', pos: [0, -0.25, 0], scale: [0.58, 0.66, 0.56], rot: [0, 0, 0], color: '#10b981' },
      { id: 'belly', name: '淡金龙腹', shape: 'sphere', pos: [0, -0.26, 0.34], scale: [0.38, 0.46, 0.26], rot: [0, 0, 0], color: '#fde68a' },
      { id: 'head', name: '龙头', shape: 'sphere', pos: [0, 0.58, 0.14], scale: [0.52, 0.46, 0.54], rot: [0, 0, 0], color: '#10b981' },
      { id: 'snout', name: '龙吻', shape: 'box', pos: [0, 0.46, 0.58], scale: [0.3, 0.22, 0.26], rot: [0, 0, 0], color: '#34d399' },
      { id: 'horn_l', name: '左龙角', shape: 'cone', pos: [-0.26, 1.06, -0.02], scale: [0.13, 0.34, 0.13], rot: [-0.25, 0, 0.32], color: '#f59e0b' },
      { id: 'horn_r', name: '右龙角', shape: 'cone', pos: [0.26, 1.06, -0.02], scale: [0.13, 0.34, 0.13], rot: [-0.25, 0, -0.32], color: '#f59e0b' },
      { id: 'eye_l', name: '左眼', shape: 'sphere', pos: [-0.22, 0.64, 0.54], scale: [0.09, 0.1, 0.06], rot: [0, 0, 0], color: '#0f172a' },
      { id: 'eye_r', name: '右眼', shape: 'sphere', pos: [0.22, 0.64, 0.54], scale: [0.09, 0.1, 0.06], rot: [0, 0, 0], color: '#0f172a' },
      { id: 'wing_l', name: '左龙翼', shape: 'box', pos: [-0.82, 0.12, -0.26], scale: [0.54, 0.34, 0.06], rot: [0.15, -0.35, 0.38], color: '#059669' },
      { id: 'wing_r', name: '右龙翼', shape: 'box', pos: [0.82, 0.12, -0.26], scale: [0.54, 0.34, 0.06], rot: [0.15, 0.35, -0.38], color: '#059669' },
      { id: 'tail', name: '龙尾', shape: 'cone', pos: [0, -0.58, -0.78], scale: [0.24, 0.62, 0.24], rot: [-1.15, 0, 0], color: '#10b981' },
      { id: 'leg_l', name: '左脚', shape: 'capsule', pos: [-0.28, -0.84, 0.08], scale: [0.18, 0.26, 0.2], rot: [0, 0, 0], color: '#059669' },
      { id: 'leg_r', name: '右脚', shape: 'capsule', pos: [0.28, -0.84, 0.08], scale: [0.18, 0.26, 0.2], rot: [0, 0, 0], color: '#059669' },
    ],
  },
  mecha: {
    id: 'mecha',
    icon: '🦾',
    title: '重装机甲战士',
    summary: '已加载重装机甲战士（V字天线头盔、重装肩甲、能源盾牌与肩部光束炮），支持对话改装武装！',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#60a5fa', metallic: 0.85, roughness: 0.24 },
    parts: [
      { id: 'chest', name: '重装胸甲', shape: 'box', pos: [0, 0.18, 0], scale: [0.68, 0.56, 0.48], rot: [0, 0, 0], color: '#1d4ed8' },
      { id: 'waist', name: '腰部装甲', shape: 'box', pos: [0, -0.34, 0], scale: [0.52, 0.26, 0.42], rot: [0, 0, 0], color: '#f8fafc' },
      { id: 'head', name: '机甲头盔', shape: 'box', pos: [0, 0.78, 0], scale: [0.34, 0.32, 0.34], rot: [0, 0, 0], color: '#f8fafc' },
      { id: 'vfin_l', name: 'V字左天线', shape: 'box', pos: [-0.22, 0.98, 0.22], scale: [0.24, 0.05, 0.04], rot: [0, 0, -0.45], color: '#facc15' },
      { id: 'vfin_r', name: 'V字右天线', shape: 'box', pos: [0.22, 0.98, 0.22], scale: [0.24, 0.05, 0.04], rot: [0, 0, 0.45], color: '#facc15' },
      { id: 'sh_l', name: '左重肩甲', shape: 'box', pos: [-0.74, 0.44, 0], scale: [0.34, 0.32, 0.38], rot: [0, 0, 0.18], color: '#ef4444' },
      { id: 'sh_r', name: '右重肩甲', shape: 'box', pos: [0.74, 0.44, 0], scale: [0.34, 0.32, 0.38], rot: [0, 0, -0.18], color: '#ef4444' },
      { id: 'arm_l', name: '左机械臂', shape: 'cylinder', pos: [-0.78, -0.05, 0.05], scale: [0.16, 0.46, 0.16], rot: [0, 0, 0.08], color: '#cbd5e1' },
      { id: 'arm_r', name: '右机械臂', shape: 'cylinder', pos: [0.78, -0.05, 0.05], scale: [0.16, 0.46, 0.16], rot: [0, 0, -0.08], color: '#cbd5e1' },
      { id: 'shield', name: '能源盾牌', shape: 'box', pos: [-1.02, -0.05, 0.24], scale: [0.08, 0.62, 0.42], rot: [0, 0.25, 0], color: '#dc2626' },
      { id: 'cannon', name: '光束步枪', shape: 'cylinder', pos: [0.84, -0.1, 0.56], scale: [0.1, 0.56, 0.1], rot: [1.57, 0, 0], color: '#334155' },
      { id: 'leg_l', name: '左机甲腿', shape: 'box', pos: [-0.32, -0.84, 0], scale: [0.24, 0.56, 0.28], rot: [0, 0, 0], color: '#f8fafc' },
      { id: 'leg_r', name: '右机甲腿', shape: 'box', pos: [0.32, -0.84, 0], scale: [0.24, 0.56, 0.28], rot: [0, 0, 0], color: '#f8fafc' },
    ],
  },
  treehouse: {
    id: 'treehouse',
    icon: '🍄',
    title: '童话蘑菇树屋',
    summary: '已加载童话蘑菇树屋（圆润树干、红白波点蘑菇屋顶、拱门、圆窗与草地底座），可继续对话添加元素。',
    shaderId: 'toon',
    material: { baseColor: '#ffffff', rimColor: '#fde68a', metallic: 0.04, roughness: 0.65 },
    parts: [
      { id: 'grass', name: '草地底座', shape: 'cylinder', pos: [0, -0.84, 0], scale: [1.26, 0.16, 1.26], rot: [0, 0, 0], color: '#22c55e' },
      { id: 'trunk', name: '蘑菇屋身', shape: 'cylinder', pos: [0, -0.22, 0], scale: [0.64, 0.68, 0.64], rot: [0, 0, 0], color: '#fef3c7' },
      { id: 'cap', name: '蘑菇屋顶', shape: 'cone', pos: [0, 0.62, 0], scale: [1.18, 0.68, 1.18], rot: [0, 0, 0], color: '#ef4444' },
      { id: 'spot1', name: '屋顶白点1', shape: 'sphere', pos: [-0.46, 0.56, 0.46], scale: [0.16, 0.14, 0.14], rot: [0, 0, 0], color: '#ffffff' },
      { id: 'spot2', name: '屋顶白点2', shape: 'sphere', pos: [0.48, 0.48, 0.42], scale: [0.18, 0.15, 0.15], rot: [0, 0, 0], color: '#ffffff' },
      { id: 'spot3', name: '屋顶白点3', shape: 'sphere', pos: [0.05, 0.86, 0.28], scale: [0.13, 0.12, 0.12], rot: [0, 0, 0], color: '#ffffff' },
      { id: 'door', name: '木质大门', shape: 'box', pos: [0, -0.46, 0.52], scale: [0.26, 0.38, 0.12], rot: [0, 0, 0], color: '#92400e' },
      { id: 'win_l', name: '暖光圆窗', shape: 'sphere', pos: [-0.42, -0.14, 0.44], scale: [0.14, 0.14, 0.08], rot: [0, 0, 0], color: '#facc15' },
      { id: 'chimney', name: '小烟囱', shape: 'cylinder', pos: [0.44, 0.88, -0.2], scale: [0.14, 0.34, 0.14], rot: [0, 0, 0], color: '#78716c' },
    ],
  },
  sword: {
    id: 'sword',
    icon: '⚔️',
    title: '圣光传说巨剑',
    summary: '已加载圣光传说巨剑（双刃剑身、黄金护手、能量晶核与缠绕剑柄），推荐尝试切换拉丝黄金或熔岩着色器！',
    shaderId: 'pbr',
    material: { baseColor: '#ffffff', rimColor: '#38bdf8', metallic: 0.94, roughness: 0.16 },
    parts: [
      { id: 'blade', name: '巨剑剑身', shape: 'box', pos: [0, 0.36, 0], scale: [0.18, 0.96, 0.05], rot: [0, 0, 0], color: '#e2e8f0' },
      { id: 'tip', name: '剑尖', shape: 'cone', pos: [0, 1.38, 0], scale: [0.22, 0.34, 0.06], rot: [0, 0, 0], color: '#f8fafc' },
      { id: 'fuller', name: '圣光剑脊', shape: 'box', pos: [0, 0.34, 0], scale: [0.06, 0.78, 0.07], rot: [0, 0, 0], color: '#38bdf8' },
      { id: 'guard', name: '黄金护手', shape: 'box', pos: [0, -0.44, 0], scale: [0.64, 0.11, 0.14], rot: [0, 0, 0], color: '#f59e0b' },
      { id: 'gem', name: '护手晶核', shape: 'sphere', pos: [0, -0.44, 0], scale: [0.13, 0.13, 0.13], rot: [0, 0, 0], color: '#22d3ee' },
      { id: 'hilt', name: '剑柄', shape: 'cylinder', pos: [0, -0.84, 0], scale: [0.09, 0.38, 0.09], rot: [0, 0, 0], color: '#1e293b' },
      { id: 'pommel', name: '剑首宝石', shape: 'sphere', pos: [0, -1.16, 0], scale: [0.14, 0.14, 0.14], rot: [0, 0, 0], color: '#f59e0b' },
      { id: 'rune_ring', name: '悬浮符文环', shape: 'torus', pos: [0, 0.25, 0], scale: [0.46, 0.46, 0.08], rot: [0.35, 0, 0.2], color: '#38bdf8' },
    ],
  },
}

export function listTemplateSummaries() {
  return Object.values(BUILTIN_SCENE_TEMPLATES).map(t => ({
    id: t.id,
    icon: t.icon,
    title: t.title,
    shaderId: t.shaderId,
    partCount: t.parts.length,
  }))
}

function detectColorHex(text) {
  if (/红色|大红|赤红|火红|red/i.test(text)) return '#ef4444'
  if (/金色|黄金|土豪金|gold/i.test(text)) return '#f59e0b'
  if (/蓝色|天蓝|海蓝|blue/i.test(text)) return '#3b82f6'
  if (/青色|赛博蓝|霓虹蓝|cyan/i.test(text)) return '#22d3ee'
  if (/粉色|樱花粉|粉红|pink/i.test(text)) return '#f472b6'
  if (/紫色|紫罗兰|purple/i.test(text)) return '#a855f7'
  if (/绿色|翡翠|翠绿|green/i.test(text)) return '#10b981'
  if (/黄色|柠檬黄|yellow/i.test(text)) return '#facc15'
  if (/橙色|橘色|orange/i.test(text)) return '#f97316'
  if (/黑色|暗黑|黑金|black/i.test(text)) return '#1e293b'
  if (/白色|纯白|雪白|white/i.test(text)) return '#f8fafc'
  return null
}

function buildFallbackCommand({ mode, prompt, currentScene, llmError = '' }) {
  const text = String(prompt || '').trim()
  const lower = text.toLowerCase()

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

  const note = llmError ? `（宿主模型暂不可用，已使用本地规则引擎：${llmError.slice(0, 60)}）` : ''

  if (mode === 'sculpt') {
    const sculptOps = []
    if (/猫耳|耳朵|尖角|角/i.test(text)) {
      sculptOps.push({ brush: 'draw', hitPoint: [0.42, 0.85, 0.05], hitNormal: [0.3, 1, 0], radius: 0.35, strength: 0.28, symmetryX: true, repeats: 3 })
    } else if (/拉高|变高|拉长/i.test(text)) {
      sculptOps.push({ brush: 'grab', hitPoint: [0, 0.9, 0], grabDelta: [0, 0.32, 0], radius: 0.95, strength: 0.12, symmetryX: false, repeats: 2 })
    } else if (/平滑|圆润|smooth/i.test(text)) {
      sculptOps.push({ brush: 'smooth', hitPoint: [0, 0, 0], hitNormal: [0, 1, 0], radius: 1.5, strength: 0.12, symmetryX: false, repeats: 4 })
    } else if (/凹|眼窝|眼睛|洞/i.test(text)) {
      sculptOps.push({ brush: 'carve', hitPoint: [0.34, 0.22, 0.88], hitNormal: [0.2, 0.1, 1], radius: 0.28, strength: 0.12, symmetryX: true, repeats: 2 })
    } else if (!shaderId) {
      sculptOps.push({ brush: 'inflate', hitPoint: [0, 0.4, 0.85], hitNormal: [0, 0.3, 1], radius: 0.45, strength: 0.12, symmetryX: true, repeats: 2 })
    }
    return {
      source: 'local-fallback',
      reply: `已在雕刻模式执行修改：${text}${shaderId ? `（并切换着色器为 ${shaderId}）` : ''}${note}`,
      shaderId,
      material: Object.keys(matPatch).length ? matPatch : null,
      sculptOps,
    }
  }

  // Create mode: check if user is asking for one of the 9 rich templates directly
  const wantsNewTemplate = !/给当前|在这|模板上|加上|加个|增加|修改|改成|换成|变大|变小|放大|缩小/i.test(text)
  if (wantsNewTemplate) {
    const templateMatchers = [
      [/猫|招财|cat|萌宠/i, 'cat'],
      [/火箭|飞船|航天|rocket|spaceship/i, 'rocket'],
      [/岛|水晶|浮空|island|crystal/i, 'island'],
      [/城堡|古堡|宫殿|castle/i, 'castle'],
      [/跑车|汽车|赛车|car|vehicle/i, 'car'],
      [/龙|飞龙|恐龙|dragon/i, 'dragon'],
      [/机甲|高达|战士|mecha|gundam/i, 'mecha'],
      [/树屋|蘑菇|房子|小屋|house|mushroom/i, 'treehouse'],
      [/剑|武器|宝剑|sword/i, 'sword'],
      [/机器人|robot/i, 'robot'],
    ]
    for (const [re, key] of templateMatchers) {
      if (re.test(lower)) {
        const tpl = BUILTIN_SCENE_TEMPLATES[key]
        return {
          source: `template:${key}`,
          reply: `${tpl.summary}${note}`,
          scene: tpl,
          shaderId: shaderId || tpl.shaderId,
          material: Object.keys(matPatch).length ? matPatch : tpl.material,
        }
      }
    }
  }

  // Modify existing scene intelligently (add wings/crown/halo/base/hat/sword, recolor, scale)
  if (currentScene?.parts?.length) {
    const nextParts = JSON.parse(JSON.stringify(currentScene.parts))
    const actions = []
    const targetColor = detectColorHex(text)

    if (/翅膀|羽翼|wing/i.test(text)) {
      const c = targetColor || '#38bdf8'
      nextParts.push(
        { id: `wing_l_${Date.now()}`, name: '左翼', shape: 'box', pos: [-1.05, 0.22, -0.25], scale: [0.58, 0.36, 0.06], rot: [0.15, -0.35, 0.38], color: c },
        { id: `wing_r_${Date.now()}`, name: '右翼', shape: 'box', pos: [1.05, 0.22, -0.25], scale: [0.58, 0.36, 0.06], rot: [0.15, 0.35, -0.38], color: c },
      )
      actions.push('添加了一对对称翅膀')
    }
    if (/皇冠|王冠|crown/i.test(text)) {
      nextParts.push({ id: `crown_${Date.now()}`, name: '皇冠', shape: 'torus', pos: [0, 1.24, 0], scale: [0.36, 0.36, 0.16], rot: [0, 0, 0], color: '#facc15' })
      actions.push('戴上了金色皇冠')
    }
    if (/光环|ring|halo/i.test(text)) {
      nextParts.push({ id: `halo_${Date.now()}`, name: '光环', shape: 'torus', pos: [0, 1.38, 0], scale: [0.58, 0.58, 0.12], rot: [0.2, 0, 0], color: targetColor || '#22d3ee' })
      actions.push('添加了悬浮光环')
    }
    if (/底座|台子|展台|base/i.test(text)) {
      nextParts.push({ id: `base_${Date.now()}`, name: '展示底座', shape: 'cylinder', pos: [0, -1.12, 0], scale: [1.02, 0.16, 1.02], rot: [0, 0, 0], color: '#334155' })
      actions.push('增加了展示底座')
    }
    if (/帽子|巫师帽|尖帽|hat/i.test(text)) {
      nextParts.push(
        { id: `hat_brim_${Date.now()}`, name: '帽檐', shape: 'cylinder', pos: [0, 1.12, 0], scale: [0.68, 0.06, 0.68], rot: [0, 0, 0], color: targetColor || '#6366f1' },
        { id: `hat_top_${Date.now()}`, name: '帽顶', shape: 'cone', pos: [0, 1.48, 0], scale: [0.42, 0.52, 0.42], rot: [0, 0, 0.12], color: targetColor || '#4f46e5' },
      )
      actions.push('戴上了帽子')
    }
    if (/放大|变大/i.test(text)) {
      for (const p of nextParts) {
        p.pos = p.pos.map(v => Number((v * 1.18).toFixed(3)))
        p.scale = p.scale.map(v => Number((v * 1.18).toFixed(3)))
      }
      actions.push('整体放大 18%')
    } else if (/缩小|变小/i.test(text)) {
      for (const p of nextParts) {
        p.pos = p.pos.map(v => Number((v * 0.85).toFixed(3)))
        p.scale = p.scale.map(v => Number((v * 0.85).toFixed(3)))
      }
      actions.push('整体缩小 15%')
    }
    if (targetColor && actions.length === 0) {
      for (const p of nextParts.slice(0, Math.max(1, Math.ceil(nextParts.length * 0.6)))) {
        p.color = targetColor
      }
      actions.push(`主体换色为 ${targetColor}`)
    }
    if (actions.length > 0 || shaderId) {
      return {
        source: 'local-modify',
        reply: `已更新当前 3D 作品：${actions.join('、') || text}${shaderId ? `（着色器切换为 ${shaderId}）` : ''}${note}`,
        scene: { ...currentScene, parts: nextParts },
        shaderId,
        material: Object.keys(matPatch).length ? matPatch : null,
      }
    }
  }

  return {
    source: 'template:robot',
    reply: `${BUILTIN_SCENE_TEMPLATES.robot.summary}${note}`,
    scene: BUILTIN_SCENE_TEMPLATES.robot,
    shaderId: shaderId || BUILTIN_SCENE_TEMPLATES.robot.shaderId,
    material: Object.keys(matPatch).length ? matPatch : BUILTIN_SCENE_TEMPLATES.robot.material,
  }
}

async function resolveDshDefaultModel(ctx) {
  let provider = ''
  let model = ''
  try {
    const adm = ctx?.get?.('agentDefaultModel')
    const current = typeof adm?.currentSelection === 'function' ? await adm.currentSelection() : null
    if (current?.provider && current?.model) {
      provider = String(current.provider)
      model = String(current.model)
    }
  } catch {}
  if (!provider || !model) {
    try {
      const dm = ctx?.get?.('defaultModel')
      const resolved = typeof dm?.get === 'function'
        ? await dm.get()
        : (typeof dm?.resolve === 'function' ? await dm.resolve() : null)
      if (resolved?.provider && resolved?.model) {
        provider = String(resolved.provider)
        model = String(resolved.model)
      }
    } catch {}
  }
  if (provider && model) return { provider, model }

  const llm = ctx?.get?.('llm')
  if (!llm) return null
  try {
    const providers = await llm.listProviders?.()
    for (const p of Array.isArray(providers) ? providers : []) {
      const pid = String(p?.id || p?.provider || p?.name || '').trim()
      if (!pid) continue
      const models = await llm.listModels?.(pid).catch(() => [])
      if (Array.isArray(models) && models.length > 0) {
        const mid = String(models[0]?.id || models[0]?.model || '').trim()
        if (mid) return { provider: pid, model: mid }
      }
    }
  } catch {}
  return null
}

async function streamDshLlm({ llm, provider, model, system, contentBlocks }) {
  const stream = llm.stream({
    provider,
    model,
    system,
    messages: [{ role: 'user', content: contentBlocks }],
    temperature: 0.35,
    maxTokens: 4096,
    signal: AbortSignal.timeout(90_000),
  })
  let out = ''
  for await (const ev of stream) {
    if (ev?.type === 'text-delta') {
      if (typeof ev.text === 'string') out += ev.text
      else if (typeof ev.delta === 'string') out += ev.delta
    } else if (ev?.type === 'text' && typeof ev.text === 'string') {
      out += ev.text
    } else if (ev?.type === 'finish' && ev?.reason?.kind === 'error') {
      throw new Error(ev.reason.failure?.message || 'DSH 模型返回错误')
    }
  }
  return out.trim()
}

export async function runAi3dEdit({ ctx, mode = 'create', prompt, currentScene = null, history = [], images = [] }) {
  const refImages = Array.isArray(images) ? images.slice(0, 4) : []
  const text = String(prompt || '').trim() || (refImages.length > 0 ? '请根据我提供的参考图，还原它的整体造型、部件比例、颜色与材质，生成对应的 3D 模型' : '')
  if (!text) throw new Error('请输入 3D 创作/修改指令，或上传至少一张参考图')

  let llmError = ''
  const llm = ctx?.get?.('llm')
  if (llm && typeof llm.stream === 'function') {
    try {
      const chosen = await resolveDshDefaultModel(ctx)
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
            '规则：坐标范围建议在 [-1.3, 1.3]，使用 8~24 个部件精心拼搭出立体、辨识度高、配色协调的 3D 造型；若附带了参考图，请仔细观察图片主体轮廓、头身比、配件与配色并高度还原；若是在现有 scene 上做局部修改（如加翅膀、换色、增删部件），请务必保留未提及的原部件并在其基础上修改。',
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
            '坐标在半径约 1.0 的球体表面附近。',
          ].join('\n')

        const userMsg = [
          currentScene ? `当前场景 JSON：${JSON.stringify(currentScene).slice(0, 3200)}` : '',
          history.length ? `最近对话：${history.slice(-4).map(h => `${h.role}: ${h.text}`).join(' | ')}` : '',
          refImages.length > 0 ? `用户附带了 ${refImages.length} 张参考图（${refImages.map((im, i) => `图${i + 1}:${im.label || '参考图'}`).join('，')}）。请结合图片视觉细节生成/修改 3D 模型。` : '',
          `用户指令：${text}`,
        ].filter(Boolean).join('\n\n')

        const contentBlocks = [{ type: 'text', text: userMsg }]
        for (const img of refImages) {
          const parsedImg = parseDataUrl(img?.dataUrl || img)
          if (parsedImg) {
            contentBlocks.push({ type: 'image', data: parsedImg.data, mimeType: parsedImg.mimeType })
          }
        }

        let out = ''
        try {
          out = await streamDshLlm({ llm, provider: chosen.provider, model: chosen.model, system: sysPrompt, contentBlocks })
        } catch (err) {
          // If multimodal image blocks failed on a text-only model, retry text-only automatically
          if (refImages.length > 0) {
            out = await streamDshLlm({
              llm,
              provider: chosen.provider,
              model: chosen.model,
              system: sysPrompt,
              contentBlocks: [{ type: 'text', text: userMsg }],
            })
          } else {
            throw err
          }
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
        llmError = '模型输出未包含有效 3D JSON'
      } else {
        llmError = '未检测到 DSH 已配置模型'
      }
    } catch (err) {
      llmError = err instanceof Error ? err.message : String(err)
    }
  }

  return buildFallbackCommand({ mode, prompt: text, currentScene, llmError })
}
