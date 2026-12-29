# dsh-plugin-3dmaker

<p align="center">
  <img src="./assets/icon-180.png" width="96" height="96" alt="3D Maker Icon" />
</p>

A zero-dependency WebGL 3D modeling, sculpting, and GLSL shader studio plugin for **DeepSeek Harness (DSH)**.

零第三方依赖的 **DeepSeek Harness (DSH)** 3D 创作、实时雕刻与 GLSL 着色器工坊插件。

---

## Features / 核心功能

- **AI Chat-to-3D Creation Mode (AI 对话创作模式)**
  - Describe a 3D object or character in natural language and generate a multi-part 3D scene directly on the WebGL canvas using the DSH host LLM (with built-in procedural templates as fallback).
  - Iteratively refine existing 3D scenes via chat (add/remove/modify parts, adjust colors, switch materials/shaders) with full Undo/Redo support.
  - Interactive Parts Outliner to recolor, delete, or add primitives (`sphere`, `box`, `cylinder`, `cone`, `torus`, `capsule`), and one-click handoff into Sculpt Mode for fine detailing.
- **Multi-Image Reference & Concept-Art-to-3D (多图参考 & 先画概念图再建模)**
  - Upload up to 4 reference images (front/side/back/material) to guide multimodal vision-to-3D modeling.
  - Generate 3D turnaround concept art first via any OpenAI-compatible image generation endpoint (`/v1/images/generations`), then convert the concept art into a 3D model in one click.
- **Real-Time WebGL Sculpting Mode (自由 Sculpt 雕刻模式)**
  - 7 interactive 3D brushes: **Draw**, **Carve**, **Inflate**, **Smooth (Laplacian)**, **Grab**, **Pinch**, and **Vertex Paint**.
  - Configurable brush radius & strength, **X-axis mirror symmetry**, 5 high-resolution base meshes (Sphere, Rounded Box, Torus, Cylinder, Capsule), and chat-driven sculpt commands.
- **GLSL Shaders & Material Presets (着色器上色与材质预设)**
  - 6 built-in WebGL1 GLSL shaders: **PBR Lighting**, **ZBrush Red Clay**, **Anime Toon/Cel**, **Cyber Hologram**, **Normal Rainbow**, and **Procedural Lava**.
  - Live-editable custom GLSL fragment shader editor with instant hot-compilation and error reporting.
  - 8 one-click material presets (Red Clay, Brushed Gold, Liquid Chrome, Matte Ceramic, Jade, Cyber Hologram, Toon, Lava) plus live Metallic, Roughness, Base/Rim Color, Light Angle, and Wireframe controls.
- **360° Orbit Viewer, Local Save & Export (360° 拖拽旋转与导出)**
  - Smooth 360° orbit camera, zoom, quick orthographic-style angles (Front / Side / Top), and 360° turntable auto-rotate.
  - Save/load projects locally under `$DSH_HOME/dsh-3dmaker/models/`, export standard **`.obj`** 3D meshes (compatible with Blender / Three.js / Unity) and high-res **PNG** snapshots.

---

## Installation / 安装

### Via DSH CLI

```bash
dsh plugin add github:ahao430/dsh-plugin-3dmaker
```

Or install into the desktop profile explicitly:

```bash
dsh plugin --profile desktop add github:ahao430/dsh-plugin-3dmaker
```

### Local Development / 本地开发安装

```bash
git clone https://github.com/ahao430/dsh-plugin-3dmaker.git
cd dsh-plugin-3dmaker
npm run build:client
npm test
dsh plugin --profile desktop add link:$(pwd)
```

---

## Custom GLSL Fragment Shader Reference / 自定义着色器变量说明

In the **Materials & Shaders** tab, select **Custom GLSL Shader** and edit the fragment shader directly using these built-in varyings and uniforms:

| Symbol | Type | Description |
| --- | --- | --- |
| `vNormal` | `varying vec3` | World-space surface normal |
| `vWorldPos` | `varying vec3` | World-space vertex position |
| `vColor` | `varying vec3` | Per-vertex / per-part RGB color |
| `uBaseColor` | `uniform vec3` | Material base color |
| `uRimColor` | `uniform vec3` | Fresnel rim / accent color |
| `uLightDir` | `uniform vec3` | Key light direction |
| `uCamPos` | `uniform vec3` | Orbit camera world position |
| `uMetallic` | `uniform float` | Metallic factor (`0.0` – `1.0`) |
| `uRoughness` | `uniform float` | Roughness factor (`0.05` – `1.0`) |
| `uTime` | `uniform float` | Elapsed seconds for animated shaders |

---

## License

[MIT](./LICENSE)
