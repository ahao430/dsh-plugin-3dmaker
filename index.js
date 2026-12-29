/**
 * dsh-plugin-3dmaker · Host Entrypoint.
 * Zero third-party dependencies. Persists local 3D sculpt projects, hosts live 3D scene sync,
 * and registers native DSH AI Agent tools (`dsh3d_*`) so the Native AI Assistant directly drives the live 3D canvas.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  BUILTIN_SCENE_TEMPLATES,
  generateConceptImage,
  listTemplateSummaries,
  resolveImageProvider,
  runAi3dEdit,
  saveLocalImageConfig,
} from './lib/ai-3d.js'

export const name = 'dsh-plugin-3dmaker'
const ROUTE_PREFIX = '/api/dsh-3dmaker'

const ASSISTANT_CONTRACT = [
  '本会话是「3D 雕刻工坊 (dsh-plugin-3dmaker)」内嵌的专属 3D 实时建模与着色器 AI 助手。',
  '你的左侧就是实时可 360° 拖拽交互的 WebGL 3D 画布！当用户要求创建 3D 模型、加载模板、在当前模型/模板上增删改部件、换颜色/材质或应用 GLSL 着色器时：',
  '1. **必须直接调用 `dsh3d_*` 工具**（`dsh3d_get_scene` / `dsh3d_load_template` / `dsh3d_set_scene` / `dsh3d_modify_parts` / `dsh3d_load_base_mesh` / `dsh3d_sculpt` / `dsh3d_apply_material`），不要只回复代码或文字说明！调用工具后，左侧 3D 画布会立即渲染出可拖拽旋转的 3D 模型。',
  '2. **拼搭建模/改模板**：先调用 `dsh3d_get_scene` 查看现有部件，再用 `dsh3d_load_template` / `dsh3d_modify_parts` / `dsh3d_set_scene` 生成或增量修改部件。',
  '3. **Sculpt 雕刻精修**：当用户要求雕刻、捏造型、做有机曲面（如捏猫耳、凹陷眼窝、拉高花瓶、平滑圆润、局部顶点上色）时，可先调用 `dsh3d_load_base_mesh` 切换高细分素模（或在当前模型上直接雕刻），再调用 `dsh3d_sculpt` 下发 Sculpt 笔刷队列（`draw`/`carve`/`inflate`/`smooth`/`grab`/`pinch`/`paint`，支持 `symmetryX: true` 对称雕刻）。',
  '4. 图元形状支持：`sphere`、`box`、`cylinder`、`cone`、`torus`、`capsule`，坐标范围建议在 `[-1.3, 1.3]`，用 8~24 个精心定位、配色协调的部件拼搭出高辨识度 3D 造型。',
  '5. 自定义 WebGL1 GLSL 片元着色器时，可用变量：`varying vec3 vNormal, vWorldPos, vColor;` 与 `uniform vec3 uBaseColor, uRimColor, uLightDir, uCamPos; uniform float uMetallic, uRoughness, uTime;`，请直接通过 `dsh3d_apply_material(shaderId="custom", customFrag=...)` 应用到画布上！',
].join('\n')

function parseQuery(req) {
  const u = String(req?.url ?? '')
  const i = u.indexOf('?')
  return new URLSearchParams(i === -1 ? '' : u.slice(i + 1))
}

async function readJsonBody(req, maxBytes = 24 * 1024 * 1024) {
  const chunks = []
  let total = 0
  for await (const c of req) {
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c)
    total += buf.byteLength
    if (total > maxBytes) throw new Error('模型数据超过 24MB 限制')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? JSON.parse(text) : {}
}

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

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(payload))
}

function cloneJson(v) {
  return JSON.parse(JSON.stringify(v))
}

function normalizePart(p, idx = 0) {
  const shapes = new Set(['sphere', 'box', 'cylinder', 'cone', 'torus', 'capsule'])
  const shape = shapes.has(String(p?.shape || '').toLowerCase()) ? String(p.shape).toLowerCase() : 'sphere'
  const vec3 = (arr, def) => (Array.isArray(arr) && arr.length >= 3
    ? [Number(arr[0]) || 0, Number(arr[1]) || 0, Number(arr[2]) || 0]
    : def)
  return {
    id: String(p?.id || `part_${Date.now()}_${idx}`).trim(),
    name: String(p?.name || `${shape}_${idx + 1}`).trim(),
    shape,
    pos: vec3(p?.pos, [0, 0, 0]),
    scale: vec3(p?.scale, [0.35, 0.35, 0.35]),
    rot: vec3(p?.rot, [0, 0, 0]),
    color: /^#[0-9a-fA-F]{6}$/.test(String(p?.color || '')) ? String(p.color) : '#38bdf8',
  }
}

function toolResult(payload) {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] }
}

export function apply(ctx) {
  const dshHome = process.env.DSH_HOME || path.join(homedir(), '.dsh')
  const dataDir = path.join(dshHome, 'dsh-3dmaker')
  const modelsDir = path.join(dataDir, 'models')
  const assistantWorkspaceDir = path.join(dataDir, 'assistant-workspace')
  const assistantMetaFile = path.join(dataDir, 'assistant-meta.json')

  const ownedSessions = new Set()
  let assistantMeta = { templateSessionId: '', sessionId: '', sessions: [] }

  // Shared live 3D scene & sculpt event queue synchronized between UI and Native AI Agent tools
  const liveState = {
    version: 1,
    mode: 'create',
    baseMeshKind: 'sphere',
    scene: cloneJson(BUILTIN_SCENE_TEMPLATES.robot),
    shaderId: BUILTIN_SCENE_TEMPLATES.robot.shaderId,
    material: cloneJson(BUILTIN_SCENE_TEMPLATES.robot.material),
    customFrag: '',
    updatedBy: 'init',
    updatedAt: new Date().toISOString(),
    events: [],
  }

  function pushLiveEvent(event, updatedBy = 'ai-tool') {
    liveState.version += 1
    liveState.updatedBy = updatedBy
    liveState.updatedAt = new Date().toISOString()
    if (updatedBy === 'ai-tool') {
      liveState.events.push({ seq: liveState.version, updatedBy, ...event })
      if (liveState.events.length > 60) liveState.events.splice(0, liveState.events.length - 60)
    }
    return liveState
  }

  function commitLiveState(patch, updatedBy = 'ui', eventType = 'scene') {
    if (patch.scene && Array.isArray(patch.scene.parts)) {
      liveState.mode = 'create'
      liveState.scene = {
        title: String(patch.scene.title || liveState.scene?.title || 'AI 创作 3D 模型'),
        parts: patch.scene.parts.map((p, i) => normalizePart(p, i)),
      }
    }
    if (patch.shaderId) liveState.shaderId = String(patch.shaderId)
    if (patch.material && typeof patch.material === 'object') {
      liveState.material = { ...liveState.material, ...patch.material }
    }
    if (typeof patch.customFrag === 'string') liveState.customFrag = patch.customFrag
    return pushLiveEvent({
      type: eventType,
      scene: eventType === 'scene' ? cloneJson(liveState.scene) : undefined,
      shaderId: patch.shaderId || undefined,
      material: patch.material ? cloneJson(patch.material) : undefined,
      customFrag: typeof patch.customFrag === 'string' ? patch.customFrag : undefined,
    }, updatedBy)
  }

  const metaReady = readJsonSafe(assistantMetaFile, null).then(disk => {
    if (disk && typeof disk === 'object') {
      assistantMeta.templateSessionId = String(disk.templateSessionId || '')
      assistantMeta.sessionId = String(disk.sessionId || '')
      for (const sid of Array.isArray(disk.sessions) ? disk.sessions : []) {
        if (sid) ownedSessions.add(String(sid))
      }
      if (assistantMeta.sessionId) ownedSessions.add(assistantMeta.sessionId)
    }
  }).catch(() => {})

  async function saveAssistantMeta() {
    assistantMeta.sessions = Array.from(ownedSessions).slice(-20)
    await writeFileAtomic(assistantMetaFile, `${JSON.stringify(assistantMeta, null, 2)}\n`).catch(() => {})
  }

  // Register Native DSH AI Agent tools so the Native AI Assistant can directly build/modify the live 3D canvas!
  ctx.inject(['tools'], (toolsCtx) => {
    const reg = (tool) => {
      try { toolsCtx?.tools?.register?.(tool) } catch {}
    }

    reg({
      name: 'dsh3d_get_scene',
      description: '获取当前 3D 雕刻工坊画布上的实时场景 JSON（标题、所有部件、着色器与材质）以及内置预设模板列表。',
      parameters: { type: 'object', properties: {} },
      async execute() {
        return toolResult({
          ok: true,
          version: liveState.version,
          scene: liveState.scene,
          shaderId: liveState.shaderId,
          material: liveState.material,
          availableTemplates: listTemplateSummaries(),
        })
      },
    })

    reg({
      name: 'dsh3d_load_template',
      description: '在实时 3D 画布中加载一个内置 3D 预设模板（robot/cat/rocket/island/castle/car/dragon/mecha/treehouse/sword），之后可继续调用 dsh3d_modify_parts 二次修改。',
      parameters: {
        type: 'object',
        properties: {
          templateId: {
            type: 'string',
            enum: Object.keys(BUILTIN_SCENE_TEMPLATES),
            description: '模板 ID',
          },
        },
        required: ['templateId'],
      },
      async execute(args = {}) {
        const key = String(args.templateId || '').trim()
        const tpl = BUILTIN_SCENE_TEMPLATES[key]
        if (!tpl) {
          return toolResult({ ok: false, message: `未知模板：${key}，可选：${Object.keys(BUILTIN_SCENE_TEMPLATES).join(', ')}` })
        }
        commitLiveState({ scene: cloneJson(tpl), shaderId: tpl.shaderId, material: cloneJson(tpl.material) }, 'ai-tool')
        return toolResult({
          ok: true,
          version: liveState.version,
          title: tpl.title,
          partCount: tpl.parts.length,
          message: `已在左侧 3D 画布实时加载模板「${tpl.title}」，用户现在可以直接 360° 拖拽预览。`,
        })
      },
    })

    reg({
      name: 'dsh3d_set_scene',
      description: '创建全新的 3D 模型或替换当前实时 3D 画布的完整场景（部件数组、着色器、材质）。调用后左侧 3D 画布立即更新，可直接 360° 拖拽展示。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '3D 作品名称' },
          parts: {
            type: 'array',
            description: '3D 部件列表（建议 8~24 个部件）',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                shape: { type: 'string', enum: ['sphere', 'box', 'cylinder', 'cone', 'torus', 'capsule'] },
                pos: { type: 'array', items: { type: 'number' } },
                scale: { type: 'array', items: { type: 'number' } },
                rot: { type: 'array', items: { type: 'number' } },
                color: { type: 'string', description: 'HEX 颜色如 #38bdf8' },
              },
              required: ['shape', 'pos', 'scale'],
            },
          },
          shaderId: { type: 'string', enum: ['pbr', 'clay', 'toon', 'hologram', 'normal', 'lava', 'custom'] },
          material: {
            type: 'object',
            properties: {
              baseColor: { type: 'string' },
              rimColor: { type: 'string' },
              metallic: { type: 'number' },
              roughness: { type: 'number' },
            },
          },
          customFrag: { type: 'string', description: '仅当 shaderId 为 custom 时传入 WebGL1 GLSL 片元着色器代码' },
        },
        required: ['parts'],
      },
      async execute(args = {}) {
        const parts = Array.isArray(args.parts) ? args.parts : []
        if (parts.length === 0) return toolResult({ ok: false, message: 'parts 不能为空' })
        commitLiveState({
          scene: { title: args.title || 'AI 创作 3D 模型', parts },
          shaderId: args.shaderId || undefined,
          material: args.material || undefined,
          customFrag: typeof args.customFrag === 'string' ? args.customFrag : undefined,
        }, 'ai-tool')
        return toolResult({
          ok: true,
          version: liveState.version,
          title: liveState.scene.title,
          partCount: liveState.scene.parts.length,
          message: `已在左侧 3D 画布实时渲染「${liveState.scene.title}」（共 ${liveState.scene.parts.length} 个部件），用户可直接拖拽 360° 查看。`,
        })
      },
    })

    reg({
      name: 'dsh3d_modify_parts',
      description: '在当前 3D 模型/模板的基础上增量修改：添加新部件(add)、按 id 更新现有部件属性(update)、或按 id 删除部件(remove)，并立即刷新左侧 3D 画布。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '可选：更新作品名称' },
          add: {
            type: 'array',
            description: '要新增的部件数组',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                shape: { type: 'string', enum: ['sphere', 'box', 'cylinder', 'cone', 'torus', 'capsule'] },
                pos: { type: 'array', items: { type: 'number' } },
                scale: { type: 'array', items: { type: 'number' } },
                rot: { type: 'array', items: { type: 'number' } },
                color: { type: 'string' },
              },
            },
          },
          update: {
            type: 'array',
            description: '要修改的已有部件数组（必须包含 id，其余字段按需覆盖）',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                shape: { type: 'string' },
                pos: { type: 'array', items: { type: 'number' } },
                scale: { type: 'array', items: { type: 'number' } },
                rot: { type: 'array', items: { type: 'number' } },
                color: { type: 'string' },
              },
              required: ['id'],
            },
          },
          removeIds: {
            type: 'array',
            items: { type: 'string' },
            description: '要删除的部件 id 列表',
          },
        },
      },
      async execute(args = {}) {
        const curParts = cloneJson(liveState.scene?.parts || [])
        const removeSet = new Set(Array.isArray(args.removeIds) ? args.removeIds.map(String) : [])
        let nextParts = curParts.filter(p => !removeSet.has(p.id))

        if (Array.isArray(args.update)) {
          for (const patch of args.update) {
            const idx = nextParts.findIndex(p => p.id === patch?.id)
            if (idx >= 0) nextParts[idx] = normalizePart({ ...nextParts[idx], ...patch }, idx)
          }
        }
        if (Array.isArray(args.add)) {
          for (let i = 0; i < args.add.length; i++) {
            nextParts.push(normalizePart(args.add[i], nextParts.length + i))
          }
        }
        commitLiveState({
          scene: { title: args.title || liveState.scene?.title || 'AI 创作 3D 模型', parts: nextParts },
        }, 'ai-tool')
        return toolResult({
          ok: true,
          version: liveState.version,
          partCount: liveState.scene.parts.length,
          message: `已增量更新 3D 模型（当前共 ${liveState.scene.parts.length} 个部件），左侧画布已同步刷新。`,
        })
      },
    })

    reg({
      name: 'dsh3d_load_base_mesh',
      description: '切换左侧 3D 画布为高细分 Sculpt 雕刻素模（sphere 球体 / box 圆角方块 / torus 圆环 / cylinder 花瓶圆柱 / capsule 胶囊），便于后续调用 dsh3d_sculpt 进行精细雕刻。',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['sphere', 'box', 'torus', 'cylinder', 'capsule'], description: '素模类型' },
          title: { type: 'string', description: '可选：作品名称' },
          shaderId: { type: 'string', enum: ['pbr', 'clay', 'toon', 'hologram', 'normal', 'lava'] },
          material: {
            type: 'object',
            properties: {
              baseColor: { type: 'string' },
              rimColor: { type: 'string' },
              metallic: { type: 'number' },
              roughness: { type: 'number' },
            },
          },
        },
        required: ['kind'],
      },
      async execute(args = {}) {
        const valid = new Set(['sphere', 'box', 'torus', 'cylinder', 'capsule'])
        const kind = valid.has(String(args.kind || '')) ? String(args.kind) : 'sphere'
        liveState.mode = 'sculpt'
        liveState.baseMeshKind = kind
        if (args.shaderId) liveState.shaderId = String(args.shaderId)
        if (args.material && typeof args.material === 'object') liveState.material = { ...liveState.material, ...args.material }
        pushLiveEvent({
          type: 'base_mesh',
          kind,
          title: args.title ? String(args.title) : undefined,
          shaderId: args.shaderId || undefined,
          material: args.material || undefined,
        }, 'ai-tool')
        return toolResult({
          ok: true,
          version: liveState.version,
          kind,
          message: `已在左侧画布加载高细分雕刻素模（${kind}），接下来可继续调用 dsh3d_sculpt 进行雕刻。`,
        })
      },
    })

    reg({
      name: 'dsh3d_sculpt',
      description: '调用内置 Sculpt 雕刻引擎，对当前 3D 网格执行一组雕刻笔刷操作（推拉 draw / 凹陷 carve / 膨胀 inflate / 平滑 smooth / 抓拉 grab / 捏合 pinch / 顶点上色 paint，支持 X 轴镜像对称），左侧 3D 画布实时变形并支持撤销。',
      parameters: {
        type: 'object',
        properties: {
          ops: {
            type: 'array',
            description: 'Sculpt 雕刻笔刷指令数组（坐标在半径约 1.0 的网格表面附近）',
            items: {
              type: 'object',
              properties: {
                brush: { type: 'string', enum: ['draw', 'carve', 'inflate', 'smooth', 'grab', 'pinch', 'paint'] },
                hitPoint: { type: 'array', items: { type: 'number' }, description: '[x, y, z] 笔刷落点' },
                hitNormal: { type: 'array', items: { type: 'number' }, description: '[nx, ny, nz] 推拉方向法线' },
                grabDelta: { type: 'array', items: { type: 'number' }, description: '[dx, dy, dz] 仅 grab 笔刷使用' },
                radius: { type: 'number', description: '笔刷半径 0.12~1.5' },
                strength: { type: 'number', description: '笔刷强度 0.02~0.35' },
                symmetryX: { type: 'boolean', description: '是否开启 X 轴对称雕刻（默认 true）' },
                paintColor: { type: 'string', description: '仅 paint 笔刷使用，HEX 颜色' },
                repeats: { type: 'number', description: '重复叠加次数 1~8' },
              },
              required: ['brush', 'hitPoint'],
            },
          },
          shaderId: { type: 'string', enum: ['pbr', 'clay', 'toon', 'hologram', 'normal', 'lava'] },
          material: {
            type: 'object',
            properties: {
              baseColor: { type: 'string' },
              rimColor: { type: 'string' },
              metallic: { type: 'number' },
              roughness: { type: 'number' },
            },
          },
        },
        required: ['ops'],
      },
      async execute(args = {}) {
        const rawOps = Array.isArray(args.ops) ? args.ops : []
        if (rawOps.length === 0) return toolResult({ ok: false, message: 'ops 雕刻笔刷指令不能为空' })
        const brushes = new Set(['draw', 'carve', 'inflate', 'smooth', 'grab', 'pinch', 'paint'])
        const vec3 = (arr, def) => (Array.isArray(arr) && arr.length >= 3
          ? [Number(arr[0]) || 0, Number(arr[1]) || 0, Number(arr[2]) || 0]
          : def)
        const ops = rawOps.slice(0, 24).map(op => ({
          brush: brushes.has(String(op?.brush || '')) ? String(op.brush) : 'draw',
          hitPoint: vec3(op?.hitPoint, [0, 0.5, 0.8]),
          hitNormal: vec3(op?.hitNormal, [0, 0.5, 0.8]),
          grabDelta: vec3(op?.grabDelta, [0, 0.15, 0]),
          radius: Math.max(0.08, Math.min(1.8, Number(op?.radius || 0.35))),
          strength: Math.max(0.01, Math.min(0.4, Number(op?.strength || 0.08))),
          symmetryX: op?.symmetryX !== false,
          paintColor: /^#[0-9a-fA-F]{6}$/.test(String(op?.paintColor || '')) ? String(op.paintColor) : '#38bdf8',
          repeats: Math.max(1, Math.min(8, Math.round(Number(op?.repeats || 1)))),
        }))
        liveState.mode = 'sculpt'
        if (args.shaderId) liveState.shaderId = String(args.shaderId)
        if (args.material && typeof args.material === 'object') liveState.material = { ...liveState.material, ...args.material }
        pushLiveEvent({
          type: 'sculpt',
          ops,
          shaderId: args.shaderId || undefined,
          material: args.material || undefined,
        }, 'ai-tool')
        return toolResult({
          ok: true,
          version: liveState.version,
          opCount: ops.length,
          message: `已向左侧 3D 画布下发 ${ops.length} 步 Sculpt 雕刻笔刷指令并实时变形。`,
        })
      },
    })

    reg({
      name: 'dsh3d_apply_material',
      description: '切换实时 3D 画布的着色器（pbr/clay/toon/hologram/normal/lava/custom）、材质参数或自定义 WebGL1 GLSL 片元着色器代码。',
      parameters: {
        type: 'object',
        properties: {
          shaderId: { type: 'string', enum: ['pbr', 'clay', 'toon', 'hologram', 'normal', 'lava', 'custom'] },
          baseColor: { type: 'string' },
          rimColor: { type: 'string' },
          metallic: { type: 'number' },
          roughness: { type: 'number' },
          customFrag: { type: 'string' },
        },
      },
      async execute(args = {}) {
        const matPatch = {}
        if (args.baseColor) matPatch.baseColor = String(args.baseColor)
        if (args.rimColor) matPatch.rimColor = String(args.rimColor)
        if (args.metallic !== undefined) matPatch.metallic = Number(args.metallic)
        if (args.roughness !== undefined) matPatch.roughness = Number(args.roughness)
        commitLiveState({
          shaderId: args.shaderId || undefined,
          material: Object.keys(matPatch).length ? matPatch : undefined,
          customFrag: typeof args.customFrag === 'string' ? args.customFrag : undefined,
        }, 'ai-tool', 'material')
        return toolResult({
          ok: true,
          version: liveState.version,
          shaderId: liveState.shaderId,
          material: liveState.material,
          message: `已将着色器与材质同步应用到左侧实时 3D 画布（shader=${liveState.shaderId}）。`,
        })
      },
    })
  })

  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.effect(() => promptCtx.systemPrompt.section({
      name: 'dsh-plugin-3dmaker-assistant',
      order: 118,
      interpolate: false,
      text: (context) => (ownedSessions.has(context?.session?.id) ? ASSISTANT_CONTRACT : ''),
    }), 'dsh-3dmaker: systemPrompt')

    if (typeof promptCtx.on === 'function') {
      promptCtx.on('system-prompt/assemble', async (_assembly, context, next) => {
        const result = await next()
        if (ownedSessions.has(context?.session?.id) && Array.isArray(result?.sections)) {
          for (const s of result.sections) {
            if (s?.name === 'sidechat:policy') { s.text = ''; s.replacement = '' }
          }
        }
        return result
      }, { global: true })
    }
  })

  ctx.inject(['webServer'], (webCtx) => {
    const disposers = []

    function route(subPath, methods, fn) {
      const allowed = Array.isArray(methods) ? methods : [methods]
      const dispose = webCtx.webServer.register({
        kind: 'exact',
        auth: 'required',
        path: `${ROUTE_PREFIX}${subPath}`,
        handler: async (req, res, peer) => {
          try {
            if (peer && peer.role !== undefined && peer.role !== 'owner') {
              return sendJson(res, 403, { ok: false, message: '仅工作区所有者可执行此操作' })
            }
            if (!allowed.includes(String(req.method || 'GET').toUpperCase())) {
              return sendJson(res, 405, { ok: false, message: 'Method Not Allowed' })
            }
            await fn(req, res)
          } catch (err) {
            sendJson(res, 500, { ok: false, message: err instanceof Error ? err.message : String(err) })
          }
        },
      })
      if (typeof dispose === 'function') disposers.push(dispose)
    }

    route('/bootstrap', 'GET', async (_req, res) => {
      await metaReady
      await mkdir(modelsDir, { recursive: true })
      await mkdir(assistantWorkspaceDir, { recursive: true })
      const files = await readdir(modelsDir).catch(() => [])
      const models = []
      for (const f of files.filter(x => x.endsWith('.json'))) {
        const m = await readJsonSafe(path.join(modelsDir, f), null)
        if (m) models.push({ id: m.id, name: m.name, updatedAt: m.updatedAt, vertexCount: m.vertexCount || 0, shaderId: m.shaderId || 'pbr' })
      }
      models.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
      const imgProvider = await resolveImageProvider(dshHome)
      sendJson(res, 200, {
        ok: true,
        models,
        defaultScene: liveState.scene,
        liveVersion: liveState.version,
        templates: listTemplateSummaries(),
        templateMap: BUILTIN_SCENE_TEMPLATES,
        imageProvider: {
          configured: Boolean(imgProvider.apiKey),
          source: imgProvider.source,
          baseUrl: imgProvider.baseUrl,
          model: imgProvider.model,
        },
        assistantWorkspaceDir,
        assistantTemplateSessionId: assistantMeta.templateSessionId,
        assistantSessionId: assistantMeta.sessionId,
      })
    })

    route('/live-scene', ['GET', 'POST'], async (req, res) => {
      if (String(req.method || 'GET').toUpperCase() === 'POST') {
        const body = await readJsonBody(req)
        commitLiveState(body || {}, 'ui')
        return sendJson(res, 200, { ok: true, version: liveState.version })
      }
      const since = Number(parseQuery(req).get('since') || 0)
      if (since > 0 && since >= liveState.version) {
        return sendJson(res, 200, { ok: true, changed: false, version: liveState.version, events: [] })
      }
      const events = since > 0 ? liveState.events.filter(ev => ev.seq > since) : liveState.events.slice(-1)
      sendJson(res, 200, {
        ok: true,
        changed: true,
        version: liveState.version,
        events,
        scene: liveState.scene,
        shaderId: liveState.shaderId,
        material: liveState.material,
        customFrag: liveState.customFrag,
        updatedBy: liveState.updatedBy,
      })
    })

    route('/ai/edit', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      const result = await runAi3dEdit({
        ctx,
        mode: body?.mode === 'sculpt' ? 'sculpt' : 'create',
        prompt: body?.prompt || '',
        currentScene: body?.currentScene || null,
        history: Array.isArray(body?.history) ? body.history : [],
        images: Array.isArray(body?.images) ? body.images : [],
      })
      if (result.scene?.parts?.length || result.shaderId || result.material) {
        commitLiveState({
          scene: result.scene || undefined,
          shaderId: result.shaderId || undefined,
          material: result.material || undefined,
          customFrag: result.customFrag || undefined,
        }, 'ai-chat')
      }
      sendJson(res, 200, { ok: true, liveVersion: liveState.version, ...result })
    })

    route('/ai/image-config', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      const imageProvider = await saveLocalImageConfig(dshHome, body || {})
      sendJson(res, 200, { ok: true, imageProvider })
    })

    route('/ai/generate-concept', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      const image = await generateConceptImage({
        dshHome,
        prompt: body?.prompt || '',
        style: body?.style || '3D 盲盒手办三视图概念稿',
      })
      sendJson(res, 200, { ok: true, image })
    })

    route('/concept-image', 'GET', async (req, res) => {
      const file = path.basename(String(parseQuery(req).get('file') || ''))
      if (!file || !/^c3d_[a-zA-Z0-9_]+\.png$/.test(file)) {
        return sendJson(res, 400, { ok: false, message: '无效的概念图文件名' })
      }
      const buf = await readFile(path.join(dataDir, 'concepts', file))
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' })
      res.end(buf)
    })

    route('/models/save', 'POST', async (req, res) => {
      await mkdir(modelsDir, { recursive: true })
      const body = await readJsonBody(req)
      const id = String(body.id || `m_${Date.now()}_${randomBytes(2).toString('hex')}`).replace(/[^a-zA-Z0-9_-]/g, '')
      const record = {
        id,
        name: String(body.name || '未命名 3D 模型').trim(),
        updatedAt: new Date().toISOString(),
        vertexCount: Number(body.vertexCount || 0),
        shaderId: String(body.shaderId || 'pbr'),
        material: body.material || {},
        customFrag: String(body.customFrag || ''),
        positions: body.positions || [],
        colors: body.colors || [],
        indices: body.indices || [],
      }
      await writeFileAtomic(path.join(modelsDir, `${id}.json`), JSON.stringify(record))
      sendJson(res, 200, { ok: true, id, name: record.name, updatedAt: record.updatedAt })
    })

    route('/models/load', 'GET', async (req, res) => {
      const id = String(parseQuery(req).get('id') || '').replace(/[^a-zA-Z0-9_-]/g, '')
      if (!id) return sendJson(res, 400, { ok: false, message: '缺少模型 ID' })
      const record = await readJsonSafe(path.join(modelsDir, `${id}.json`), null)
      if (!record) return sendJson(res, 404, { ok: false, message: '模型不存在' })
      sendJson(res, 200, { ok: true, model: record })
    })

    route('/models/delete', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      const id = String(body.id || '').replace(/[^a-zA-Z0-9_-]/g, '')
      if (!id) return sendJson(res, 400, { ok: false, message: '缺少模型 ID' })
      await rm(path.join(modelsDir, `${id}.json`), { force: true })
      sendJson(res, 200, { ok: true })
    })

    route('/assistant/template', 'POST', async (req, res) => {
      await metaReady
      const body = await readJsonBody(req)
      const sid = String(body?.sessionId || '').trim()
      if (!sid) return sendJson(res, 400, { ok: false, message: '缺少 template sessionId' })
      assistantMeta.templateSessionId = sid
      await saveAssistantMeta()
      sendJson(res, 200, { ok: true, templateSessionId: sid })
    })

    route('/assistant/fork-side', 'POST', async (req, res) => {
      const body = await readJsonBody(req)
      const templateId = String(body?.sessionId || '').trim()
      const controller = ctx.get?.('sessionController')
      if (!controller || typeof controller.forkSession !== 'function') {
        return sendJson(res, 200, { ok: true, supported: false })
      }
      const forked = await controller.forkSession(templateId, () => ({
        cut: { kind: 'exact', seq: 0 },
        meta: { origin: 'side' },
      }))
      sendJson(res, 200, { ok: true, supported: true, sessionId: String(forked?.sessionId || '') })
    })

    route('/assistant/bind', 'POST', async (req, res) => {
      await metaReady
      const body = await readJsonBody(req)
      const sid = String(body?.sessionId || '').trim()
      if (!sid) return sendJson(res, 400, { ok: false, message: '缺少 sessionId' })
      ownedSessions.add(sid)
      assistantMeta.sessionId = sid
      await saveAssistantMeta()
      sendJson(res, 200, { ok: true, sessionId: sid })
    })

    webCtx.effect(() => () => {
      for (const d of disposers.splice(0)) { try { d() } catch {} }
    }, 'dsh-3dmaker: routes cleanup')
  })
}
