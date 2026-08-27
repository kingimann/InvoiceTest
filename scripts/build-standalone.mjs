#!/usr/bin/env node
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'

/**
 * Fold the standalone build into single HTML files.
 *
 * Two outputs, because the two places this gets hosted want different things:
 *
 *  - index.html         a complete document, for GitHub Pages or opening off disk.
 *  - ledgerline-demo.html  the same page as a fragment (no <html>/<head>/<body>),
 *                       for hosts that supply their own document wrapper.
 *
 * Both are fully inlined, so neither makes a single outbound request.
 */
const root = path.resolve(import.meta.dirname, '..')
const buildDir = path.join(root, 'dist-standalone')
const assetsDir = path.join(buildDir, 'assets')

const assets = readdirSync(assetsDir)
const jsFile = assets.find((name) => name.endsWith('.js'))
const cssFile = assets.find((name) => name.endsWith('.css'))
if (!jsFile) throw new Error('No JS bundle found — did `vite build --mode standalone` run?')

const js = readFileSync(path.join(assetsDir, jsFile), 'utf8')
const css = cssFile ? readFileSync(path.join(assetsDir, cssFile), 'utf8') : ''

// A literal </script> inside the bundle would close the tag early.
const safeJs = js.replace(/<\/script>/gi, '<\\/script>')

const DESCRIPTION =
  'Invoicing, double-entry reports and live supplier pricing — a browser demo with no server behind it.'

const fragment = `<title>Ledgerline</title>
<style>
${css}
</style>
<div id="root"></div>
<script type="module">
${safeJs}
</script>
`

const document = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Ledgerline — invoicing with live supplier pricing</title>
    <meta name="description" content="${DESCRIPTION}" />
    <style>
${css}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script type="module">
${safeJs}
    </script>
  </body>
</html>
`

mkdirSync(buildDir, { recursive: true })
writeFileSync(path.join(buildDir, 'ledgerline-demo.html'), fragment)
writeFileSync(path.join(buildDir, 'index.html'), document)
// Everything is inlined now; leaving the chunks behind would just be dead weight.
rmSync(assetsDir, { recursive: true, force: true })

const kb = (size) => `${(size / 1024).toFixed(0)} kB`
console.log(
  `[standalone] index.html ${kb(Buffer.byteLength(document))} · ` +
    `ledgerline-demo.html ${kb(Buffer.byteLength(fragment))} — no external requests`,
)
