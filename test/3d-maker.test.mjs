import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applySculptBrush,
  createSubdividedSphere,
  createSubdividedTorus,
  exportMeshToObj,
} from '../lib/mesh-math.js'
import { BUILTIN_SCENE_TEMPLATES, listTemplateSummaries, runAi3dEdit } from '../lib/ai-3d.js'
import { apply as applyPlugin } from '../index.js'

test('createSubdividedSphere & createSubdividedTorus generate valid geometry and unit normals', () => {
  const sphere = createSubdividedSphere(16, 24, 1.0)
  assert.ok(sphere.positions.length > 1000)
  assert.equal(sphere.normals.length, sphere.positions.length)
  assert.equal(sphere.colors.length, sphere.positions.length)
  const nLen = Math.hypot(sphere.normals[0], sphere.normals[1], sphere.normals[2])
  assert.ok(Math.abs(nLen - 1) < 0.01)

  const torus = createSubdividedTorus(24, 12)
  assert.ok(torus.indices.length > 0)
})

test('applySculptBrush deforms vertices with X-symmetry and vertex paint updates colors', () => {
  const mesh = createSubdividedSphere(16, 24, 1.0)
  const before = new Float32Array(mesh.positions)
  const affected = applySculptBrush(mesh, {
    hitPoint: [0.6, 0.5, 0.6],
    hitNormal: [0.6, 0.5, 0.6],
    brush: 'draw',
    radius: 0.4,
    strength: 0.1,
    symmetryX: true,
  })
  assert.ok(affected > 10)
  let changed = 0
  for (let i = 0; i < mesh.positions.length; i++) {
    if (Math.abs(mesh.positions[i] - before[i]) > 1e-5) changed++
  }
  assert.ok(changed > 10)

  const painted = applySculptBrush(mesh, {
    hitPoint: [0, 1, 0],
    brush: 'paint',
    radius: 0.5,
    strength: 0.1,
    paintRgb: [0.2, 0.8, 0.9],
  })
  assert.ok(painted > 0)
})

test('exportMeshToObj produces standard OBJ with vertices, normals, and faces', () => {
  const mesh = createSubdividedSphere(8, 12, 1.0)
  const obj = exportMeshToObj(mesh, 'test_sculpt')
  assert.ok(obj.includes('o test_sculpt'))
  assert.ok(obj.includes('\nv '))
  assert.ok(obj.includes('\nvn '))
  assert.ok(obj.includes('\nf '))
})

test('runAi3dEdit supports both create mode scene generation/modification and sculpt mode ops', async () => {
  const created = await runAi3dEdit({ ctx: null, mode: 'create', prompt: '做一个可爱的卡通招财猫' })
  assert.ok(created.scene?.parts?.length >= 6)
  assert.equal(created.shaderId, 'toon')

  const modified = await runAi3dEdit({ ctx: null, mode: 'create', prompt: '加一个金色皇冠', currentScene: BUILTIN_SCENE_TEMPLATES.robot })
  assert.equal(modified.scene.parts.length, BUILTIN_SCENE_TEMPLATES.robot.parts.length + 1)

  const sculpted = await runAi3dEdit({ ctx: null, mode: 'sculpt', prompt: '顶部对称捏出猫耳并换全息霓虹着色器' })
  assert.ok(sculpted.sculptOps.length >= 1)
  assert.equal(sculpted.shaderId, 'hologram')

  // Verify multimodal image blocks & DSH text-delta.text chunks are handled properly
  let seenBlocks = null
  const mockCtx = {
    get(name) {
      if (name === 'agentDefaultModel') {
        return { async currentSelection() { return { provider: 'mock', model: 'vision-1' } } }
      }
      if (name === 'llm') {
        return {
          async *stream({ messages }) {
            seenBlocks = messages[0].content
            const payload = JSON.stringify({ reply: '已看图建模', shaderId: 'pbr', scene: { title: '参考图作品', parts: [{ id: 'p1', name: '主体', shape: 'sphere', pos: [0, 0, 0], scale: [1, 1, 1], rot: [0, 0, 0], color: '#38bdf8' }] } })
            yield { type: 'text-delta', text: payload.slice(0, 20) }
            yield { type: 'text-delta', text: payload.slice(20) }
          },
        }
      }
      return null
    },
  }
  const imgRes = await runAi3dEdit({
    ctx: mockCtx,
    mode: 'create',
    prompt: '',
    images: [
      { label: '正面', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' },
      { label: '侧面', dataUrl: 'data:image/jpeg;base64,/9j/4AAQ' },
    ],
  })
  assert.equal(seenBlocks.filter(b => b.type === 'image').length, 2)
  assert.equal(imgRes.scene.title, '参考图作品')
})

test('builtin templates & native dsh3d_* AI tools drive live 3D scene state', async () => {
  const summaries = listTemplateSummaries()
  assert.ok(summaries.length >= 10)

  const registeredTools = new Map()
  const mockCtx = {
    inject(deps, fn) {
      if (deps.includes('tools')) {
        fn({ tools: { register(t) { registeredTools.set(t.name, t) } } })
      }
    },
  }
  applyPlugin(mockCtx)
  assert.ok(registeredTools.has('dsh3d_get_scene'))
  assert.ok(registeredTools.has('dsh3d_load_template'))
  assert.ok(registeredTools.has('dsh3d_set_scene'))
  assert.ok(registeredTools.has('dsh3d_modify_parts'))
  assert.ok(registeredTools.has('dsh3d_load_base_mesh'))
  assert.ok(registeredTools.has('dsh3d_sculpt'))
  assert.ok(registeredTools.has('dsh3d_apply_material'))

  await registeredTools.get('dsh3d_load_template').execute({ templateId: 'castle' })
  const before = JSON.parse((await registeredTools.get('dsh3d_get_scene').execute()).content[0].text)
  assert.equal(before.scene.title, BUILTIN_SCENE_TEMPLATES.castle.title)

  await registeredTools.get('dsh3d_modify_parts').execute({
    add: [{ id: 'flag', name: '旗帜', shape: 'cone', pos: [0, 1.4, 0], scale: [0.2, 0.3, 0.2], color: '#ef4444' }],
  })
  const after = JSON.parse((await registeredTools.get('dsh3d_get_scene').execute()).content[0].text)
  assert.equal(after.scene.parts.length, before.scene.parts.length + 1)

  const baseRes = JSON.parse((await registeredTools.get('dsh3d_load_base_mesh').execute({ kind: 'sphere', shaderId: 'clay' })).content[0].text)
  assert.equal(baseRes.ok, true)
  assert.equal(baseRes.kind, 'sphere')

  const sculptRes = JSON.parse((await registeredTools.get('dsh3d_sculpt').execute({
    ops: [{ brush: 'draw', hitPoint: [0.4, 0.85, 0.05], hitNormal: [0.3, 1, 0], radius: 0.35, strength: 0.2, symmetryX: true, repeats: 2 }],
  })).content[0].text)
  assert.equal(sculptRes.ok, true)
  assert.equal(sculptRes.opCount, 1)
})
