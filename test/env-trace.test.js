import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { envTrace } from '../src/index.js'
import { parseEnv } from '../src/files.js'
import { secret } from '../src/secrets.js'

const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))

/** Fixtures keep their .env files under another name, so that git and editors leave them alone. @param {string} name */
function fixture(name) {
  const dir = mkdtempSync(path.join(tmpdir(), 'env-trace-'))
  cpSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), dir, { recursive: true })
  for (const f of readdirSync(dir)) if (f.startsWith('dot-')) renameSync(path.join(dir, f), path.join(dir, `.${f.slice(4)}`))
  return dir
}
const names = (/** @type {{ name: string }[]} */ list) => list.map((v) => v.name)

test('knows what a Next.js app sends to the browser', () => {
  // Each of these was looked up in .next/static after a real build with Next 16.
  const r = envTrace(fixture('next-app'))
  assert.deepEqual(names(r.leaks), ['NEXT_PUBLIC_OPENAI_API_KEY'])
  assert.deepEqual(names(r.broken), ['API_URL', 'NEXT_PUBLIC_CDN'])
  assert.deepEqual(r.unknown.map((p) => `${p.file}:${p.line}`), ['components/basket.tsx:5'])
  assert.deepEqual(names(r.unset), ['DATABASE_POOL'])
  assert.deepEqual(names(r.unused), ['NEXT_PUBLIC_FLAG', 'OLD_THING'])
  assert.deepEqual(names(r.undocumented), ['DATABASE_POOL', 'NEXT_PUBLIC_OPENAI_API_KEY', 'RELEASE'])
  assert.deepEqual(r.variables.find((v) => v.name === 'DATABASE_URL')?.places.map((p) => p.browser), [false])
})

test('and a Vite app', () => {
  const r = envTrace(fixture('vite-app'))
  assert.deepEqual(names(r.broken), ['REACT_APP_NAME', 'STRIPE_KEY'])
  assert.deepEqual(names(r.leaks), [])
})

test('recognises secrets by what they look like, and leaves public keys alone', () => {
  const jwt = (/** @type {string} */ role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.c2ln`
  assert.match(secret('NEXT_PUBLIC_KEY', jwt('service_role')) ?? '', /service_role/)
  assert.equal(secret('NEXT_PUBLIC_SUPABASE_SECRET', jwt('anon')), null)
  assert.match(secret('VITE_PAY', `sk_${'live'}_x`) ?? '', /Stripe secret/)
  assert.equal(secret('VITE_STRIPE_PUBLISHABLE_KEY', `pk_${'live'}_x`), null)
  assert.equal(secret('VITE_SUPABASE_ANON_KEY', ''), null)
  assert.ok(secret('VITE_RESEND_API_KEY', ''))
})

test('reads .env files the way dotenv does', () => {
  const values = parseEnv('# c\nA=1 # one\nexport B="two # not a comment"\n\nC=\'x\'\nD=\nE="line\nbreak"\nF=last')
  assert.deepEqual([...values].map(([k, v]) => [k, v.value]), [['A', '1'], ['B', 'two # not a comment'], ['C', 'x'], ['D', ''], ['E', 'line\nbreak'], ['F', 'last']])
  assert.equal(values.get('F')?.line, 9)
})

test('notices secrets in git, and never prints a value', () => {
  const dir = fixture('next-app')
  const value = `sk_${'live'}_abcdefghijkl`
  writeFileSync(path.join(dir, '.env'), `STRIPE_SECRET_KEY=${value}\n`)
  execFileSync('git', ['init', '-q'], { cwd: dir })
  execFileSync('git', ['add', '-f', '.env'], { cwd: dir })
  assert.deepEqual(envTrace(dir).committed, ['.env'])
  for (const args of [[], ['--json'], ['--all'], ['STRIPE_SECRET_KEY']]) {
    const { stdout } = spawnSync(process.execPath, [cli, '--dir', dir, ...args], { encoding: 'utf8' })
    assert.ok(stdout.length > 50)
    assert.ok(!stdout.includes(value) && !stdout.includes('not-a-real-key') && !stdout.includes('internal.example'))
  }
  assert.equal(spawnSync(process.execPath, [cli, '--dir', dir, '--strict']).status, 1)
  assert.equal(spawnSync(process.execPath, [cli, '--dir', dir, 'NOPE']).status, 2)
})
