import { patternNames, unwrap } from './modules.js'
import { walk } from './imports.js'

/**
 * @typedef {{ name: string | null, line: number, from: 'process.env' | 'import.meta.env' | 'Deno.env', how: 'plain' | 'destructured' | 'computed' }} Read
 *   `name` is null when it is only known while the app runs: process.env[key]
 */

/** @param {any} node @returns {'process.env' | 'import.meta.env' | null} */
function envObject(node) {
  node = unwrap(node)
  if (!/^(Optional)?MemberExpression$/.test(node?.type ?? '') || node.computed || node.property.name !== 'env') return null
  const object = unwrap(node.object)
  if (object.type === 'Identifier' && object.name === 'process') return 'process.env'
  if (object.type === 'MetaProperty') return 'import.meta.env'
  // globalThis.process.env
  if (/MemberExpression$/.test(object.type) && object.property.name === 'process') return 'process.env'
  return null
}

/** Every environment variable a file reads. @param {import('./modules.js').Module} mod @returns {Read[]} */
export function readsIn(mod) {
  /** @type {Read[]} */
  const reads = []
  const line = (/** @type {any} */ n) => n.loc.start.line
  walk(mod.ast.program, (node) => {
    if (/^(Optional)?MemberExpression$/.test(node.type)) {
      const from = envObject(node.object)
      if (!from) return
      if (!node.computed) reads.push({ name: node.property.name, line: line(node), from, how: 'plain' })
      else if (node.property.type === 'StringLiteral') reads.push({ name: node.property.value, line: line(node), from, how: 'plain' })
      else reads.push({ name: null, line: line(node), from, how: 'computed' })
      return
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern') {
      const from = envObject(node.init)
      if (from) for (const { keys } of patternNames(node.id)) if (keys[0]) reads.push({ name: keys[0], line: line(node), from, how: 'destructured' })
      return
    }
    // Deno.env.get('KEY') in edge functions
    if (node.type === 'CallExpression' && /MemberExpression$/.test(node.callee.type) && node.callee.property.name === 'get') {
      const env = node.callee.object
      if (env?.property?.name === 'env' && env.object?.name === 'Deno') reads.push({ name: node.arguments[0]?.type === 'StringLiteral' ? node.arguments[0].value : null, line: line(node), from: 'Deno.env', how: 'plain' })
    }
  })
  return reads
}
