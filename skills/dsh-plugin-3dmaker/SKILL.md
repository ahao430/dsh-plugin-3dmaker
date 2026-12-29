---
name: dsh-plugin-3dmaker
description: 3D modeling, sculpting, and GLSL shader studio plugin (dsh-plugin-3dmaker) for DeepSeek Harness.
---

# 3D Maker (dsh-plugin-3dmaker)

When helping users author custom WebGL1 GLSL fragment shaders in 3D Maker, use these built-in varyings and uniforms:
- `varying vec3 vNormal;` (world-space normal)
- `varying vec3 vWorldPos;` (world-space position)
- `varying vec3 vColor;` (vertex paint / part color)
- `uniform vec3 uBaseColor;`, `uniform vec3 uRimColor;`, `uniform vec3 uLightDir;`, `uniform vec3 uCamPos;`
- `uniform float uMetallic;`, `uniform float uRoughness;`, `uniform float uTime;`
- Output `gl_FragColor = vec4(color, 1.0);`
