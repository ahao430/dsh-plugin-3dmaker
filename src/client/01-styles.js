const NS = 'dsh-plugin-3dmaker'
const PANEL_ID = 'dsh-plugin-3dmaker'
const API_BASE = '/api/dsh-3dmaker'
const STYLE_ID = 'dsh-plugin-3dmaker-styles'
const RETAIN_SOURCE = 'dsh3dMakerAssistant'

const zh = { 'panel.label': '3D 雕刻工坊' }
const en = { 'panel.label': '3D Sculpt Studio' }
const runtime = { ctx: undefined, t: k => zh[k] ?? k }

const CSS_TEXT = `
.g3d-root { display:flex; flex-direction:column; height:100%; min-height:0; font-family:var(--dsw-font-sans, -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif); color:var(--dsw-alias-label-primary, #e5e7eb); background:var(--dsw-alias-bg-base, #0f172a); }
.g3d-root * { box-sizing:border-box; }
.g3d-head { display:flex; align-items:center; gap:10px; padding:8px 14px; border-bottom:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.22)); background:var(--dsw-alias-bg-layer-1, rgba(128,128,128,0.04)); flex-wrap:wrap; }
.g3d-brand { display:flex; align-items:center; gap:8px; font-weight:600; font-size:14px; }
.g3d-brand-ic { width:26px; height:26px; border-radius:7px; display:inline-flex; align-items:center; justify-content:center; background:linear-gradient(135deg,#06b6d4,#6366f1); color:#fff; }
.g3d-tabs { display:flex; gap:4px; }
.g3d-tab { height:30px; padding:0 11px; border-radius:6px; border:1px solid transparent; background:transparent; color:var(--dsw-alias-label-secondary,#9ca3af); font-size:12.5px; cursor:pointer; user-select:none; white-space:nowrap; display:inline-flex; align-items:center; gap:5px; }
.g3d-tab.active { background:rgba(6,182,212,0.14); color:#06b6d4; border-color:rgba(6,182,212,0.35); font-weight:500; }
.g3d-right { display:flex; align-items:center; gap:6px; margin-left:auto; flex-wrap:wrap; }

.g3d-workspace { flex:1; min-height:0; display:grid; grid-template-columns:236px minmax(0, 1fr) 420px; overflow:hidden; }
.g3d-workspace.wide-chat { grid-template-columns:220px minmax(0, 1fr) 520px; }
.g3d-workspace.ai-split { grid-template-columns:minmax(360px, 1fr) minmax(420px, 540px); }
@media (max-width:1100px) { .g3d-workspace { grid-template-columns:204px minmax(0, 1fr) 350px; } .g3d-workspace.ai-split { grid-template-columns:minmax(280px, 1fr) minmax(340px, 440px); } }
.g3d-rail { border-right:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); padding:10px; overflow-y:auto; display:flex; flex-direction:column; gap:10px; background:var(--dsw-alias-bg-layer-1, rgba(128,128,128,0.03)); }
.g3d-inspector { border-left:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); padding:12px; overflow-y:auto; display:flex; flex-direction:column; gap:10px; min-height:0; background:var(--dsw-alias-bg-layer-1, rgba(128,128,128,0.03)); }
.g3d-ai-dock { border-left:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); display:flex; flex-direction:column; min-height:0; min-width:0; background:var(--dsw-alias-bg-base, #0f172a); }

.g3d-stage { position:relative; min-width:0; min-height:0; background:radial-gradient(circle at 50% 42%, #1e293b 0%, #0b1120 100%); overflow:hidden; user-select:none; }
.g3d-canvas { width:100%; height:100%; display:block; cursor:crosshair; }
.g3d-canvas.orbit-mode { cursor:grab; }
.g3d-canvas.orbit-mode:active { cursor:grabbing; }
.g3d-hud-top { position:absolute; top:10px; left:12px; right:12px; display:flex; justify-content:space-between; align-items:center; pointer-events:none; gap:8px; flex-wrap:wrap; }
.g3d-hud-pill { pointer-events:auto; background:rgba(15,23,42,0.84); backdrop-filter:blur(8px); color:#f1f5f9; border:1px solid rgba(148,163,184,0.28); border-radius:999px; padding:4px 10px; font-size:11.5px; display:inline-flex; align-items:center; gap:6px; }
.g3d-hud-pill .g3d-btn { background:rgba(30,41,59,0.9); color:#f1f5f9; border-color:rgba(148,163,184,0.38); }
.g3d-hud-pill .g3d-btn:hover:not(:disabled) { background:rgba(6,182,212,0.22); color:#67e8f9; border-color:#06b6d4; }
.g3d-hud-pill .g3d-btn.g3d-btn-primary { background:#0891b2; color:#ffffff; border-color:#22d3ee; }
.g3d-hud-bottom { position:absolute; bottom:10px; left:12px; right:12px; display:flex; justify-content:space-between; align-items:center; pointer-events:none; gap:8px; flex-wrap:wrap; }

.g3d-sec { border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.18)); border-radius:8px; padding:9px 10px; display:flex; flex-direction:column; gap:7px; }
.g3d-sec-title { font-size:12px; font-weight:600; display:flex; align-items:center; justify-content:space-between; }
.g3d-sub { font-size:11.5px; color:var(--dsw-alias-label-tertiary,#6b7280); }

.g3d-btn { height:28px; padding:0 9px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); background:var(--dsw-alias-bg-base, transparent); color:inherit; font-size:12px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:4px; transition:all 0.14s; }
.g3d-btn:hover:not(:disabled) { border-color:#06b6d4; color:#06b6d4; }
.g3d-btn:disabled { opacity:0.45; cursor:not-allowed; }
.g3d-btn-primary { background:#0891b2; border-color:#0891b2; color:#fff; }
.g3d-btn-primary:hover:not(:disabled) { background:#06b6d4; border-color:#06b6d4; color:#fff; }
.g3d-btn-xs { height:24px; padding:0 7px; font-size:11.5px; }

.g3d-brush-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px; }
.g3d-brush-btn { height:32px; padding:0 7px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); background:transparent; color:inherit; font-size:12px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; user-select:none; }
.g3d-brush-btn.active { background:rgba(6,182,212,0.16); border-color:#06b6d4; color:#06b6d4; font-weight:600; }

.g3d-mat-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
.g3d-mat-card { padding:6px 8px; border-radius:7px; border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); background:transparent; color:inherit; font-size:11.5px; cursor:pointer; display:flex; align-items:center; gap:7px; text-align:left; }
.g3d-mat-card.active { border-color:#06b6d4; background:rgba(6,182,212,0.14); font-weight:600; }
.g3d-swatch { width:16px; height:16px; border-radius:999px; flex-shrink:0; border:1px solid rgba(255,255,255,0.35); }

.g3d-slider-row { display:flex; flex-direction:column; gap:2px; font-size:11.5px; }
.g3d-slider-head { display:flex; justify-content:space-between; }
.g3d-range { width:100%; accent-color:#06b6d4; }
.g3d-input, .g3d-select, .g3d-textarea { border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); background:var(--dsw-alias-bg-base, transparent); color:inherit; border-radius:6px; padding:4px 8px; font-size:12px; }
.g3d-input, .g3d-select { height:28px; }
.g3d-textarea { width:100%; min-height:135px; font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11.5px; line-height:1.45; resize:vertical; }
.g3d-chip { padding:4px 10px; border-radius:999px; border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); background:transparent; color:inherit; font-size:12px; cursor:pointer; }
.g3d-chip:hover { border-color:#06b6d4; color:#06b6d4; }
.g3d-chat-sec { flex:1; min-height:260px; display:flex; flex-direction:column; gap:8px; }
.g3d-chat-log { flex:1; min-height:160px; display:flex; flex-direction:column; gap:8px; overflow-y:auto; padding:4px 4px 4px 0; }
.g3d-msg { padding:8px 11px; border-radius:8px; font-size:12.5px; line-height:1.5; word-break:break-word; }
.g3d-msg-user { background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.32); align-self:flex-end; max-width:90%; }
.g3d-msg-ai { background:rgba(128,128,128,0.1); border:1px solid rgba(128,128,128,0.2); align-self:flex-start; max-width:96%; }
.g3d-part-item { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 7px; border-radius:6px; border:1px solid rgba(128,128,128,0.18); font-size:11.5px; cursor:pointer; transition:border-color 0.14s, background 0.14s; }
.g3d-part-item:hover { border-color:rgba(6,182,212,0.5); }
.g3d-part-item.active { border-color:#06b6d4; background:rgba(6,182,212,0.14); font-weight:600; }
.g3d-part-editor { border-top:1px dashed rgba(128,128,128,0.28); padding-top:8px; margin-top:4px; display:flex; flex-direction:column; gap:6px; }
.g3d-tpl-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:5px; }
.g3d-tpl-btn { height:30px; padding:0 6px; border-radius:6px; border:1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); background:transparent; color:inherit; font-size:11.5px; cursor:pointer; display:inline-flex; align-items:center; justify-content:flex-start; gap:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; user-select:none; }
.g3d-tpl-btn:hover { border-color:#06b6d4; color:#06b6d4; }
.g3d-tpl-btn.active { background:rgba(6,182,212,0.16); border-color:#06b6d4; color:#06b6d4; font-weight:600; }
.g3d-ref-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
.g3d-ref-card { position:relative; border:1px solid rgba(128,128,128,0.28); border-radius:8px; overflow:hidden; background:#0f172a; }
.g3d-ref-card img { width:100%; height:112px; object-fit:contain; display:block; background:#0f172a; }
.g3d-ref-bar { display:flex; align-items:center; justify-content:space-between; padding:3px 7px; font-size:11px; background:rgba(15,23,42,0.86); color:#e2e8f0; }
.g3d-toast { position:fixed; right:18px; bottom:18px; z-index:10000; padding:8px 14px; border-radius:7px; background:#0f172a; border:1px solid rgba(6,182,212,0.45); color:#fff; font-size:12.5px; }
`

