import fs from 'node:fs'
import path from 'node:path'
import { browserFiles } from './browser.js'
import { envFiles } from './files.js'
import { ModuleGraph, parseModule, readJson, unwrap } from './modules.js'
import { loadProject, readAliases, UsageError } from './project.js'
import { readsIn } from './reads.js'
import { secret } from './secrets.js'
import { walk } from './imports.js'

export { UsageError }

/**
 * @typedef {{ file: string, line: number, browser: boolean, problem: string | null }} Place
 * @typedef {{ name: string, isPublic: boolean, places: Place[], setIn: string[], inExample: boolean | null, leak: string | null }} Variable
 */

const BUILT_IN = new Set(['NODE_ENV', 'MODE', 'DEV', 'PROD', 'SSR', 'BASE_URL', 'NEXT_RUNTIME', 'NEXT_PHASE', 'CI', 'PORT', 'HOME', 'PATH', 'TZ', 'npm_package_version', 'VERCEL', 'VERCEL_ENV', 'VERCEL_URL', 'VERCEL_REGION', 'VERCEL_BRANCH_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_GIT_COMMIT_SHA', 'NETLIFY', 'DEBUG', 'NO_COLOR', 'FORCE_COLOR'])

/** @param {string} dir */
export function envTrace(dir) {
  const root = path.resolve(dir)
  if (!fs.existsSync(root)) throw new UsageError(`There is no folder at ${root}`)
  const pkg = readJson(path.join(root, 'package.json')) ?? {}
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  const kind = deps.next ? 'next' : deps.vite ? 'vite' : 'node'
  const rel = (/** @type {string} */ file) => path.relative(root, file).split(path.sep).join('/')

  const project = kind === 'next' ? loadProject(root) : null
  const graph = project?.graph ?? new ModuleGraph({ root, aliases: readAliases(root) })
  const inBrowser = project ? browserFiles(project) : new Set()
  const { prefixes, inlined } = config(root, kind)
  const isPublic = (/** @type {string} */ name) => prefixes.some((p) => name.startsWith(p)) || inlined.has(name)

  const files = envFiles(root)
  const examples = files.filter((f) => f.example)
  /** @type {Map<string, Variable>} */
  const variables = new Map()
  /** @type {Place[]} */
  const unknown = []
  const variable = (/** @type {string} */ name) => {
    let v = variables.get(name)
    if (!v) {
      const setIn = files.filter((f) => !f.example && f.values.has(name)).map((f) => f.file)
      if (inlined.has(name)) setIn.push(`${kind}.config`)
      const value = files.flatMap((f) => (f.example ? [] : [f.values.get(name)?.value])).find(Boolean)
      v = { name, isPublic: isPublic(name), places: [], setIn, inExample: examples.length ? examples.some((f) => f.values.has(name)) : null, leak: isPublic(name) ? secret(name, value) : null }
      variables.set(name, v)
    }
    return v
  }

  for (const file of sources(root)) {
    const mod = graph.load(file)
    if (!mod) continue
    const browser = kind === 'next' ? inBrowser.has(file) : kind === 'vite' && /^(src|app|client|components|pages)\//.test(rel(file)) && !/(^|\/)(server|api|functions|supabase)\//.test(rel(file))
    for (const read of readsIn(mod)) {
      const place = { file: rel(file), line: read.line, browser, problem: browser ? problem(kind, read, isPublic, prefixes) : null }
      if (read.from === 'Deno.env' && /^SUPABASE_/.test(read.name ?? '')) continue // edge functions always have these
      if (read.name === null) { if (place.problem) unknown.push(place) }
      else if (!BUILT_IN.has(read.name) || place.problem) variable(read.name).places.push(place)
    }
  }
  for (const f of files) for (const name of f.values.keys()) variable(name)

  const list = [...variables.values()].sort((a, b) => a.name.localeCompare(b.name))
  return {
    root, name: pkg.name ?? path.basename(root), kind, prefixes, variables: list, unknown,
    leaks: list.filter((v) => v.leak && (v.places.some((p) => p.browser) || v.setIn.length)),
    broken: list.filter((v) => v.places.some((p) => p.problem)),
    unset: list.filter((v) => v.places.length && !v.setIn.length && files.some((f) => !f.example)),
    undocumented: list.filter((v) => v.places.length && v.inExample === false),
    unused: list.filter((v) => !v.places.length && !mentioned(root, v.name)),
    committed: files.filter((f) => f.tracked && !f.example && [...f.values].some(([name, { value }]) => value && secret(name, value))).map((f) => f.file),
    files: files.map((f) => f.file),
  }
}
/** @typedef {ReturnType<typeof envTrace>} Report */

