#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Fold the standalone build into one HTML file.
 *
 * The output is deliberately a fragment — title, styles, mount point, script —
 * with no <html>/<head>/<body> wrapper, because the host that serves it supplies
 * those. Opening it directly in a browser still works; browsers infer the
 * missing structure.
 */
const root = path.resolve(import.meta.dirname, '..')
const buildDir = path.join(root, 'dist-standalone')
const assetsDir = path.join(buildDir, 'assets')
const outFile = path.join(buildDir, 'ledgerline-demo.html')

const assets = readdirSync(assetsDir)
const jsFile = assets.find((name) => name.endsWith('.js'))
const cssFile = assets.find((name) => name.endsWith('.css'))
if (!jsFile) throw new Error('No JS bundle found — did `vite build --mode standalone` run?')

const js = readFileSync(path.join(assetsDir, jsFile), 'utf8')
const css = cssFile ? readFileSync(path.join(assetsDir, cssFile), 'utf8') : ''

// A literal </script> inside the bundle would close the tag early.
const safeJs = js.replace(/<\/script>/gi, '<\\/script>')

const html = `<title>Ledgerline</title>
<style>
${css}
</style>
<div id="root"></div>
<script type="module">
${safeJs}
</script>
`

mkdirSync(buildDir, { recursive: true })
writeFileSync(outFile, html)
const kb = (Buffer.byteLength(html) / 1024).toFixed(0)
console.log(`[standalone] ${path.relative(root, outFile)} — ${kb} kB, no external requests`)
