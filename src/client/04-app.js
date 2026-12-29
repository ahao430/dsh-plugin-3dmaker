function Studio3DConversation(props) {
  const { sessionId, useSession, useConversation, useSessions, renderFactorySlot } = props ?? {}
  const session = typeof useSession === 'function' ? useSession(v => v) : undefined
  const conversation = typeof useConversation === 'function' ? useConversation(v => v) : undefined
  const summaryBlank = typeof useSessions === 'function'
    ? useSessions(s => (sessionId === undefined ? undefined : s.byId[sessionId]?.blank))
    : undefined
  if (typeof renderFactorySlot !== 'function' || !session || !conversation) {
    return h('div', { style: { margin: 'auto', padding: 24 } }, h('span', { className: 'g3d-sub' }, '正在加载 AI 着色器助手…'))
  }
  const active = (conversation.activeTargets && conversation.activeTargets.size > 0) || (!session.blank && !session.awaitingFirstTurn) || session.running
  const settling = !active && !session.promptAttempted && session.openState === 'loading' && summaryBlank !== true
  return renderFactorySlot('conversation.content', {
    variant: 'embedded',
    phase: settling ? 'settling' : 'active',
    hero: false,
    onWorkspaceSelected: () => {},
  }, {})
}

function Studio3DAssistantPane({ visible, workspaceDir, templateId, sessionId, SessionProvider, renderSlot, onNotify }) {
  const [status, setStatus] = useState('idle')
  const [refObj, setRefObj] = useState(null)
  const activeRef = useRef(null)
  const tplRef = useRef(templateId || '')
  const sidRef = useRef(sessionId || '')

  const release = useCallback(() => {
    try { activeRef.current?.release?.() } catch {}
    activeRef.current = null
  }, [])
  useEffect(() => () => release(), [release])

  const boot = useCallback(async (forceNew = false) => {
    const sessions = runtime.ctx?.get?.('sessions')
    if (!sessions || typeof SessionProvider !== 'function' || typeof renderSlot !== 'function') {
      setStatus('unsupported')
      return
    }
    setStatus('loading')
    release()
    setRefObj(null)
    try {
      let sid = !forceNew ? sidRef.current : ''
      if (sid && !sessions.list?.getSnapshot?.()?.byId?.[sid]) {
        await sessions.refresh?.().catch(() => {})
        if (!sessions.list?.getSnapshot?.()?.byId?.[sid]) sid = ''
      }
      if (!sid) {
        let tpl = tplRef.current
        if (!tpl || !sessions.list?.getSnapshot?.()?.byId?.[tpl]) {
          tpl = await unwrapRemote(sessions.create({ cwd: workspaceDir }))
          if (tpl) {
            tplRef.current = tpl
            await apiPost('/assistant/template', { sessionId: tpl }).catch(() => {})
          }
        }
        let forked = ''
        if (tpl) {
          try {
            const r = await apiPost('/assistant/fork-side', { sessionId: tpl })
            if (r?.supported && r.sessionId) {
              forked = r.sessionId
              await sessions.refresh?.().catch(() => {})
            }
          } catch {}
        }
        sid = forked || await unwrapRemote(sessions.create({ cwd: workspaceDir }))
      }
      sidRef.current = sid
      await apiPost('/assistant/bind', { sessionId: sid })
      let ref
      try { ref = sessions.retain(sid, { source: RETAIN_SOURCE, facets: { conversation: true } }) }
      catch { await sessions.refresh?.(); ref = sessions.retain(sid, { source: RETAIN_SOURCE, facets: { conversation: true } }) }
      void ref?.ready?.catch?.(() => {})
      activeRef.current = ref
      setRefObj(ref)
      setStatus('ready')
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : String(err))
      setStatus('error')
    }
  }, [workspaceDir, SessionProvider, renderSlot, release, onNotify])

  useEffect(() => { if (workspaceDir) void boot(false) }, [workspaceDir])

  const sendText = useCallback(async (text) => {
    const content = String(text || '').trim()
    if (!content) return
    const ref = activeRef.current
    const sessions = runtime.ctx?.get?.('sessions')
    const sid = sidRef.current
    try {
      await ref?.ready?.catch?.(() => {})
      const sessionFace = (typeof sessions?.binding === 'function' && sid ? sessions.binding(sid)?.session : null) || ref?.session || ref
      if (typeof sessionFace?.prompt === 'function') {
        const res = await sessionFace.prompt([{ type: 'text', text: content }], 'queue')
        if (!res || res.ok !== false) return
      }
    } catch (err) {
      onNotify?.(`自动发送失败：${err instanceof Error ? err.message : String(err)}`)
    }
  }, [onNotify])

  return h('div', { className: 'g3d-ai-dock', style: { display: visible ? 'flex' : 'none' } },
    h('div', { style: { padding: '8px 12px', borderBottom: '1px solid rgba(128,128,128,0.18)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
      h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
        [
          '在当前模型上加一对发光赛博翅膀，并换成黑金配色',
          '切到高细分球体素模，用 Sculpt 雕刻笔刷捏出猫耳与五官并换红泥质感',
          '帮我直接创建一个 3D Q 版宇航员模型并渲染到左侧画布',
          '给当前模型写一个水晶折射 GLSL 着色器并直接应用',
        ].map((q, idx) => h('button', { key: idx, type: 'button', className: 'g3d-chip', style: { fontSize: 11.5, padding: '3px 8px' }, onClick: () => void sendText(q) }, q)),
      ),
      h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => void boot(true) }, '新对话'),
    ),
    h('div', { style: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' } },
      status === 'ready' && refObj
        ? h(SessionProvider, { session: refObj }, renderSlot('dsh3dMaker.conversation', {}))
        : h('div', { style: { margin: 'auto', padding: 24 } }, h('span', { className: 'g3d-sub' }, status === 'loading' ? '正在启动 AI 3D 助手…' : '当前宿主暂不支持内嵌对话')),
    ),
  )
}

