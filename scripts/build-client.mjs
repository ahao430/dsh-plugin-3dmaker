import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Script } from 'node:vm'

const rootDir = resolve(import.meta.dirname, '..')
const srcDir = join(rootDir, 'src', 'client')
const outFile = join(rootDir, 'client.js')
const manifest = JSON.parse(readFileSync(join(rootDir, 'package.json'), 'utf8'))
const pkgName = manifest.name

const parts = readdirSync(srcDir).filter(f => f.endsWith('.js')).sort()
const body = parts
  .map(file => {
    const code = readFileSync(join(srcDir, file), 'utf8').trimEnd()
    return `    // --- ${file} ---\n${code.split('\n').map(l => (l ? `    ${l}` : '')).join('\n')}`
  })
  .join('\n\n')

const output = `/**
 * ${pkgName} · Client Bundle (Generated from src/client/*.js)
 */
window.__ModuleLoader__.load({
  id: '${pkgName}',
  factory(require) {
    'use strict'
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef, useMemo } = React

${body}
  },
})
`

new Script(output, { filename: 'client.js' })
writeFileSync(outFile, output, 'utf8')
console.log(`Built ${outFile} (${parts.length} modules, ${(Buffer.byteLength(output) / 1024).toFixed(1)} KB) -> id="${pkgName}"`)
