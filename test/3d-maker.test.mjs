import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applySculptBrush,
  createSubdividedSphere,
  createSubdividedTorus,
  exportMeshToObj,
} from '../lib/mesh-math.js'
import { BUILTIN_SCENE_TEMPLATES, runAi3dEdit } from '../lib/ai-3d.js'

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

  // Verify multimodal image blocks are forwarded to DSH host LLM when images are passed
  let seenBlocks = null
  const mockCtx = {
    get(name) {
      if (name === 'llm') {
        return {
          async listProviders() { return [{ id: 'mock' }] },
          async listModels() { return [{ id: 'vision-1' }] },
          async *stream({ messages }) {
            seenBlocks = messages[0].content
            yield { type: 'text', text: JSON.stringify({ reply: '已看图建模', shaderId: 'pbr', scene: { title: '参考图作品', parts: [{ id: 'p1', name: '主体', shape: 'sphere', pos: [0, 0, 0], scale: [1, 1, 1], rot: [0, 0, 0], color: '#38bdf8' }] } }) }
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