function mountStyles() {
  if (typeof document === 'undefined') return () => {}
  if (!document.getElementById(STYLE_ID)) {
    const el = document.createElement('style')
    el.id = STYLE_ID
    el.textContent = CSS_TEXT
    document.head.appendChild(el)
  }
  return () => { document.getElementById(STYLE_ID)?.remove() }
}

function IconCube({ size = 16 } = {}) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
    h('path', { d: 'M12 2L21 7V17L12 22L3 17V7L12 2Z' }),
    h('path', { d: 'M12 22V12M12 12L21 7M12 12L3 7' }),
  )
}

function hexToRgb01(hex) {
  const clean = String(hex || '#ffffff').replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0')
  const num = parseInt(full.slice(0, 6), 16) || 0xffffff
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255]
}

async function apiGet(sub) {
  const res = await fetch(`${API_BASE}${sub}`, { headers: { accept: 'application/json' } })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) throw new Error(data.message || `HTTP ${res.status}`)
  return data
}

async function apiPost(sub, payload = {}) {
  const res = await fetch(`${API_BASE}${sub}`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) throw new Error(data.message || `HTTP ${res.status}`)
  return data
}

function unwrapRemote(result) {
  if (result && typeof result === 'object' && 'ok' in result) {
    if (!result.ok) throw new Error(result.error?.message || '宿主调用失败')
    return result.value
  }
  return result
}
