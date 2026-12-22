#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { UsageError, envTrace } from './index.js'

const HELP = `
  env-trace              what is wrong with the environment variables of the app in this folder
  env-trace <NAME>       where one of them is set, read and sent

  --dir <folder>         another folder
  --all                  list every variable
  --strict               exit with 1 if one is undefined in the browser, or a secret is public
  --json                 the result as JSON, without any values
`
const color = Boolean(process.env.FORCE_COLOR) || (process.stdout.isTTY && !process.env.NO_COLOR)
const paint = (/** @type {number} */ a, /** @type {number} */ b) => (/** @type {string | number} */ s) => (color ? `\x1b[${a}m${s}\x1b[${b}m` : String(s))
const bold = paint(1, 22), dim = paint(2, 22), red = paint(31, 39), yellow = paint(33, 39), green = paint(32, 39), cyan = paint(36, 39)

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { dir: { type: 'string', default: '.' }, all: { type: 'boolean' }, strict: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
  if (values.help) console.log(HELP)
  else {
    const report = envTrace(values.dir)
    if (positionals[0]) {
      const v = report.variables.find((x) => x.name === positionals[0])
      if (!v) throw new UsageError(`Nothing here sets or reads ${positionals[0]}.`)
      console.log(values.json ? JSON.stringify(v, null, 2) : one(v))
    } else console.log(values.json ? JSON.stringify(report, null, 2) : overview(report, Boolean(values.all)))
    if (values.strict && (report.leaks.length || report.broken.length || report.unknown.length)) process.exitCode = 1
  }
} catch (error) {
  if (!(error instanceof UsageError) && !/** @type {any} */ (error)?.code?.startsWith?.('ERR_PARSE_ARGS')) throw error
  console.error(`\n  ${/** @type {Error} */ (error).message}\n`)
  process.exitCode = 2
}

/** @param {import('./index.js').Variable} v */
function one(v) {
  const out = ['', `  ${bold(v.name)}  ${v.leak ? red(`public, and ${v.leak}`) : v.isPublic ? yellow('public: everyone can read it in your code') : green('stays on the server')}`, '']
  out.push(`  set in    ${v.setIn.join(', ') || dim('no .env file here')}${v.inExample === false ? dim('  (not in the example file)') : ''}`)
  v.places.forEach((p, i) => out.push(`  ${i ? '       ' : 'read in'}   ${p.file}:${p.line}  ${p.browser ? cyan('browser') : dim('server')}${p.problem ? `  ${red(p.problem)}` : ''}`))
  if (!v.places.length) out.push(`  read in   ${dim('nowhere in your source')}`)
  out.push('')
  return out.join('\n')
}

/** @param {string | null} text */
function sentence(text) {
  text = text?.replace(/^undefined in the browser(, because|\.) /, '') ?? null
  return text ? `${text[0].toUpperCase()}${text.slice(1)}${text.endsWith('…') ? '' : '.'}` : ''
}

/** @param {import('./index.js').Report} r @param {boolean} all */
function overview(r, all) {
  const used = r.variables.filter((v) => v.places.length)
  const out = ['', `  ${bold(r.name)}  ${used.length} variable${used.length === 1 ? '' : 's'}, ${used.filter((v) => v.places.some((p) => p.browser)).length} of them read in the browser`, '']
  const section = (/** @type {(s: string) => string} */ tint, /** @type {string} */ title, /** @type {string[]} */ lines) => { if (lines.length) out.push(`  ${tint(bold(title))}`, '', ...lines, '') }

  section(red, 'Secrets that everyone can read', r.leaks.flatMap((v) => [`  ${red('●')} ${bold(v.name)}  ${dim(v.places[0] ? `${v.places[0].file}:${v.places[0].line}` : v.setIn[0])}`, `    ${r.prefixes.find((p) => v.name.startsWith(p)) ?? 'The config'} puts it in the code your visitors download, and ${v.leak}.`, `    Rename it, and make a new key.`]))
  section(red, 'Undefined in the browser', [
    ...r.broken.flatMap((v) => [...new Map(v.places.filter((p) => p.problem).map((p) => [p.problem, p])).values()].flatMap((p) => [`  ${red('●')} ${bold(v.name)}  ${dim(`${p.file}:${p.line}`)}`, `    ${sentence(p.problem)}`])),
    ...r.unknown.flatMap((p) => [`  ${red('●')} ${bold('process.env[…]')}  ${dim(`${p.file}:${p.line}`)}`, `    ${sentence(p.problem)}`]),
  ])
  section(red, 'Committed to git', r.committed.map((f) => `  ${red('●')} ${bold(f)}  ${dim('holds secrets. Take it out of git and make new keys, because the old ones stay in the history')}`))
  section(yellow, 'Read, but not set in any .env file', r.unset.map((v) => `  ${yellow('●')} ${v.name}  ${dim(`${v.places[0].file}:${v.places[0].line}`)}`))
  section(yellow, 'Missing from the example file', r.undocumented.filter((v) => !r.unset.includes(v)).map((v) => `  ${yellow('●')} ${v.name}`))
  section(cyan, 'Set, but never read', r.unused.map((v) => `  ${cyan('●')} ${v.name}  ${dim(v.setIn.join(', ') || 'the example file')}`))
  if (all) section(green, 'Everything', used.map((v) => `  ${v.isPublic ? yellow('public') : green('server')}  ${v.name}  ${dim(v.places.map((p) => `${p.file}:${p.line}`).slice(0, 3).join(', '))}`))
  if (out.length === 3) out.push(`  ${green('✓')} Nothing wrong that I can see.`, '')
  return out.join('\n')
}
