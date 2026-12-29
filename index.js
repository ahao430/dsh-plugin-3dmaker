/**
 * dsh-plugin-3dmaker · Host Entrypoint.
 * Zero third-party dependencies. Persists local 3D sculpt projects & hosts embedded AI Shader/Sculpt assistant.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { BUILTIN_SCENE_TEMPLATES, generateConceptImage, resolveImageProvider, runAi3dEdit, saveLocalImageConfig } from './lib/ai-3d.js'

export const name = 'dsh-plugin-3dmaker'
const ROUTE_PREFIX = '/api/dsh-3dmaker'

const ASSISTANT_CONTRACT = [
  '本会话是「3D 雕刻工坊 (dsh-plugin-3dmaker)」内嵌的专属 3D 建模与着色器 AI 助手。',
  '1. 当用户需要自定义 GLSL 着色器效果（如水面、玻璃、玉石、赛博朋克、卡通描边、程序化大理石/木纹）时，直接给出可直接粘贴到片元着色器编辑框的 WebGL1 GLSL 代码。',
  '2. 可用变量：`varying vec3 vNormal; varying vec3 vWorldPos; varying vec3 vColor;` 与 `uniform vec3 uBaseColor, uRimColor, uLightDir, uCamPos; uniform float uMetallic, uRoughness, uTime;`。',
  '3. 当用户询问如何用 Sculpt 雕刻某类造型时，给出清晰的步骤（选素模、开启对称、推拉/抓拉/平滑/捏合笔刷顺序）。',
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

export function apply(ctx) {
  const dshHome = process.env.DSH_HOME || path.join(homedir(), '.dsh')
  const dataDir = path.join(dshHome, 'dsh-3dmaker')
  const modelsDir = path.join(dataDir, 'models')
  const assistantWorkspaceDir = path.join(dataDir, 'assistant-workspace')
  const assistantMetaFile = path.join(dataDir, 'assistant-meta.json')

  const ownedSessions = new Set()
  let assistantMeta = { templateSessionId: '', sessionId: '', sessions: [] }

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
        defaultScene: BUILTIN_SCENE_TEMPLATES.robot,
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
      sendJson(res, 200, { ok: true, ...result })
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