/** @param {'next' | 'vite' | 'node'} kind @param {import('./reads.js').Read} read @param {(name: string) => boolean} isPublic @param {string[]} prefixes */
function problem(kind, read, isPublic, prefixes) {
  const { name, from, how } = read
  if (kind === 'vite') {
    if (from === 'process.env') return name === 'NODE_ENV' ? null : `undefined in the browser. Vite swaps process.env for an empty object when it builds. Use import.meta.env.${prefixes[0]}…`
    if (from !== 'import.meta.env' || name === null || BUILT_IN.has(name) || isPublic(name)) return null
    return `undefined in the browser, because the name doesn't start with ${prefixes.join(' or ')}`
  }
  if (from !== 'process.env' || name === 'NODE_ENV') return null
  if (how === 'computed') return 'undefined in the browser. Next.js replaces process.env.NAME while building, and can\'t when the name is only known later'
  if (name && !isPublic(name)) return "undefined in the browser, because the name doesn't start with NEXT_PUBLIC_"
  if (how === 'destructured') return 'undefined in the browser. Next.js only replaces process.env.NAME written out in full, not a destructured one'
  return null
}

/** Prefixes that make a variable public, and names the config hands to the browser itself. @param {string} root @param {string} kind */
function config(root, kind) {
  const inlined = new Set()
  let prefixes = kind === 'next' ? ['NEXT_PUBLIC_'] : kind === 'vite' ? ['VITE_'] : []
  for (const ext of ['ts', 'mts', 'mjs', 'js', 'cjs']) {
    const mod = parseModule(path.join(root, `${kind}.config.${ext}`))
    if (!mod) continue
    walk(mod.ast.program, (node) => {
      if (node.type !== 'ObjectProperty') return
      const value = unwrap(node.value)
      if (kind === 'next' && node.key.name === 'env' && value.type === 'ObjectExpression') for (const p of value.properties) inlined.add(p.key?.name ?? p.key?.value)
      if (kind === 'vite' && node.key.name === 'envPrefix') prefixes = (value.type === 'ArrayExpression' ? value.elements : [value]).map((/** @type {any} */ e) => e.value).filter(Boolean)
    })
  }
  return { prefixes, inlined }
}

/** Used outside of the source: a script, a Dockerfile, a workflow, a config. @param {string} root @param {string} name */
function mentioned(root, name) {
  const places = ['package.json', 'Dockerfile', 'docker-compose.yml', 'compose.yml', 'vercel.json', 'netlify.toml', 'supabase/config.toml', 'prisma/schema.prisma', '.npmrc', 'Makefile']
  const flows = path.join(root, '.github/workflows')
  if (fs.existsSync(flows)) places.push(...fs.readdirSync(flows).map((f) => `.github/workflows/${f}`))
  const word = new RegExp(`\\b${name.replaceAll('.', '\\.')}\\b`)
  return places.some((p) => fs.existsSync(path.join(root, p)) && word.test(fs.readFileSync(path.join(root, p), 'utf8')))
}

/** @param {string} root @returns {string[]} */
function sources(root) {
  /** @type {string[]} */
  const out = []
  const visit = (/** @type {string} */ dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || ['node_modules', 'dist', 'build', 'out', 'coverage', 'public', 'fixtures', '__tests__'].includes(e.name)) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) visit(full)
      else if (/\.[cm]?[jt]sx?$/.test(e.name) && !/\.(d|test|spec)\.[cm]?[jt]sx?$/.test(e.name) && /\benv\b/.test(fs.readFileSync(full, 'utf8'))) out.push(full)
    }
  }
  visit(root)
  return out.sort()
}
