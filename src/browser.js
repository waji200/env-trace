import path from 'node:path'
import { importsOf } from './imports.js'
import { findRoutes } from './routes.js'

/**
 * Which files end up in the browser.
 * @param {import('./project.js').Project} project
 * @returns {Set<string>}
 */
export function browserFiles(project) {
  const { graph } = project
  const directives = (/** @type {string} */ file) => graph.load(file)?.directives ?? []
  const targets = (/** @type {string} */ file) => {
    const mod = graph.load(file)
    return mod ? importsOf(mod).flatMap((i) => graph.resolve(file, i.source) ?? []) : []
  }
  /** @type {Set<string>} */
  const browser = new Set()
  /** @type {Set<string>} */
  const server = new Set()
  /** @param {string} start @param {boolean} inBrowser */
  const enter = (start, inBrowser) => {
    const queue = [{ file: start, inBrowser }]
    for (const next of queue) {
      const marks = directives(next.file)
      const client = marks.includes('use server') ? false : next.inBrowser || marks.includes('use client')
      const seen = client ? browser : server
      if (seen.has(next.file)) continue
      seen.add(next.file)
      for (const file of targets(next.file)) queue.push({ file, inBrowser: client })
    }
  }
  for (const route of findRoutes(project)) for (const { file } of route.files) enter(file, route.router === 'pages' && route.kind === 'page')
  for (const name of ['instrumentation-client', 'src/instrumentation-client']) {
    const file = graph.resolve(path.join(project.root, 'x'), `./${name}`)
    if (file) enter(file, true)
  }
  return browser
}
