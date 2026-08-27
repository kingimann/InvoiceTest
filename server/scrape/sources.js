import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SOURCES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sources')

const REQUIRED = ['id', 'name', 'origin', 'strategy']
const STRATEGIES = new Set(['shopify', 'pages'])

/**
 * Sites to compare against are declared as JSON, not code, so adding one is an
 * edit to a config file rather than a deploy of a new parser.
 */
/** Config files may use {API_PORT} so the bundled demo shops follow the server. */
function substitute(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\{(\w+)\}/g, (match, key) =>
      key in vars ? String(vars[key]) : match,
    )
  }
  if (Array.isArray(value)) return value.map((entry) => substitute(entry, vars))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, substitute(entry, vars)]),
    )
  }
  return value
}

export function loadSources(dir = SOURCES_DIR, vars = {}) {
  let files
  try {
    files = readdirSync(dir).filter((name) => name.endsWith('.json'))
  } catch {
    return { sources: [], problems: [] }
  }

  const sources = []
  const problems = []
  for (const file of files.sort()) {
    const full = path.join(dir, file)
    let config
    try {
      // {query} is filled in per search, not here.
      config = substitute(JSON.parse(readFileSync(full, 'utf8')), vars)
    } catch (err) {
      problems.push(`${file}: not valid JSON (${err.message})`)
      continue
    }

    const missing = REQUIRED.filter((key) => !config[key])
    if (missing.length) {
      problems.push(`${file}: missing ${missing.join(', ')}`)
      continue
    }
    if (!STRATEGIES.has(config.strategy)) {
      problems.push(
        `${file}: strategy "${config.strategy}" is not one of ${[...STRATEGIES].join(', ')}`,
      )
      continue
    }
    try {
      // Normalise the origin so every URL we build off it is well formed.
      config.origin = new URL(config.origin).origin
    } catch {
      problems.push(`${file}: origin "${config.origin}" is not a valid URL`)
      continue
    }
    if (config.strategy === 'pages' && !config.search?.url) {
      problems.push(`${file}: the "pages" strategy needs search.url with a {query} placeholder`)
      continue
    }

    sources.push({
      currency: 'CAD',
      enabled: true,
      delayMs: 2000,
      maxProductPages: 6,
      defaultBrand: '',
      ...config,
      file,
    })
  }
  return { sources, problems }
}
