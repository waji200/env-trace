import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

/** @typedef {{ file: string, example: boolean, tracked: boolean, values: Map<string, { line: number, value: string }> }} EnvFile */

const EXAMPLE = /\.(example|sample|template|dist|defaults)$/

/** Reads the .env files of a project. Values never leave this process. @param {string} root @returns {EnvFile[]} */
export function envFiles(root) {
  const names = fs.readdirSync(root).filter((n) => /^\.env(\.[\w.-]+)?$/.test(n) || /^(example|sample)\.env$/.test(n)).sort()
  const tracked = new Set(git(root))
  return names.filter((n) => fs.statSync(path.join(root, n)).isFile()).map((file) => ({
    file, example: EXAMPLE.test(file) || /^(example|sample)/.test(file), tracked: tracked.has(file), values: parseEnv(fs.readFileSync(path.join(root, file), 'utf8')),
  }))
}

/** @param {string} root @returns {string[]} */
function git(root) {
  try {
    return execFileSync('git', ['ls-files', '--', '.env*'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').filter(Boolean)
  } catch {
    return []
  }
}

/** @param {string} text */
export function parseEnv(text) {
  /** @type {Map<string, { line: number, value: string }>} */
  const values = new Map()
  let line = 1
  const pattern = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][\w.]*)[ \t]*=[ \t]*("(?:\\.|[^"\\])*"|'[^']*'|`[^`]*`|[^\n#]*)?.*$/gm
  let last = 0
  for (const m of text.matchAll(pattern)) {
    for (let i = last; i < m.index; i++) if (text[i] === '\n') line++
    last = m.index
    values.set(m[1], { line, value: (m[2] ?? '').trim().replace(/^(["'`])([\s\S]*)\1$/, '$2') })
  }
  return values
}
