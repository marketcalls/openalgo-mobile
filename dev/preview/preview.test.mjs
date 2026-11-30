// The web preview signs in with device sign-in (device-only design 5.6): serve.mjs proxies what
// the app's sign-in reaches to the mock, with the host the app addressed (the alias the page's
// shim sends to 127.0.0.1), so discovery's links name the alias (device sign-in design 4.3); and
// preview.sh starts the mock on its default, has it approve each code, and prints no key.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ALIAS = 'oa-preview.local'

/** A stand-in for the mock: it answers every request with what reached it. */
function echoServer() {
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => {
      body += c
    })
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      const { host, authorization } = req.headers
      res.end(JSON.stringify({ host, authorization, method: req.method, path: req.url, body }))
    })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

/** One request to the preview with the Host header given (node's http lets a test set it). */
function ask(port, path, o = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: o.method ?? 'GET',
        headers: { host: o.host ?? `127.0.0.1:${port}`, ...(o.headers ?? {}) },
      },
      (res) => {
        let text = ''
        res.on('data', (c) => {
          text += c
        })
        res.on('end', () =>
          resolve({ status: res.statusCode, type: res.headers['content-type'], text }),
        )
      },
    )
    req.on('error', reject)
    req.end(o.body)
  })
}

let upstream
let preview
let port
let root

before(async () => {
  upstream = await echoServer()
  root = mkdtempSync(join(tmpdir(), 'oa-preview-'))
  writeFileSync(join(root, 'index.html'), '<html><head></head><body>app</body></html>')
  preview = spawn(process.execPath, [join(here, 'serve.mjs')], {
    env: {
      ...process.env,
      ROOT: root,
      PORT: '0',
      UPSTREAM: `http://127.0.0.1:${upstream.address().port}`,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  port = await new Promise((resolve, reject) => {
    let out = ''
    preview.stdout.on('data', (c) => {
      out += c
      const m = /PREVIEW_READY http:\/\/127\.0\.0\.1:(\d+)/.exec(out)
      if (m) resolve(Number(m[1]))
    })
    preview.on('exit', (code) => reject(new Error(`serve.mjs exited ${code}`)))
  })
})

after(() => {
  preview?.kill()
  upstream?.close()
  if (root) rmSync(root, { recursive: true, force: true })
})

test('serve.mjs says the port it listens on', () => {
  assert.ok(port > 0)
})

test("the sign-in's routes reach the mock with the alias the app addressed as their Host", async () => {
  for (const [method, path] of [
    ['GET', '/.well-known/openalgo-device'],
    ['POST', '/oauth/device/code'],
    ['POST', '/oauth/device/token'],
    ['POST', '/oauth/device/revoke'],
    ['GET', '/auth/app-info'],
    ['POST', '/api/v1/funds'],
    ['GET', '/__mock/control'],
  ]) {
    const r = await ask(port, path, { method, body: method === 'POST' ? 'client_id=x' : undefined })
    assert.equal(r.status, 200, path)
    const seen = JSON.parse(r.text)
    assert.deepEqual(
      { host: seen.host, method: seen.method, path: seen.path },
      { host: `${ALIAS}:${port}`, method, path },
    )
    if (method === 'POST') assert.equal(seen.body, 'client_id=x', path)
  }
})

test('a request to another host keeps its Host, and its Authorization header goes through', async () => {
  const r = await ask(port, '/api/v1/funds', {
    method: 'POST',
    host: `192.168.1.20:${port}`,
    headers: { authorization: 'Bearer t' },
  })
  const seen = JSON.parse(r.text)
  assert.equal(seen.host, `192.168.1.20:${port}`)
  assert.equal(seen.authorization, 'Bearer t')
})

test("the app's own routes are the app: the approval page's /device and the onboarding steps", async () => {
  for (const path of ['/device?user_code=BCDF-GHJK', '/server', '/']) {
    const r = await ask(port, path)
    assert.match(r.type ?? '', /^text\/html/, path)
    assert.match(r.text, /<head><script>/, `${path} carries the alias shim`)
  }
})

test('preview.sh starts the mock on its default, approves each code on its first poll, and prints no key', () => {
  const sh = readFileSync(join(here, 'preview.sh'), 'utf8')
  // no profile forced: the tree's default (2.0.3.7), or one the caller names
  assert.match(sh, /\$\{PROFILE:\+"PROFILE=\$PROFILE"\}/)
  const commands = sh
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('#'))
    .join('\n')
  assert.ok(!/PROFILE=[0-9]/.test(commands), 'no profile forced')
  const ready = sh.indexOf('__mock/control" >/dev/null 2>&1 && break')
  const approve = sh.indexOf(`'{"deviceAutoApprove":{"afterPolls":1}}'`)
  assert.ok(ready > 0 && approve > ready, 'the approval is set once the mock answers')
  assert.ok(!/\bkey\b.*\bab\b|ab x32|apikey|API key/i.test(sh), 'no key in the steps')
  assert.match(sh, /Sign in with this device/)
  assert.match(sh, /refusing port \$p/)
})

test('preview.sh puts the chart runtime beside the DOM pages before it checks them, as export.mjs does', () => {
  const sh = readFileSync(join(here, 'preview.sh'), 'utf8')
  const exported = sh.indexOf('--output-dir "$OUT/android"')
  const copied = sh.indexOf('copyChartRuntime')
  const checked = sh.indexOf('node scripts/check-dom-export.mjs "$OUT/android"')
  const toWeb = sh.indexOf('cp -R "$OUT/android/www.bundle" "$OUT/web/www.bundle"')
  assert.ok(exported > 0 && copied > exported, 'copied after the android export')
  assert.ok(checked > copied, 'before the DOM export check, which wants chart-runtime/')
  assert.ok(toWeb > copied, 'so the web copy of www.bundle carries it too')
})