function Studio3DPanel(props) {
  const { SessionProvider, renderSlot } = props ?? {}
  const [boot, setBoot] = useState(null)
  const [tab, setTab] = useState('studio') // studio | ai
  const [studioMode, setStudioMode] = useState('create') // create (AI对话创作) | sculpt (自由雕刻)
  const [inspectorTab, setInspectorTab] = useState('chat') // chat | material
  const [wideChat, setWideChat] = useState(false)
  const [savedModels, setSavedModels] = useState([])
  const [modelName, setModelName] = useState('Q版赛博小机器人')

  // Create mode scene spec + templates + selected part inspector
  const [sceneSpec, setSceneSpec] = useState(null)
  const [templates, setTemplates] = useState([])
  const [templateMap, setTemplateMap] = useState({})
  const [activeTemplateId, setActiveTemplateId] = useState('robot')
  const [selectedPartId, setSelectedPartId] = useState('')
  const liveVersionRef = useRef(0)
  const addCounterRef = useRef(0)

  // Embedded live AI 3D chat + Multi-Image Reference & Concept Art state
  const [chatInput, setChatInput] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const [refImages, setRefImages] = useState([]) // [{ id, label, dataUrl, previewUrl }]
  const [conceptPrompt, setConceptPrompt] = useState('')
  const [conceptBusy, setConceptBusy] = useState(false)
  const [imgCfgOpen, setImgCfgOpen] = useState(false)
  const [imgCfgDraft, setImgCfgDraft] = useState({ baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-image-1' })
  const fileInputRef = useRef(null)
  const [chatLog, setChatLog] = useState([
    { role: 'ai', text: '欢迎来到 3D 创作与雕刻工坊！你可以直接对话建模、上传多张参考图（正/侧/背）看图建 3D，或先让 AI 画三视图概念图再一键建模！' },
  ])

  // Sculpt state
  const [interactMode, setInteractMode] = useState('orbit') // orbit | sculpt
  const [brush, setBrush] = useState('draw')
  const [brushRadius, setBrushRadius] = useState(0.32)
  const [brushStrength, setBrushStrength] = useState(0.055)
  const [symmetryX, setSymmetryX] = useState(true)
  const [paintColor, setPaintColor] = useState('#38bdf8')
  const [meshStats, setMeshStats] = useState({ vertices: 0, triangles: 0 })
  const [undoCount, setUndoCount] = useState(0)
  const [redoCount, setRedoCount] = useState(0)

  // Material & Shader state
  const [activeMatId, setActiveMatId] = useState('gold')
  const [shaderId, setShaderId] = useState('pbr')
  const [baseColor, setBaseColor] = useState('#ffffff')
  const [rimColor, setRimColor] = useState('#38bdf8')
  const [metallic, setMetallic] = useState(0.72)
  const [roughness, setRoughness] = useState(0.28)
  const [lightAngle, setLightAngle] = useState(38)
  const [wireframe, setWireframe] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [customFrag, setCustomFrag] = useState(SHADER_PRESETS.pbr.frag)
  const [shaderErr, setShaderErr] = useState('')
  const [toast, setToast] = useState('')

  const canvasRef = useRef(null)
  const meshRef = useRef(null)
  const undoStackRef = useRef([])
  const redoStackRef = useRef([])
  const camRef = useRef({ yaw: 0.45, pitch: 0.22, distance: 3.6 })
  const glStateRef = useRef(null)
  const pointerRef = useRef({ down: false, mode: '', lastX: 0, lastY: 0, grabOrigin: null, grabDist: 3.4 })
  const liveParamsRef = useRef({})

  liveParamsRef.current = {
    studioMode, interactMode, brush, brushRadius, brushStrength, symmetryX, paintColor,
    shaderId, baseColor, rimColor, metallic, roughness, lightAngle, wireframe, autoRotate,
  }

  const notify = useCallback((msg) => {
    setToast(msg)
    setTimeout(() => setToast(prev => (prev === msg ? '' : prev)), 3200)
  }, [])

  const uploadMeshToGpu = useCallback((mesh) => {
    const st = glStateRef.current
    if (!st || !mesh) return
    const { gl, posBuf, normBuf, colBuf, idxBuf, wireBuf } = st
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf)
    gl.bufferData(gl.ARRAY_BUFFER, mesh.positions, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, normBuf)
    gl.bufferData(gl.ARRAY_BUFFER, mesh.normals, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf)
    gl.bufferData(gl.ARRAY_BUFFER, mesh.colors, gl.DYNAMIC_DRAW)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
    const wireIdx = buildWireIndices(mesh.indices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireBuf)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, wireIdx, gl.STATIC_DRAW)
    st.indexCount = mesh.indices.length
    st.wireCount = wireIdx.length
    setMeshStats({ vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3 })
  }, [])

  const pushUndo = useCallback(() => {
    const mesh = meshRef.current
    if (!mesh) return
    undoStackRef.current.push({
      pos: new Float32Array(mesh.positions),
      col: new Float32Array(mesh.colors),
      idx: new Uint16Array(mesh.indices),
      scene: sceneSpec ? JSON.parse(JSON.stringify(sceneSpec)) : null,
    })
    if (undoStackRef.current.length > 25) undoStackRef.current.shift()
    redoStackRef.current = []
    setUndoCount(undoStackRef.current.length)
    setRedoCount(0)
  }, [sceneSpec])

  const handleUndo = useCallback(() => {
    const mesh = meshRef.current
    if (!mesh || undoStackRef.current.length === 0) return
    redoStackRef.current.push({
      pos: new Float32Array(mesh.positions),
      col: new Float32Array(mesh.colors),
      idx: new Uint16Array(mesh.indices),
      scene: sceneSpec ? JSON.parse(JSON.stringify(sceneSpec)) : null,
    })
    const prev = undoStackRef.current.pop()
    const restored = finalizeMesh(modelName, prev.pos, prev.idx, prev.col)
    meshRef.current = restored
    if (prev.scene) setSceneSpec(prev.scene)
    uploadMeshToGpu(restored)
    setUndoCount(undoStackRef.current.length)
    setRedoCount(redoStackRef.current.length)
  }, [uploadMeshToGpu, modelName, sceneSpec])

  const handleRedo = useCallback(() => {
    const mesh = meshRef.current
    if (!mesh || redoStackRef.current.length === 0) return
    undoStackRef.current.push({
      pos: new Float32Array(mesh.positions),
      col: new Float32Array(mesh.colors),
      idx: new Uint16Array(mesh.indices),
      scene: sceneSpec ? JSON.parse(JSON.stringify(sceneSpec)) : null,
    })
    const next = redoStackRef.current.pop()
    const restored = finalizeMesh(modelName, next.pos, next.idx, next.col)
    meshRef.current = restored
    if (next.scene) setSceneSpec(next.scene)
    uploadMeshToGpu(restored)
    setUndoCount(undoStackRef.current.length)
    setRedoCount(redoStackRef.current.length)
  }, [uploadMeshToGpu, modelName, sceneSpec])

  const compileActiveShader = useCallback((fragSrc) => {
    const st = glStateRef.current
    if (!st) return
    try {
      const prog = compileProgram(st.gl, VERT_SHADER, fragSrc)
      if (st.mainProg) st.gl.deleteProgram(st.mainProg)
      st.mainProg = prog
      setShaderErr('')
    } catch (err) {
      setShaderErr(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const syncLiveToHost = useCallback((patch) => {
    void apiPost('/live-scene', patch).then(r => {
      if (r?.version) liveVersionRef.current = Math.max(liveVersionRef.current, Number(r.version))
    }).catch(() => {})
  }, [])

  const applySceneSpec = useCallback((spec, opts = {}) => {
    if (!spec || !Array.isArray(spec.parts)) return
    setSceneSpec(spec)
    if (spec.title) setModelName(spec.title)
    const mesh = buildSceneMesh(spec)
    meshRef.current = mesh
    uploadMeshToGpu(mesh)
    if (opts.syncHost !== false) {
      syncLiveToHost({ scene: spec, shaderId: opts.shaderId, material: opts.material })
    }
  }, [uploadMeshToGpu, syncLiveToHost])

  const loadTemplate = useCallback((tplId) => {
    const tpl = templateMap[tplId]
    if (!tpl) return
    pushUndo()
    setActiveTemplateId(tplId)
    setSelectedPartId('')
    const cloned = JSON.parse(JSON.stringify(tpl))
    if (cloned.shaderId) setShaderId(cloned.shaderId)
    if (cloned.material) {
      if (cloned.material.baseColor) setBaseColor(cloned.material.baseColor)
      if (cloned.material.rimColor) setRimColor(cloned.material.rimColor)
      if (cloned.material.metallic !== undefined) setMetallic(Number(cloned.material.metallic))
      if (cloned.material.roughness !== undefined) setRoughness(Number(cloned.material.roughness))
    }
    applySceneSpec(cloned, { shaderId: cloned.shaderId, material: cloned.material })
    notify(`已加载模板「${cloned.title}」，可直接拖拽旋转或让 AI 二次改造`)
  }, [templateMap, pushUndo, applySceneSpec, notify])

  const loadBaseMesh = useCallback((kind) => {
    pushUndo()
    const m = createBaseMesh(kind)
    meshRef.current = m
    setStudioMode('sculpt')
    setInteractMode('sculpt')
    uploadMeshToGpu(m)
    notify(`已切换雕刻素模：${m.name}`)
  }, [uploadMeshToGpu, pushUndo, notify])

  const applyMaterialPreset = (preset) => {
    setActiveMatId(preset.id)
    setShaderId(preset.shaderId)
    setBaseColor(preset.baseColor)
    setRimColor(preset.rimColor)
    setMetallic(preset.metallic)
    setRoughness(preset.roughness)
    if (SHADER_PRESETS[preset.shaderId]) {
      setCustomFrag(SHADER_PRESETS[preset.shaderId].frag)
    }
  }

  const switchStudioMode = (nextMode) => {
    setStudioMode(nextMode)
    setInteractMode(nextMode === 'sculpt' ? 'sculpt' : 'orbit')
    notify(nextMode === 'sculpt' ? '已进入自由雕刻模式（可直接雕刻当前模型或换素模）' : '已进入 AI 创作模式（左键 360° 旋转，对话框实时建模）')
  }

  // Compress uploaded image to <= 768px base64 dataURL for fast multimodal LLM transfer
  const readFileAsCompressedDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => resolve(String(reader.result || ''))
      img.onload = () => {
        const maxDim = 768
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height))
        const w = Math.max(1, Math.round(img.width * scale))
        const hPx = Math.max(1, Math.round(img.height * scale))
        const c = document.createElement('canvas')
        c.width = w; c.height = hPx
        c.getContext('2d').drawImage(img, 0, 0, w, hPx)
        resolve(c.toDataURL('image/jpeg', 0.85))
      }
      img.src = String(reader.result || '')
    }
    reader.readAsDataURL(file)
  })

  const handleUploadRefFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('image/')).slice(0, 4)
    if (files.length === 0) return
    const added = []
    for (const f of files) {
      const dataUrl = await readFileAsCompressedDataUrl(f)
      added.push({ id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, label: f.name.replace(/\.[^.]+$/, '').slice(0, 12), dataUrl, previewUrl: dataUrl })
    }
    setRefImages(prev => [...prev, ...added].slice(0, 4))
    notify(`已添加 ${added.length} 张参考图（最多支持 4 张）`)
  }

  const handleGenerateConceptArt = async () => {
    const text = String(conceptPrompt || chatInput).trim()
    if (!text) return notify('请先输入概念图描述，例如：穿宇航服的柴犬手办')
    setConceptBusy(true)
    try {
      const res = await apiPost('/ai/generate-concept', { prompt: text })
      const img = res.image
      setRefImages(prev => [...prev, { id: `c_${Date.now()}`, label: `概念图:${img.label || '3D'}`, dataUrl: img.dataUrl, previewUrl: img.previewUrl }].slice(-4))
      setChatLog(prev => [...prev, { role: 'ai', text: `🎨 已生成概念图「${text}」并加入参考图队列，点击「🚀 基于参考图建 3D」即可直接建模！` }])
      notify('概念图已生成，点击「基于参考图建 3D」即可建模！')
    } catch (err) {
      notify(err.message)
    } finally {
      setConceptBusy(false)
    }
  }

  const handleSaveImgCfg = async () => {
    try {
      const res = await apiPost('/ai/image-config', imgCfgDraft)
      setBoot(prev => prev ? { ...prev, imageProvider: res.imageProvider } : prev)
      setImgCfgOpen(false)
      notify('生图模型配置已保存')
    } catch (err) {
      notify(err.message)
    }
  }

  // Live AI Chat-to-3D Edit (works in BOTH Create and Sculpt modes, with optional multi-image refs!)
  const sendAi3dPrompt = async (overrideText = '') => {
    const text = String(overrideText || chatInput).trim()
    if ((!text && refImages.length === 0) || chatBusy) return
    const displayText = text || `基于 ${refImages.length} 张参考图生成 3D 模型`
    setChatInput('')
    const nextLog = [...chatLog, { role: 'user', text: `${displayText}${refImages.length ? ` [附 ${refImages.length} 张参考图]` : ''}` }]
    setChatLog(nextLog)
    setChatBusy(true)
    try {
      const res = await apiPost('/ai/edit', {
        mode: studioMode,
        prompt: text,
        currentScene: studioMode === 'create' ? sceneSpec : null,
        history: nextLog.slice(-6),
        images: refImages.map(im => ({ label: im.label, dataUrl: im.dataUrl })),
      })

      pushUndo()

      if (res.liveVersion) liveVersionRef.current = Math.max(liveVersionRef.current, Number(res.liveVersion))
      if (res.scene && Array.isArray(res.scene.parts) && res.scene.parts.length > 0) {
        applySceneSpec(res.scene, { syncHost: false })
      }
      if (Array.isArray(res.sculptOps) && res.sculptOps.length > 0 && meshRef.current) {
        for (const op of res.sculptOps) {
          const reps = Math.max(1, Math.min(8, Number(op.repeats || 1)))
          for (let r = 0; r < reps; r++) {
            sculptMeshStroke(meshRef.current, {
              hitPoint: op.hitPoint || [0, 0.5, 0.8],
              hitNormal: op.hitNormal || [0, 0.5, 0.8],
              brush: op.brush || 'draw',
              radius: Number(op.radius || 0.35),
              strength: Number(op.strength || 0.08),
              symmetryX: op.symmetryX !== false,
              paintRgb: hexToRgb01(op.paintColor || paintColor),
              grabDelta: op.grabDelta || [0, 0.15, 0],
            })
          }
        }
        uploadMeshToGpu(meshRef.current)
      }
      if (res.material && typeof res.material === 'object') {
        if (res.material.baseColor) setBaseColor(res.material.baseColor)
        if (res.material.rimColor) setRimColor(res.material.rimColor)
        if (res.material.metallic !== undefined) setMetallic(Number(res.material.metallic))
        if (res.material.roughness !== undefined) setRoughness(Number(res.material.roughness))
      }
      if (res.shaderId) {
        setShaderId(res.shaderId)
        if (res.shaderId === 'custom' && res.customFrag) {
          setCustomFrag(res.customFrag)
          compileActiveShader(res.customFrag)
        }
      }

      setChatLog(prev => [...prev, { role: 'ai', text: `${res.reply || '已完成 3D 修改'}（${res.source || 'ai'}）` }])
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setChatLog(prev => [...prev, { role: 'ai', text: `执行失败：${msg}` }])
      notify(msg)
    } finally {
      setChatBusy(false)
    }
  }

  // Bootstrap local models + templates + default AI creation scene
  useEffect(() => {
    void apiGet('/bootstrap').then(res => {
      setBoot(res)
      setSavedModels(res.models || [])
      setTemplates(res.templates || [])
      setTemplateMap(res.templateMap || {})
      if (res.liveVersion) liveVersionRef.current = Number(res.liveVersion)
      if (res.imageProvider) {
        setImgCfgDraft(prev => ({ ...prev, baseUrl: res.imageProvider.baseUrl || prev.baseUrl, model: res.imageProvider.model || prev.model }))
      }
      if (res.defaultScene) {
        applySceneSpec(res.defaultScene, { syncHost: false })
      }
    }).catch(() => {})
  }, [applySceneSpec])

  // Poll host live-scene when Native AI Assistant tab is active so dsh3d_* tool calls (scene + sculpt + material) update the 3D canvas immediately!
  useEffect(() => {
    if (tab !== 'ai') return undefined
    const timer = setInterval(() => {
      void apiGet(`/live-scene?since=${liveVersionRef.current}`).then(res => {
        if (!res?.changed) return
        liveVersionRef.current = Number(res.version || liveVersionRef.current)
        const events = Array.isArray(res.events) && res.events.length > 0
          ? res.events
          : (res.updatedBy === 'ai-tool' ? [{ type: 'scene', scene: res.scene, shaderId: res.shaderId, material: res.material, customFrag: res.customFrag }] : [])

        let toastMsg = ''
        for (const ev of events) {
          if (ev.type === 'scene' && ev.scene?.parts?.length) {
            pushUndo()
            applySceneSpec(ev.scene, { syncHost: false })
            toastMsg = `✨ AI 助手已实时更新 3D 模型「${ev.scene.title || '作品'}」`
          } else if (ev.type === 'base_mesh' && ev.kind) {
            pushUndo()
            const m = createBaseMesh(ev.kind)
            meshRef.current = m
            if (ev.title) setModelName(ev.title)
            else setModelName(m.name)
            uploadMeshToGpu(m)
            toastMsg = `🗿 AI 助手已切换 Sculpt 雕刻素模「${m.name}」`
          } else if (ev.type === 'sculpt' && Array.isArray(ev.ops) && ev.ops.length > 0 && meshRef.current) {
            pushUndo()
            for (const op of ev.ops) {
              const reps = Math.max(1, Math.min(8, Number(op.repeats || 1)))
              for (let r = 0; r < reps; r++) {
                sculptMeshStroke(meshRef.current, {
                  hitPoint: op.hitPoint || [0, 0.5, 0.8],
                  hitNormal: op.hitNormal || [0, 0.5, 0.8],
                  brush: op.brush || 'draw',
                  radius: Number(op.radius || 0.35),
                  strength: Number(op.strength || 0.08),
                  symmetryX: op.symmetryX !== false,
                  paintRgb: hexToRgb01(op.paintColor || paintColor),
                  grabDelta: op.grabDelta || [0, 0.15, 0],
                })
              }
            }
            uploadMeshToGpu(meshRef.current)
            toastMsg = `🗿 AI 助手已执行 ${ev.ops.length} 步 Sculpt 雕刻笔刷`
          }

          if (ev.material && typeof ev.material === 'object') {
            if (ev.material.baseColor) setBaseColor(ev.material.baseColor)
            if (ev.material.rimColor) setRimColor(ev.material.rimColor)
            if (ev.material.metallic !== undefined) setMetallic(Number(ev.material.metallic))
            if (ev.material.roughness !== undefined) setRoughness(Number(ev.material.roughness))
          }
          if (ev.shaderId) {
            setShaderId(ev.shaderId)
            if (ev.shaderId === 'custom' && ev.customFrag) {
              setCustomFrag(ev.customFrag)
              compileActiveShader(ev.customFrag)
            }
            if (!toastMsg) toastMsg = `🎨 AI 助手已应用着色器：${ev.shaderId}`
          }
        }
        if (toastMsg) notify(toastMsg)
      }).catch(() => {})
    }, 900)
    return () => clearInterval(timer)
  }, [tab, applySceneSpec, compileActiveShader, pushUndo, uploadMeshToGpu, paintColor, notify])

  // Initialize WebGL + 60fps render loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true })
    if (!gl) { notify('当前环境不支持 WebGL'); return }
    const posBuf = gl.createBuffer()
    const normBuf = gl.createBuffer()
    const colBuf = gl.createBuffer()
    const idxBuf = gl.createBuffer()
    const wireBuf = gl.createBuffer()
    const mainProg = compileProgram(gl, VERT_SHADER, SHADER_PRESETS.pbr.frag)
    const wireProg = compileProgram(gl, VERT_SHADER, WIRE_FRAG)

    glStateRef.current = { gl, posBuf, normBuf, colBuf, idxBuf, wireBuf, mainProg, wireProg, indexCount: 0, wireCount: 0 }
    if (!meshRef.current) meshRef.current = createBaseMesh('sphere')
    uploadMeshToGpu(meshRef.current)

    let rafId = 0
    const startTs = performance.now()

    const renderFrame = (now) => {
      const st = glStateRef.current
      if (!st) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(2, Math.floor(canvas.clientWidth * dpr))
      const hPx = Math.max(2, Math.floor(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== hPx) {
        canvas.width = w
        canvas.height = hPx
      }
      gl.viewport(0, 0, w, hPx)
      gl.enable(gl.DEPTH_TEST)
      gl.clearColor(0.06, 0.09, 0.16, 1.0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)

      const p = liveParamsRef.current
      const cam = camRef.current
      if (p.autoRotate && !pointerRef.current.down) cam.yaw += 0.008

      const { eye } = getCameraBasis(cam)
      const proj = mat4Perspective((42 * Math.PI) / 180, w / hPx, 0.1, 60)
      const view = mat4LookAt(eye, [0, 0, 0], [0, 1, 0])
      const mvp = mat4Mul(proj, view)

      const prog = st.mainProg
      gl.useProgram(prog)
      const bindAttr = (buf, attrName) => {
        const loc = gl.getAttribLocation(prog, attrName)
        if (loc >= 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buf)
          gl.enableVertexAttribArray(loc)
          gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0)
        }
      }
      bindAttr(st.posBuf, 'aPos')
      bindAttr(st.normBuf, 'aNormal')
      bindAttr(st.colBuf, 'aColor')

      const uMvp = gl.getUniformLocation(prog, 'uMVP')
      if (uMvp) gl.uniformMatrix4fv(uMvp, false, mvp)
      const set3f = (uName, arr) => { const loc = gl.getUniformLocation(prog, uName); if (loc) gl.uniform3f(loc, arr[0], arr[1], arr[2]) }
      const set1f = (uName, val) => { const loc = gl.getUniformLocation(prog, uName); if (loc) gl.uniform1f(loc, val) }

      const rad = (p.lightAngle * Math.PI) / 180
      set3f('uBaseColor', hexToRgb01(p.baseColor))
      set3f('uRimColor', hexToRgb01(p.rimColor))
      set3f('uLightDir', [Math.cos(rad) * 0.8, 0.85, Math.sin(rad) * 0.8])
      set3f('uCamPos', eye)
      set1f('uMetallic', p.metallic)
      set1f('uRoughness', p.roughness)
      set1f('uTime', (now - startTs) / 1000)

      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.idxBuf)
      gl.drawElements(gl.TRIANGLES, st.indexCount, gl.UNSIGNED_SHORT, 0)

      if (p.wireframe && st.wireProg) {
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
        gl.useProgram(st.wireProg)
        const wPosLoc = gl.getAttribLocation(st.wireProg, 'aPos')
        if (wPosLoc >= 0) {
          gl.bindBuffer(gl.ARRAY_BUFFER, st.posBuf)
          gl.enableVertexAttribArray(wPosLoc)
          gl.vertexAttribPointer(wPosLoc, 3, gl.FLOAT, false, 0, 0)
        }
        const wMvp = gl.getUniformLocation(st.wireProg, 'uMVP')
        if (wMvp) gl.uniformMatrix4fv(wMvp, false, mvp)
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, st.wireBuf)
        gl.drawElements(gl.LINES, st.wireCount, gl.UNSIGNED_SHORT, 0)
        gl.disable(gl.BLEND)
      }

      rafId = requestAnimationFrame(renderFrame)
    }

    rafId = requestAnimationFrame(renderFrame)
    return () => { cancelAnimationFrame(rafId); glStateRef.current = null }
  }, [uploadMeshToGpu, notify])

  useEffect(() => {
    if (shaderId !== 'custom' && SHADER_PRESETS[shaderId]) {
      compileActiveShader(SHADER_PRESETS[shaderId].frag)
    }
  }, [shaderId, compileActiveShader])

  const getNormalizedCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
    const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1)
    return { nx, ny, aspect: rect.width / Math.max(1, rect.height) }
  }

  const onPointerDown = (e) => {
    e.preventDefault()
    const p = liveParamsRef.current
    const isOrbit = p.studioMode === 'create' || e.button === 2 || e.button === 1 || e.altKey || p.interactMode === 'orbit'
    pointerRef.current.down = true
    pointerRef.current.lastX = e.clientX
    pointerRef.current.lastY = e.clientY

    if (isOrbit) { pointerRef.current.mode = 'orbit'; return }

    const { nx, ny, aspect } = getNormalizedCoords(e)
    const ray = screenToRay(nx, ny, aspect, camRef.current)
    const hit = raycastMesh(meshRef.current, ray.origin, ray.dir)
    if (!hit) { pointerRef.current.mode = 'orbit'; return }

    pointerRef.current.mode = 'sculpt'
    pointerRef.current.grabOrigin = hit.point
    pointerRef.current.grabDist = hit.t
    pushUndo()
    if (p.brush !== 'grab') {
      sculptMeshStroke(meshRef.current, {
        hitPoint: hit.point,
        hitNormal: hit.normal,
        brush: p.brush,
        radius: p.brushRadius,
        strength: p.brushStrength,
        symmetryX: p.symmetryX,
        paintRgb: hexToRgb01(p.paintColor),
      })
      uploadMeshToGpu(meshRef.current)
    }
  }

  const onPointerMove = (e) => {
    const ptr = pointerRef.current
    if (!ptr.down) return
    const dx = e.clientX - ptr.lastX
    const dy = e.clientY - ptr.lastY
    ptr.lastX = e.clientX
    ptr.lastY = e.clientY

    if (ptr.mode === 'orbit') {
      camRef.current.yaw -= dx * 0.0085
      camRef.current.pitch = Math.max(-1.45, Math.min(1.45, camRef.current.pitch + dy * 0.0085))
      return
    }

    const p = liveParamsRef.current
    const { nx, ny, aspect } = getNormalizedCoords(e)
    const ray = screenToRay(nx, ny, aspect, camRef.current)

    if (p.brush === 'grab' && ptr.grabOrigin) {
      const scale = ptr.grabDist * 0.0022
      const delta = [
        (ray.right[0] * dx - ray.up[0] * dy) * scale,
        (ray.right[1] * dx - ray.up[1] * dy) * scale,
        (ray.right[2] * dx - ray.up[2] * dy) * scale,
      ]
      sculptMeshStroke(meshRef.current, {
        hitPoint: ptr.grabOrigin,
        hitNormal: [0, 1, 0],
        brush: 'grab',
        radius: p.brushRadius,
        strength: p.brushStrength,
        symmetryX: p.symmetryX,
        grabDelta: delta,
      })
      ptr.grabOrigin = [ptr.grabOrigin[0] + delta[0], ptr.grabOrigin[1] + delta[1], ptr.grabOrigin[2] + delta[2]]
      uploadMeshToGpu(meshRef.current)
      return
    }

    const hit = raycastMesh(meshRef.current, ray.origin, ray.dir)
    if (!hit) return
    sculptMeshStroke(meshRef.current, {
      hitPoint: hit.point,
      hitNormal: hit.normal,
      brush: p.brush,
      radius: p.brushRadius,
      strength: p.brushStrength,
      symmetryX: p.symmetryX,
      paintRgb: hexToRgb01(p.paintColor),
    })
    uploadMeshToGpu(meshRef.current)
  }

  const onPointerUp = () => { pointerRef.current.down = false; pointerRef.current.mode = '' }
  const onWheel = (e) => { e.preventDefault(); camRef.current.distance = Math.max(1.6, Math.min(8.5, camRef.current.distance + e.deltaY * 0.0025)) }

  const updatePart = (partId, patch) => {
    if (!sceneSpec) return
    const next = { ...sceneSpec, parts: sceneSpec.parts.map(p => (p.id === partId ? { ...p, ...patch } : p)) }
    applySceneSpec(next)
  }

  const updatePartColor = (partId, color) => {
    pushUndo()
    updatePart(partId, { color })
  }

  const duplicatePart = (partId) => {
    if (!sceneSpec) return
    const src = sceneSpec.parts.find(p => p.id === partId)
    if (!src) return
    pushUndo()
    const copy = {
      ...JSON.parse(JSON.stringify(src)),
      id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: `${src.name || src.shape} 副本`,
      pos: [Number((src.pos[0] + 0.45).toFixed(2)), src.pos[1], src.pos[2]],
    }
    applySceneSpec({ ...sceneSpec, parts: [...sceneSpec.parts, copy] })
    setSelectedPartId(copy.id)
    notify(`已复制部件「${copy.name}」`)
  }

  const removePart = (partId) => {
    if (!sceneSpec) return
    pushUndo()
    const next = { ...sceneSpec, parts: sceneSpec.parts.filter(p => p.id !== partId) }
    applySceneSpec(next)
    if (selectedPartId === partId) setSelectedPartId('')
  }

  const addPrimitivePart = (shape) => {
    pushUndo()
    const base = sceneSpec || { title: modelName, parts: [] }
    const shapeNames = { sphere: '球体', box: '方块', cylinder: '圆柱', cone: '圆锥', torus: '圆环', capsule: '胶囊' }
    const visibleSlots = [
      [1.18, 0.35, 0],
      [-1.18, 0.35, 0],
      [0, 1.52, 0],
      [0, 0.35, 1.18],
      [0.92, 1.22, 0.42],
      [-0.92, 1.22, 0.42],
      [0.92, -0.45, 0.72],
      [-0.92, -0.45, 0.72],
    ]
    const palette = ['#22d3ee', '#facc15', '#f472b6', '#a855f7', '#34d399', '#fb923c']
    const idx = addCounterRef.current++
    const pos = visibleSlots[idx % visibleSlots.length]
    const color = palette[idx % palette.length]
    const newPart = {
      id: `p_${Date.now()}_${idx}`,
      name: `${shapeNames[shape] || shape}#${idx + 1}`,
      shape,
      pos: [...pos],
      scale: [0.36, 0.36, 0.36],
      rot: [0, 0, 0],
      color,
    }
    const next = { ...base, parts: [...base.parts, newPart] }
    applySceneSpec(next)
    setSelectedPartId(newPart.id)
    notify(`已添加「${newPart.name}」到模型外侧，可在下方微调位置与大小`)
  }

  const handleSaveModel = async () => {
    const mesh = meshRef.current
    if (!mesh) return
    try {
      const res = await apiPost('/models/save', {
        name: modelName.trim() || '我的 3D 作品',
        vertexCount: mesh.positions.length / 3,
        shaderId,
        material: { baseColor, rimColor, metallic, roughness, lightAngle },
        customFrag: shaderId === 'custom' ? customFrag : '',
        positions: Array.from(mesh.positions, v => Number(v.toFixed(4))),
        colors: Array.from(mesh.colors, v => Number(v.toFixed(3))),
        indices: Array.from(mesh.indices),
      })
      notify(`已保存模型「${res.name}」`)
      const b = await apiGet('/bootstrap')
      setSavedModels(b.models || [])
    } catch (err) {
      notify(err.message)
    }
  }

  const handleLoadModel = async (id) => {
    try {
      const res = await apiGet(`/models/load?id=${encodeURIComponent(id)}`)
      const m = res.model
      const loaded = finalizeMesh(m.name, m.positions, m.indices, m.colors)
      meshRef.current = loaded
      setModelName(m.name)
      if (m.material) {
        if (m.material.baseColor) setBaseColor(m.material.baseColor)
        if (m.material.rimColor) setRimColor(m.material.rimColor)
        if (m.material.metallic !== undefined) setMetallic(m.material.metallic)
        if (m.material.roughness !== undefined) setRoughness(m.material.roughness)
      }
      if (m.shaderId) setShaderId(m.shaderId)
      if (m.shaderId === 'custom' && m.customFrag) {
        setCustomFrag(m.customFrag)
        compileActiveShader(m.customFrag)
      }
      uploadMeshToGpu(loaded)
      notify(`已加载模型「${m.name}」`)
    } catch (err) {
      notify(err.message)
    }
  }

  const handleExportObj = () => {
    const mesh = meshRef.current
    if (!mesh) return
    const objText = serializeMeshToObj(mesh, modelName || 'dsh_3d_model')
    const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${(modelName || 'model').replace(/\s+/g, '_')}.obj`
    a.click()
    URL.revokeObjectURL(url)
    notify('已导出标准 .obj 3D 模型文件')
  }

  const handleExportPng = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const a = document.createElement('a')
    a.href = canvas.toDataURL('image/png')
    a.download = `${(modelName || 'model').replace(/\s+/g, '_')}.png`
    a.click()
    notify('已导出高清 PNG')
  }

  const setViewAngle = (yaw, pitch) => { camRef.current.yaw = yaw; camRef.current.pitch = pitch; setAutoRotate(false) }

  const selectedPart = (sceneSpec?.parts || []).find(p => p.id === selectedPartId) || null

  const quickPrompts = studioMode === 'create'
    ? [
      '给当前模型加一对赛博翅膀',
      '给当前模型戴上金色皇冠',
      '给当前模型加一个展示底座',
      '把当前模型改成赛博黑金配色',
      '换成全息霓虹着色器',
    ]
    : [
      '顶部对称捏出两个猫耳',
      '把模型整体拉高做成花瓶',
      '全局平滑圆润一下',
      '换成拉丝黄金材质',
      '换成动态熔岩着色器',
    ]

  return h('div', { className: 'g3d-root' },
    h('div', { className: 'g3d-head' },
      h('div', { className: 'g3d-brand' },
        h('span', { className: 'g3d-brand-ic' }, h(IconCube, { size: 15 })),
        h('span', null, '3D 雕刻工坊'),
      ),
      h('div', { className: 'g3d-tabs' },
        h('button', {
          type: 'button',
          className: `g3d-tab ${tab === 'studio' && studioMode === 'create' ? 'active' : ''}`,
          onClick: () => { setTab('studio'); switchStudioMode('create') },
        }, '✨ AI 创作模式'),
        h('button', {
          type: 'button',
          className: `g3d-tab ${tab === 'studio' && studioMode === 'sculpt' ? 'active' : ''}`,
          onClick: () => { setTab('studio'); switchStudioMode('sculpt') },
        }, '🗿 自由雕刻模式'),
        h('button', {
          type: 'button',
          className: `g3d-tab ${tab === 'ai' ? 'active' : ''}`,
          onClick: () => setTab('ai'),
        }, '🤖 原生 AI 助手'),
      ),
      h('div', { className: 'g3d-right' },
        h('input', { className: 'g3d-input', style: { width: 135 }, value: modelName, onChange: e => setModelName(e.target.value), placeholder: '作品名称' }),
        h('button', { type: 'button', className: 'g3d-btn', disabled: undoCount === 0, onClick: handleUndo }, `撤销 (${undoCount})`),
        h('button', { type: 'button', className: 'g3d-btn', disabled: redoCount === 0, onClick: handleRedo }, '重做'),
        h('button', { type: 'button', className: 'g3d-btn g3d-btn-primary', onClick: () => void handleSaveModel() }, '保存'),
        h('button', { type: 'button', className: 'g3d-btn', onClick: handleExportObj }, '导出 OBJ'),
        h('button', { type: 'button', className: 'g3d-btn', onClick: handleExportPng }, 'PNG'),
      ),
    ),

    h('div', { className: `g3d-workspace ${tab === 'ai' ? 'ai-split' : (wideChat ? 'wide-chat' : '')}` },
      // ===== LEFT RAIL: Adapts to Create Mode vs Sculpt Mode (hidden in Native AI split-view) =====
      h('div', { className: 'g3d-rail', style: { display: tab === 'studio' ? 'flex' : 'none' } },
        studioMode === 'create'
          ? h(React.Fragment, null,
            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' },
                h('span', null, `📦 预设模型模板 (${templates.length})`),
              ),
              h('div', { className: 'g3d-tpl-grid' },
                templates.map(tpl => h('button', {
                  key: tpl.id,
                  type: 'button',
                  className: `g3d-tpl-btn ${activeTemplateId === tpl.id ? 'active' : ''}`,
                  title: `${tpl.title}（${tpl.partCount}个部件）`,
                  onClick: () => loadTemplate(tpl.id),
                }, h('span', null, tpl.icon), h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, tpl.title.replace(/^Q版/, '')))),
              ),
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, '快速添加图元部件'),
              h('div', { className: 'g3d-brush-grid' },
                [
                  ['sphere', '+ 球体'],
                  ['box', '+ 方块'],
                  ['cylinder', '+ 圆柱'],
                  ['cone', '+ 圆锥'],
                  ['torus', '+ 圆环'],
                  ['capsule', '+ 胶囊'],
                ].map(([sh, lbl]) => h('button', { key: sh, type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => addPrimitivePart(sh) }, lbl)),
              ),
              h('button', {
                type: 'button',
                className: 'g3d-btn g3d-btn-xs g3d-btn-primary',
                style: { marginTop: 4 },
                onClick: () => switchStudioMode('sculpt'),
              }, '转入雕刻模式精修 →'),
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' },
                h('span', null, `部件清单 (${sceneSpec?.parts?.length || 0})`),
                h('span', { className: 'g3d-sub' }, '点击微调'),
              ),
              (sceneSpec?.parts || []).length === 0
                ? h('span', { className: 'g3d-sub' }, '选择上方模板或在右侧 AI 对话创作')
                : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' } },
                  sceneSpec.parts.map(pt => h('div', {
                    key: pt.id,
                    className: `g3d-part-item ${selectedPartId === pt.id ? 'active' : ''}`,
                    onClick: () => setSelectedPartId(pt.id === selectedPartId ? '' : pt.id),
                  },
                    h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 } }, pt.name || pt.shape),
                    h('input', {
                      type: 'color',
                      value: pt.color || '#e2e8f0',
                      onClick: e => e.stopPropagation(),
                      onChange: e => updatePartColor(pt.id, e.target.value),
                      style: { width: 22, height: 18, border: 'none', padding: 0, background: 'transparent' },
                    }),
                    h('button', {
                      type: 'button',
                      className: 'g3d-btn g3d-btn-xs',
                      onClick: e => { e.stopPropagation(); removePart(pt.id) },
                    }, '×'),
                  )),
                ),
              selectedPart
                ? h('div', { className: 'g3d-part-editor' },
                  h('div', { className: 'g3d-sec-title' },
                    h('span', { style: { color: '#06b6d4' } }, `微调：${selectedPart.name}`),
                    h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => duplicatePart(selectedPart.id) }, '复制'),
                  ),
                  [
                    ['位置 X', 0, -1.8, 1.8],
                    ['位置 Y', 1, -1.6, 1.8],
                    ['位置 Z', 2, -1.8, 1.8],
                  ].map(([lbl, axis, minV, maxV]) => h('div', { key: lbl, className: 'g3d-slider-row' },
                    h('div', { className: 'g3d-slider-head' }, h('span', null, lbl), h('span', null, Number(selectedPart.pos[axis] || 0).toFixed(2))),
                    h('input', {
                      className: 'g3d-range',
                      type: 'range',
                      min: minV,
                      max: maxV,
                      step: 0.05,
                      value: Number(selectedPart.pos[axis] || 0),
                      onChange: e => {
                        const np = [...selectedPart.pos]
                        np[axis] = Number(e.target.value)
                        updatePart(selectedPart.id, { pos: np })
                      },
                    }),
                  )),
                  h('div', { className: 'g3d-slider-row' },
                    h('div', { className: 'g3d-slider-head' }, h('span', null, '整体大小'), h('span', null, Number(selectedPart.scale[0] || 0.35).toFixed(2))),
                    h('input', {
                      className: 'g3d-range',
                      type: 'range',
                      min: 0.08,
                      max: 1.5,
                      step: 0.04,
                      value: Number(selectedPart.scale[0] || 0.35),
                      onChange: e => {
                        const v = Number(e.target.value)
                        const cur = selectedPart.scale || [0.35, 0.35, 0.35]
                        const ratio = (cur[0] || 0.35) > 0.01 ? v / (cur[0] || 0.35) : 1
                        updatePart(selectedPart.id, { scale: [v, Number((cur[1] * ratio).toFixed(2)), Number((cur[2] * ratio).toFixed(2))] })
                      },
                    }),
                  ),
                )
                : null,
            ),
          )
          : h(React.Fragment, null,
            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, '画布手势'),
              h('div', { className: 'g3d-brush-grid' },
                h('button', { type: 'button', className: `g3d-brush-btn ${interactMode === 'sculpt' ? 'active' : ''}`, onClick: () => setInteractMode('sculpt') }, '✏️ 雕刻'),
                h('button', { type: 'button', className: `g3d-brush-btn ${interactMode === 'orbit' ? 'active' : ''}`, onClick: () => setInteractMode('orbit') }, '🔄 旋转'),
              ),
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, 'Sculpt 雕刻笔刷'),
              h('div', { className: 'g3d-brush-grid' },
                [
                  ['draw', '⛰️ 推拉'],
                  ['carve', '🕳️ 凹陷'],
                  ['inflate', '🎈 膨胀'],
                  ['smooth', '💧 平滑'],
                  ['grab', '✋ 抓拉'],
                  ['pinch', '✂️ 捏合'],
                  ['paint', '🎨 上色'],
                ].map(([id, label]) => h('button', {
                  key: id,
                  type: 'button',
                  className: `g3d-brush-btn ${brush === id ? 'active' : ''}`,
                  onClick: () => { setBrush(id); setInteractMode('sculpt') },
                }, label)),
              ),
              h('div', { className: 'g3d-slider-row' },
                h('div', { className: 'g3d-slider-head' }, h('span', null, '笔刷半径'), h('span', null, brushRadius.toFixed(2))),
                h('input', { className: 'g3d-range', type: 'range', min: 0.12, max: 0.85, step: 0.02, value: brushRadius, onChange: e => setBrushRadius(Number(e.target.value)) }),
              ),
              h('div', { className: 'g3d-slider-row' },
                h('div', { className: 'g3d-slider-head' }, h('span', null, '笔刷强度'), h('span', null, Math.round(brushStrength * 1000))),
                h('input', { className: 'g3d-range', type: 'range', min: 0.01, max: 0.14, step: 0.005, value: brushStrength, onChange: e => setBrushStrength(Number(e.target.value)) }),
              ),
              h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' } },
                h('input', { type: 'checkbox', checked: symmetryX, onChange: e => setSymmetryX(e.target.checked) }),
                'X 轴镜像对称雕刻',
              ),
              brush === 'paint'
                ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                  h('span', { className: 'g3d-sub' }, '画笔色'),
                  h('input', { type: 'color', value: paintColor, onChange: e => setPaintColor(e.target.value), style: { width: 32, height: 24, border: 'none', background: 'transparent' } }),
                )
                : null,
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, '切换雕刻素模'),
              h('div', { className: 'g3d-brush-grid' },
                [
                  ['sphere', '高细分球体'],
                  ['box', '圆角方块'],
                  ['torus', '圆环体'],
                  ['cylinder', '花瓶圆柱'],
                  ['capsule', '胶囊体'],
                ].map(([k, label]) => h('button', { key: k, type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => loadBaseMesh(k) }, label)),
              ),
            ),
          ),

        savedModels.length > 0
          ? h('div', { className: 'g3d-sec' },
            h('div', { className: 'g3d-sec-title' }, `已保存作品 (${savedModels.length})`),
            savedModels.slice(0, 6).map(m => h('button', {
              key: m.id,
              type: 'button',
              className: 'g3d-btn g3d-btn-xs',
              style: { justifyContent: 'space-between' },
              onClick: () => void handleLoadModel(m.id),
            }, h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, m.name), h('span', { className: 'g3d-sub' }, `${m.vertexCount}v`))),
          )
          : null,
      ),

      // ===== CENTER: 360° WebGL Canvas =====
      h('div', { className: 'g3d-stage', onContextMenu: e => e.preventDefault() },
        h('canvas', {
          ref: canvasRef,
          className: `g3d-canvas ${studioMode === 'create' || interactMode === 'orbit' ? 'orbit-mode' : ''}`,
          onPointerDown,
          onPointerMove,
          onPointerUp,
          onPointerLeave: onPointerUp,
          onWheel,
        }),
        h('div', { className: 'g3d-hud-top' },
          h('div', { className: 'g3d-hud-pill' },
            h('span', { style: { color: '#22d3ee', fontWeight: 600 } }, studioMode === 'create' ? '✨ 创作模式' : '🗿 雕刻模式'),
            h('span', null, `顶点 ${meshStats.vertices}`),
            h('span', null, `三角面 ${meshStats.triangles}`),
          ),
          h('div', { className: 'g3d-hud-pill' },
            h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => setViewAngle(0, 0) }, '正视'),
            h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => setViewAngle(Math.PI / 2, 0) }, '侧视'),
            h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => setViewAngle(0, 1.35) }, '顶视'),
            h('button', { type: 'button', className: `g3d-btn g3d-btn-xs ${autoRotate ? 'g3d-btn-primary' : ''}`, onClick: () => setAutoRotate(v => !v) }, autoRotate ? '停止 360°' : '360° 展台'),
            h('button', { type: 'button', className: `g3d-btn g3d-btn-xs ${wireframe ? 'g3d-btn-primary' : ''}`, onClick: () => setWireframe(v => !v) }, '线框'),
          ),
        ),
        h('div', { className: 'g3d-hud-bottom' },
          h('div', { className: 'g3d-hud-pill' }, studioMode === 'create'
            ? '左键拖拽 360° 旋转查看 · 滚轮缩放 · 右侧对话框一句话创作/修改模型'
            : '左键在模型上雕刻/上色 · 右键或空白处 360° 旋转 · 右侧对话框也能直接指令改模'),
        ),
      ),

      // ===== RIGHT INSPECTOR: Live AI Chat + Materials & Shaders (hidden in Native AI split-view) =====
      h('div', { className: 'g3d-inspector', style: { display: tab === 'studio' ? 'flex' : 'none' } },
        h('div', { style: { display: 'flex', gap: 6, alignItems: 'center' } },
          h('div', { className: 'g3d-brush-grid', style: { flex: 1 } },
            h('button', { type: 'button', className: `g3d-brush-btn ${inspectorTab === 'chat' ? 'active' : ''}`, onClick: () => setInspectorTab('chat') }, '💬 AI 对话 & 参考图'),
            h('button', { type: 'button', className: `g3d-brush-btn ${inspectorTab === 'material' ? 'active' : ''}`, onClick: () => setInspectorTab('material') }, '🎨 材质 & 着色器'),
          ),
          h('button', {
            type: 'button',
            className: 'g3d-btn g3d-btn-xs',
            title: wideChat ? '恢复默认宽度' : '加宽右侧面板',
            onClick: () => setWideChat(v => !v),
          }, wideChat ? '收窄' : '加宽'),
        ),

        inspectorTab === 'chat'
          ? h(React.Fragment, null,
            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' },
                h('span', null, '🖼️ 参考图 / 先画概念图再建模'),
                h('div', { style: { display: 'flex', gap: 4 } },
                  h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => fileInputRef.current?.click() }, '+ 传多图'),
                  h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => setImgCfgOpen(v => !v) }, '生图设置'),
                ),
              ),
              h('input', {
                ref: fileInputRef,
                type: 'file',
                accept: 'image/*',
                multiple: true,
                style: { display: 'none' },
                onChange: e => { void handleUploadRefFiles(e.target.files); e.target.value = '' },
              }),
              imgCfgOpen
                ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 5 } },
                  h('input', { className: 'g3d-input', placeholder: 'Base URL (https://api.openai.com/v1)', value: imgCfgDraft.baseUrl, onChange: e => setImgCfgDraft({ ...imgCfgDraft, baseUrl: e.target.value }) }),
                  h('input', { className: 'g3d-input', type: 'password', placeholder: '生图 API Key', value: imgCfgDraft.apiKey, onChange: e => setImgCfgDraft({ ...imgCfgDraft, apiKey: e.target.value }) }),
                  h('div', { style: { display: 'flex', gap: 5 } },
                    h('input', { className: 'g3d-input', style: { flex: 1 }, placeholder: '模型 (gpt-image-1)', value: imgCfgDraft.model, onChange: e => setImgCfgDraft({ ...imgCfgDraft, model: e.target.value }) }),
                    h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs g3d-btn-primary', onClick: () => void handleSaveImgCfg() }, '保存'),
                  ),
                )
                : null,
              h('div', { style: { display: 'flex', gap: 5 } },
                h('input', {
                  className: 'g3d-input',
                  style: { flex: 1 },
                  disabled: conceptBusy,
                  placeholder: '先画 3D 概念图，如：宇航服柴犬手办…',
                  value: conceptPrompt,
                  onChange: e => setConceptPrompt(e.target.value),
                  onKeyDown: e => { if (e.key === 'Enter') void handleGenerateConceptArt() },
                }),
                h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', disabled: conceptBusy, onClick: () => void handleGenerateConceptArt() }, conceptBusy ? '画图中…' : '🎨 先画图'),
              ),
              refImages.length > 0
                ? h(React.Fragment, null,
                  h('div', { className: 'g3d-ref-grid' },
                    refImages.map(im => h('div', { key: im.id, className: 'g3d-ref-card' },
                      h('img', { src: im.previewUrl || im.dataUrl, alt: im.label }),
                      h('div', { className: 'g3d-ref-bar' },
                        h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, im.label),
                        h('button', { type: 'button', style: { border: 'none', background: 'transparent', color: '#f87171', cursor: 'pointer', padding: 0 }, onClick: () => setRefImages(prev => prev.filter(x => x.id !== im.id)) }, '×'),
                      ),
                    )),
                  ),
                  h('div', { style: { display: 'flex', gap: 5 } },
                    h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs g3d-btn-primary', style: { flex: 1 }, disabled: chatBusy, onClick: () => void sendAi3dPrompt(chatInput || '请根据这几张参考图还原 3D 模型') }, chatBusy ? '看图建模中…' : `🧊 基于 ${refImages.length} 张图建 3D`),
                    h('button', { type: 'button', className: 'g3d-btn g3d-btn-xs', onClick: () => setRefImages([]) }, '清空'),
                  ),
                )
                : h('div', { className: 'g3d-sub' }, `可上传多张正/侧/背参考图，或先点「🎨 先画图」再建模（生图状态：${boot?.imageProvider?.configured ? `已就绪·${boot.imageProvider.source}` : '需配置Key'}）`),
            ),

            h('div', { className: 'g3d-sec g3d-chat-sec' },
              h('div', { className: 'g3d-sec-title' },
                h('span', null, studioMode === 'create' ? '对话创作 / 修改 3D 模型' : '对话执行雕刻 / 换材质'),
                h('span', { className: 'g3d-sub' }, chatBusy ? '生成中…' : '实时生效'),
              ),
              h('div', { style: { display: 'flex', gap: 5, flexWrap: 'wrap' } },
                quickPrompts.map((q, i) => h('button', { key: i, type: 'button', className: 'g3d-chip', style: { fontSize: 11.5, padding: '3px 9px' }, disabled: chatBusy, onClick: () => void sendAi3dPrompt(q) }, q)),
              ),
              h('div', { className: 'g3d-chat-log' },
                chatLog.map((m, idx) => h('div', { key: idx, className: `g3d-msg ${m.role === 'user' ? 'g3d-msg-user' : 'g3d-msg-ai'}` }, m.text)),
              ),
              h('div', { style: { display: 'flex', gap: 6, alignItems: 'flex-end' } },
                h('textarea', {
                  className: 'g3d-textarea',
                  style: { flex: 1, minHeight: 54, maxHeight: 110, fontFamily: 'inherit', fontSize: 12.5 },
                  disabled: chatBusy,
                  placeholder: studioMode === 'create' ? '输入创作或修改要求（Enter 发送，Shift+Enter 换行）…' : '输入雕刻/材质/着色器修改指令（Enter 发送）…',
                  value: chatInput,
                  onChange: e => setChatInput(e.target.value),
                  onKeyDown: e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendAi3dPrompt() } },
                }),
                h('button', { type: 'button', className: 'g3d-btn g3d-btn-primary', style: { height: 54, padding: '0 14px' }, disabled: chatBusy, onClick: () => void sendAi3dPrompt() }, chatBusy ? '…' : '发送'),
              ),
            ),
          )
          : h(React.Fragment, null,
            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, '材质预设 (Material Presets)'),
              h('div', { className: 'g3d-mat-grid' },
                MATERIAL_PRESETS.map(p => h('button', {
                  key: p.id,
                  type: 'button',
                  className: `g3d-mat-card ${activeMatId === p.id ? 'active' : ''}`,
                  onClick: () => applyMaterialPreset(p),
                },
                  h('span', { className: 'g3d-swatch', style: { background: `radial-gradient(circle at 30% 30%, ${p.rimColor}, ${p.baseColor})` } }),
                  h('span', null, p.label),
                )),
              ),
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' }, '着色器与材质参数'),
              h('select', { className: 'g3d-select', value: shaderId, onChange: e => setShaderId(e.target.value) },
                Object.entries(SHADER_PRESETS).map(([id, s]) => h('option', { key: id, value: id }, s.name)),
                h('option', { value: 'custom' }, '自定义 GLSL 着色器'),
              ),
              h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 } },
                h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 } },
                  '基础色',
                  h('input', { type: 'color', value: baseColor, onChange: e => setBaseColor(e.target.value), style: { width: 28, height: 22, border: 'none', background: 'transparent' } }),
                ),
                h('label', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 } },
                  '边缘光',
                  h('input', { type: 'color', value: rimColor, onChange: e => setRimColor(e.target.value), style: { width: 28, height: 22, border: 'none', background: 'transparent' } }),
                ),
              ),
              h('div', { className: 'g3d-slider-row' },
                h('div', { className: 'g3d-slider-head' }, h('span', null, '金属度 (Metallic)'), h('span', null, metallic.toFixed(2))),
                h('input', { className: 'g3d-range', type: 'range', min: 0, max: 1, step: 0.02, value: metallic, onChange: e => setMetallic(Number(e.target.value)) }),
              ),
              h('div', { className: 'g3d-slider-row' },
                h('div', { className: 'g3d-slider-head' }, h('span', null, '粗糙度 (Roughness)'), h('span', null, roughness.toFixed(2))),
                h('input', { className: 'g3d-range', type: 'range', min: 0.05, max: 1, step: 0.02, value: roughness, onChange: e => setRoughness(Number(e.target.value)) }),
              ),
              h('div', { className: 'g3d-slider-row' },
                h('div', { className: 'g3d-slider-head' }, h('span', null, '主光角度'), h('span', null, `${lightAngle}°`)),
                h('input', { className: 'g3d-range', type: 'range', min: 0, max: 360, step: 5, value: lightAngle, onChange: e => setLightAngle(Number(e.target.value)) }),
              ),
            ),

            h('div', { className: 'g3d-sec' },
              h('div', { className: 'g3d-sec-title' },
                h('span', null, 'GLSL 片元着色器代码'),
                h('button', {
                  type: 'button',
                  className: 'g3d-btn g3d-btn-xs g3d-btn-primary',
                  onClick: () => { setShaderId('custom'); compileActiveShader(customFrag); notify('已热编译自定义 GLSL 着色器') },
                }, '编译应用'),
              ),
              h('textarea', { className: 'g3d-textarea', value: customFrag, onChange: e => setCustomFrag(e.target.value) }),
              shaderErr ? h('div', { style: { color: '#f87171', fontSize: 11, whiteSpace: 'pre-wrap' } }, shaderErr) : null,
            ),
          ),
      ),

      // ===== NATIVE AI ASSISTANT DOCK (Split-View beside the live 360° 3D Canvas!) =====
      h(Studio3DAssistantPane, {
        visible: tab === 'ai',
        workspaceDir: boot?.assistantWorkspaceDir || '',
        templateId: boot?.assistantTemplateSessionId || '',
        sessionId: boot?.assistantSessionId || '',
        SessionProvider,
        renderSlot,
        onNotify: notify,
      }),
    ),

    toast ? h('div', { className: 'g3d-toast' }, toast) : null,
  )
}

const exports = {}
exports.inject = ['slots', 'locale']
exports.apply = (ctx) => {
  runtime.ctx = ctx
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-3dmaker: locale')
  runtime.t = ctx.locale.bind(NS)
  ctx.effect(() => mountStyles(), 'dsh-3dmaker: styles')

  ctx.slots.inject('dsh3dMaker.conversation', () => ctx.slots.register({ name: 'dsh3dMaker.conversation' }, Studio3DConversation))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    children: { 'dsh3dMaker.conversation': { kind: 'single', scope: 'session' } },
  }, Studio3DPanel))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 25,
    label: () => runtime.t('panel.label'),
  }, IconCube))
}
return exports
