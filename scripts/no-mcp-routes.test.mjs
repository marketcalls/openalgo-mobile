// Remote MCP stays untouched (device sign-in design 11, owner decision 11): the app never names an
// MCP route or MCP's OAuth discovery, so neither a request nor a token can reach one. Every
// non-test file under src/ is read whole, comments included. Device sign-in's own paths
// (/oauth/device/code|token|revoke) contain none of these strings.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const MCP_ROUTES = [
  '/mcp',
  '/oauth/authorize',
  '/oauth/token',
  '/oauth/revoke',
  '/oauth/register',
  '/oauth/jwks',
  'oauth-authorization-server',
  'oauth-protected-resource',
]

const isTest = (name) => /\.test\.[cm]?[jt]sx?$/.test(name) || name === '__snapshots__'

/** `file: route` for every non-test file under `dir` that names an MCP route. */
function offenders(dir) {
  const out = []
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      if (isTest(entry.name)) continue
      const p = join(d, entry.name)
      if (entry.isDirectory()) walk(p)
      else {
        const text = readFileSync(p, 'utf8')
        for (const route of MCP_ROUTES) {
          if (text.includes(route)) out.push(`${relative(dir, p)}: ${route}`)
        }
      }
    }
  }
  walk(dir)
  return out
}

test('no non-test file under src/ names a Remote MCP route or MCP discovery', () => {
  assert.deepEqual(offenders(join(root, 'src')), [])
})

test('the check fails on a file that names one, comments included; tests and device paths pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'no-mcp-routes-'))
  try {
    mkdirSync(join(dir, 'core', 'auth'), { recursive: true })
    // device sign-in's own paths are fine
    writeFileSync(
      join(dir, 'core', 'auth', 'ok.ts'),
      "export const P = ['/oauth/device/code', '/oauth/device/token', '/oauth/device/revoke']\n",
    )
    writeFileSync(join(dir, 'core', 'auth', 'bad.ts'), "export const T = origin + '/oauth/token'\n")
    writeFileSync(
      join(dir, 'core', 'auth', 'comment.ts'),
      '// reads /.well-known/oauth-protected-resource\n',
    )
    writeFileSync(join(dir, 'core', 'auth', 'mcp.ts'), 'fetch(`${origin}/mcp`)\n')
    writeFileSync(
      join(dir, 'core', 'auth', 'bad.test.ts'),
      "expect(url).not.toContain('/oauth/token')\n",
    )
    assert.deepEqual(offenders(dir).sort(), [
      'core/auth/bad.ts: /oauth/token',
      'core/auth/comment.ts: oauth-protected-resource',
      'core/auth/mcp.ts: /mcp',
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
