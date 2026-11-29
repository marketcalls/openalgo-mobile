// The Maestro flows may only tap ids the README lists, and every id the README lists must
// still exist in src/. A renamed testID then fails here, not in the CI emulator.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const e2e = join(root, 'e2e')

/** Backticked ids under "## Test IDs" in the README; `{X}` stands for a dynamic part. */
function readmeTemplates() {
  const text = readFileSync(join(e2e, 'README.md'), 'utf8')
  const section = text.split(/^## Test IDs$/m)[1]
  assert.ok(section, 'e2e/README.md has no "## Test IDs" section')
  const out = new Set()
  for (const m of section.matchAll(/`([a-z][A-Za-z0-9{}&_-]*)`/g)) out.add(m[1])
  return [...out]
}

const toRegExp = (template) =>
  new RegExp(
    `^${template
      .split(/\{[A-Za-z]+\}/)
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[A-Z0-9&_-]+')}$`,
  )

function flowIds() {
  const out = []
  for (const f of readdirSync(e2e).filter((n) => n.endsWith('.yaml'))) {
    const lines = readFileSync(join(e2e, f), 'utf8').split('\n')
    for (const [i, line] of lines.entries()) {
      const m = line.match(/^\s*(?:-\s*)?id:\s*['"]?([^'"\s#]+)['"]?\s*(?:#.*)?$/)
      if (m) out.push({ file: f, line: i + 1, id: m[1] })
    }
  }
  return out
}

test('every id in e2e/*.yaml matches a template in e2e/README.md', () => {
  const templates = readmeTemplates().map((t) => ({ t, re: toRegExp(t) }))
  const ids = flowIds()
  assert.ok(ids.length > 0, 'no ids found in the flows')
  const missing = ids.filter(({ id }) => !templates.some(({ re }) => re.test(id)))
  assert.deepEqual(
    missing.map((m) => `${m.file}:${m.line} ${m.id}`),
    [],
  )
})

test('every README template has its static prefix in src/', () => {
  const missing = []
  for (const t of readmeTemplates()) {
    const prefix = t.split('{')[0]
    try {
      execFileSync('grep', ['-rqF', '--', prefix, join(root, 'src')])
    } catch {
      missing.push(t)
    }
  }
  assert.deepEqual(missing, [])
})

// A link from outside the app never opens an order screen (src/app/+native-intent.tsx): on the
// device it would open the instrument sheet, so a flow reaches those screens through the UI.
test('no flow opens the ticket, modify or a GTT screen by link', () => {
  const offending = []
  for (const f of readdirSync(e2e).filter((n) => n.endsWith('.yaml'))) {
    const lines = readFileSync(join(e2e, f), 'utf8').split('\n')
    for (const [i, line] of lines.entries()) {
      if (/openLink|^\s*link:/.test(line) && /(order|gtt)(\/|%2f)/i.test(line)) {
        offending.push(`${f}:${i + 1} ${line.trim()}`)
      }
    }
  }
  assert.deepEqual(offending, [])
})

test('the trading flows and the mock control script exist and start from a clean app', () => {
  // onboarding-live.yaml launches with clearState itself
  assert.match(
    readFileSync(join(e2e, 'onboarding-live.yaml'), 'utf8'),
    /---\n- launchApp:\n\s+clearState: true/,
  )
  for (const f of ['trading-analyzer', 'trading-semiauto', 'depth-levels']) {
    const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    assert.match(text, /- runFlow: onboarding-live\.yaml/, `${f}: onboarding first`)
  }
  assert.match(readFileSync(join(e2e, 'scripts', 'mock.js'), 'utf8'), /__mock\/control/)
})

// A clearState launch kills the app its first launch showed, and Android kills that task's
// processes again about 1 s later ("Destroy timeout of remove-task"): a relaunch that starts in
// that second is killed with it, and the flow fails at server-url on the home screen (CI run
// 46091731232: optionchain-analyzer twice, gtt-analyzer). Each onboarding flow launches the app.
test('no flow launches the app before its onboarding flow does', () => {
  for (const f of ['onboarding-live', 'onboarding-polling', 'onboarding-device']) {
    const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    assert.match(text, /---\n(?:#.*\n)*- launchApp:\n\s+clearState: true/, `${f} launches`)
  }
  const offending = []
  for (const f of readdirSync(e2e).filter((n) => n.endsWith('.yaml'))) {
    const text = readFileSync(join(e2e, f), 'utf8')
    const onboarding = text.search(/- runFlow: onboarding-(?:live|polling|device)\.yaml/)
    if (onboarding < 0) continue
    if (/- launchApp\b/.test(text.slice(0, onboarding))) offending.push(f)
  }
  assert.deepEqual(offending, [])
})

// Maestro waits for the screen to settle before and after each tap, and after each swipe, up to the
// step's waitToSettleTimeoutMs. A screen the mock feeds 10 ticks a second never settles. In CI run
// 46091731232 each tap after depth-levels' onboarding took 27 to 31 s, and its ladder scroll used
// the whole 15 s timeout. A flow that reaches one of these live-ticking screens gives every tap and
// scroll after onboarding-live a 500 ms settle: the watchlist it starts on ticks too, and Maestro
// stops waiting once a screen settles, so the field costs nothing there. A string tapOn ("Tools")
// cannot take the field, so it is written with `text:`. Polling flows do not tick.
const TICKING_SCREENS = [
  ['id: depth-levels-20', 'the 20-level depth ladder'],
  ['id: tool-tile-ARBITRAGE', "Arbitrage's ranked list and trade sheet"],
  ['id: tool-tile-STRATEGYBUILDER', 'Strategy Builder, whose tool-net counts every tick'],
]

test('a flow on a live-ticking screen waits at most 500 ms to settle on each tap and scroll', () => {
  const checked = []
  const offending = []
  for (const f of readdirSync(e2e).filter((n) => n.endsWith('.yaml'))) {
    const text = readFileSync(join(e2e, f), 'utf8')
    const onboarding = text.indexOf('- runFlow: onboarding-live.yaml')
    if (onboarding < 0 || !TICKING_SCREENS.some(([step]) => text.includes(step))) continue
    checked.push(f)
    let line = text.slice(0, onboarding).split('\n').length
    for (const step of text.slice(onboarding).split(/\n(?=- )/)) {
      const lines = step.split('\n')
      const head = `${lines[0]} ${(lines[1] ?? '').trim()}`.trim()
      if (
        /^- (?:tapOn|scrollUntilVisible|swipe)\b/.test(step) &&
        !/\n\s+waitToSettleTimeoutMs: 500[ \t]*(?:#.*)?(?:\n|$)/.test(step)
      ) {
        offending.push(`${f}:${line} ${head}`)
      }
      line += lines.length
    }
  }
  assert.ok(checked.includes('depth-levels.yaml'), 'depth-levels reaches the 20-level ladder')
  assert.match(
    readFileSync(join(e2e, 'depth-levels.yaml'), 'utf8'),
    /- scrollUntilVisible:\n\s+element:\n\s+id: depth-bid-19/,
    'depth-levels scrolls the ladder to a row below the fold',
  )
  assert.deepEqual(offending, [])
})

// A header badge (GTT's, the chart's) shows the mode the tabs layout read on mount and on a
// foreground: set later, the flow would see LIVE.
for (const f of ['gtt-analyzer', 'chart-analyzer', 'optionchain-analyzer']) {
  test(`${f} sets analyzer mode before onboarding, so the first mode the app reads is ANALYZE`, () => {
    const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    const control = text.indexOf(`CONTROL: '{"analyzer":true}'`)
    const onboarding = text.indexOf('- runFlow: onboarding-live.yaml')
    assert.ok(control > 0 && onboarding > 0, 'both steps are in the flow')
    assert.ok(control < onboarding, 'the analyzer control comes before onboarding')
  })
}

// ux-bar T16-01 and T16-03: the tool flows check what the trader sees, not only that it loaded.
test('tools-maxpain checks the layout probe and screenshots Max Pain, then GEX and its table', () => {
  const text = readFileSync(join(e2e, 'tools-maxpain.yaml'), 'utf8')
  const at = (s) => {
    const i = text.indexOf(s)
    assert.ok(i >= 0, `tools-maxpain has ${s}`)
    return i
  }
  const layout = '- assertVisible:\n    id: tool-layout\n    text: "overflow 0"'
  // the label alone: it and the strike are two text nodes in the WebView (run 46239801260)
  const maxPain = at('visible: "Max Pain:.*"')
  const firstLayout = at(layout)
  assert.ok(maxPain < firstLayout && firstLayout < at('- takeScreenshot: tools-maxpain'))
  const gex = at('id: tool-tile-GEX')
  assert.ok(at('visible: "Net GEX: .*"') > gex)
  assert.ok(text.indexOf(layout, gex) > gex, 'the layout probe again on GEX')
  assert.match(text, /- scrollUntilVisible:\n\s+element: "GEX Table"\n\s+direction: DOWN/)
  assert.ok(at('- takeScreenshot: tools-gex-table') > at('element: "GEX Table"'))
})

test('optionchain-analyzer checks BUY and SELL with no scroll and the chips after a ladder swipe', () => {
  const text = readFileSync(join(e2e, 'optionchain-analyzer.yaml'), 'utf8')
  const at = (s) => {
    const i = text.indexOf(s)
    assert.ok(i >= 0, `optionchain-analyzer has ${s}`)
    return i
  }
  // once the chain opens, nothing scrolls before the ATM call and the leg sheet's two sides
  const sell = at('- assertVisible:\n    id: oc-leg-sell')
  const opened = at('- tapOn:\n    id: tool-tile-OPTIONCHAIN')
  assert.ok(!/scrollUntilVisible|swipe/.test(text.slice(opened, sell)))
  assert.ok(
    at('- assertVisible:\n    id: oc-leg-buy') < sell && sell < at('- takeScreenshot: oc-leg'),
  )
  const swipe = at('- swipe:\n    from:\n      id: oc-ladder\n    direction: UP')
  assert.ok(at('- assertVisible:\n    id: oc-expiry-0') > swipe)
})

test('CI runs the phone pass: the tool flows again at 360 dp, dark, font 1.3, reset in a trap', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const script = ci.slice(
    ci.indexOf('cat > "$RUNNER_TEMP/e2e.sh" <<\'SCRIPT\''),
    ci.indexOf('          SCRIPT\n'),
  )
  const at = (s, from = 0) => {
    const i = script.indexOf(s, from)
    assert.ok(i >= 0, `the e2e script has ${s}`)
    return i
  }
  const trap = at('trap phone_reset EXIT')
  for (const reset of [
    'adb shell wm density reset',
    'adb shell cmd uimode night no',
    'adb shell settings put system font_scale 1.0',
  ]) {
    assert.ok(at(reset) < trap, `phone_reset runs ${reset}`)
  }
  const set = [
    'adb shell wm density 480',
    'adb shell cmd uimode night yes',
    'adb shell settings put system font_scale 1.3',
  ].map((s) => at(s, trap))
  const pass = at('PASS=360-dark-1.3x', trap)
  assert.ok(set.every((i) => i < pass))
  assert.ok(at('run_flow tools-maxpain', pass) < at('run_flow optionchain-analyzer', pass))
  // plan F's two basket flows join it (ux-bar T16F-03), each from a reset mock, before the reset
  const reset = at('phone_reset\n          trap - EXIT', pass)
  for (const f of ['tools-strategy-basket', 'arbitrage-analyzer']) {
    const run = at(`reset_mock\n          run_flow ${f}`, pass)
    assert.ok(run < reset, `${f} runs in the phone pass`)
  }
  // after the default run of the same flows
  assert.ok(at('run_flow optionchain-analyzer') < trap)
  // the screenshots reach the artifact on a green run too
  assert.match(script, /mv "\$shot" "\$DEBUG\/shots\//)
  assert.match(ci, /- name: Upload the e2e debug output\n\s+if: always\(\)/)
})

test('the part F tool flows set analyzer before onboarding, never launch twice, and CI runs them', () => {
  for (const f of ['tools-strategy-basket', 'arbitrage-analyzer']) {
    const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    assert.ok(!/launchApp/.test(text), `${f} leaves the launch to onboarding-live`)
    assert.ok(
      text.indexOf('"analyzer":true') >= 0 &&
        text.indexOf('"analyzer":true') < text.indexOf('runFlow: onboarding-live.yaml'),
      `${f} sets analyzer before onboarding`,
    )
    assert.match(text, /Sandbox · 2 of 2 legs placed/)
  }
  // tools-polling waits for a second polled reply, then the page's own feed state (SB-8): tool-net
  // counts what native passed through, not what the page drew
  const polling = readFileSync(join(e2e, 'tools-polling.yaml'), 'utf8')
  const second = polling.indexOf('text: "ticks 0 polls ([2-9]|[1-9]\\\\d+)"')
  assert.ok(second > 0, 'tools-polling waits for a second poll')
  assert.ok(polling.indexOf('visible: "Prices: (Live|Refreshing|Stale)"') > second)
  const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  const at = (s, from = 0) => {
    const i = ci.indexOf(s, from)
    assert.ok(i >= 0, `ci has ${s}`)
    return i
  }
  const oc = at('run_flow optionchain-analyzer')
  const sb = at('run_flow tools-strategy-basket', oc)
  const arb = at('run_flow arbitrage-analyzer', sb)
  const off = at('start_mock off', arb)
  assert.ok(at('run_flow tools-polling', off) > off)
})

/** The steps of a flow after its onboarding, one string each, as written. */
function stepsOf(f) {
  const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
  return text
    .slice(text.indexOf('- runFlow: onboarding-'))
    .split(/\n(?=- )/)
    .map((s) => s.replace(/\n\s*#.*$/gm, '').trim())
}

/** The index of the first step at or after `from` that holds every one of `parts`. */
function stepAt(steps, parts, from = 0) {
  const i = steps.findIndex((s, k) => k >= from && parts.every((p) => s.includes(p)))
  assert.ok(i >= 0, `a step with ${parts.join(' and ')} after step ${from}`)
  return i
}

// ux-bar T16F-01 against the pinned page: the builder opens on Bullish templates and lists only the
// chosen direction's, and a template card opens its dialog, whose Add Strategy adds the legs.
test('tools-strategy-basket reaches Short Straddle through Neutral and its search, adds it, and executes it (T16F-01)', () => {
  const steps = stepsOf('tools-strategy-basket')
  const ready = stepAt(steps, ['- extendedWaitUntil:', 'id: tool-ready'])
  // the chain has loaded before a template is picked; the probes read 0 (as tools-maxpain's)
  const prices = stepAt(steps, ['visible: "Prices: (Live|Stale)"'], ready)
  const layout = stepAt(steps, ['id: tool-layout', 'text: "overflow 0"'], ready)
  const csp = stepAt(steps, ['- assertVisible:', 'id: tool-csp', 'text: "violations 0"'], ready)
  const neutral = stepAt(steps, ['- tapOn:', 'text: "Neutral.*"'], ready)
  assert.ok(prices < neutral && layout < neutral && csp < neutral)
  // at 360 dp and font 1.3 the chips are below the fold: scrolled to first
  assert.equal(stepAt(steps, ['- scrollUntilVisible:', 'text: "Neutral.*"'], ready), neutral - 1)
  const search = stepAt(steps, ['- tapOn:', 'text: "Search strategy.*"'], neutral)
  assert.equal(steps[search + 1], '- inputText: Short Straddle')
  // the card: its text runs past the name, so the search field holding the name is not it
  const card = stepAt(steps, ['- tapOn:', 'text: ".*Short Straddle.+"'], search)
  const add = stepAt(steps, ['- tapOn:', 'text: "Add Strategy"', 'enabled: true'], card)
  const scroll = stepAt(steps, ['- scrollUntilVisible:', 'text: "Execute"'], add)
  const execute = stepAt(steps, ['- tapOn:', 'text: "Execute"\n'], scroll)
  const dialog = stepAt(steps, ['- tapOn:', 'text: "Execute \\\\(2\\\\)"'], execute)
  const review = stepAt(steps, ['- extendedWaitUntil:', 'id: basket-review'], dialog)
  // a press the emulator read as a long press is made once more: the press and the wait for the
  // review are one retry block
  assert.equal(review, dialog)
  assert.match(steps[dialog], /^- retry:\n\s+maxRetries: 1\n\s+commands:\n\s+- tapOn:/)
  // BR-1: Confirm in view with no scroll, then the screenshot the phone pass names basket-review
  const confirm = stepAt(steps, ['- assertVisible:', 'id: basket-confirm'], review)
  assert.ok(!steps.slice(review, confirm).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  const shot = stepAt(steps, ['- takeScreenshot: basket-review'], confirm)
  const placed = stepAt(steps, ['Sandbox · 2 of 2 legs placed'], shot)
  assert.ok(stepAt(steps, ['id: basket-done'], placed) > placed)
})

test('tools-strategy-basket swipes from the payoff and then sees the What-If Simulator (F11-03)', () => {
  const steps = stepsOf('tools-strategy-basket')
  const centred = stepAt(steps, [
    '- scrollUntilVisible:',
    'text: "Profit / Loss"',
    'centerElement: true',
  ])
  assert.match(steps[centred + 1], /^- swipe:\n\s+start: 50%, 50%\n\s+end: 50%, 15%/)
  assert.match(steps[centred + 2], /visible: "What-If Simulator"/)
  assert.ok(stepAt(steps, ['- takeScreenshot: builder-payoff-swipe'], centred) > centred)
})

// ux-bar T16F-02: the ranked list may not mount the row, so the search finds it; Review is pinned
// in the trade sheet's footer, so nothing scrolls before it is tapped.
test('arbitrage-analyzer searches for its row, shoots the list and the sheet, and taps Review with no scroll (T16F-02)', () => {
  const steps = stepsOf('arbitrage-analyzer')
  const search = stepAt(steps, ['- tapOn:', 'id: arb-search'])
  assert.equal(steps[search + 1], '- inputText: NIFTY')
  const list = stepAt(steps, ['- takeScreenshot: arb-list'], search)
  const row = stepAt(steps, ['- tapOn:', 'id: arb-row-NFO-NIFTY-NEAR-NEXT'], list)
  const sheet = stepAt(steps, ['- takeScreenshot: arb-trade-sheet'], row)
  const review = stepAt(steps, ['- tapOn:', 'id: arb-review', 'enabled: true'], sheet)
  assert.ok(!steps.slice(row, review).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  const basket = stepAt(steps, ['id: basket-review'], review)
  assert.ok(stepAt(steps, ['- assertVisible:', 'id: basket-confirm'], basket) === basket + 1)
})

// Owner 2026-11-28 (One-tap trading): the screen is held to the ux-bar's G rules at 360 dp and font
// 1.3 (G4, G9), which only the phone pass renders. A flow opens it from Account, sees the F&O
// segment's chips, stepper and unit, and shoots it; CI runs it in the default run and the phone
// pass, each from a reset mock.
test('account-onetap opens One-tap trading from Account, and CI runs it in both passes', () => {
  const text = readFileSync(join(e2e, 'account-onetap.yaml'), 'utf8')
  assert.ok(!/launchApp/.test(text), 'account-onetap leaves the launch to onboarding-live')
  const steps = stepsOf('account-onetap')
  assert.equal(steps[0], '- runFlow: onboarding-live.yaml')
  const tab = stepAt(steps, ['- tapOn:', 'text: "Account"', 'waitToSettleTimeoutMs: 500'])
  const link = stepAt(steps, ['- tapOn:', 'id: link-one-tap', 'waitToSettleTimeoutMs: 500'], tab)
  const screen = stepAt(steps, ['id: onetap-screen'], link)
  const inc = stepAt(steps, ['- assertVisible:', 'id: onetap-FNO-inc'], screen)
  stepAt(steps, ['- assertVisible:', 'id: onetap-FNO-NRML'], screen)
  stepAt(steps, ['- assertVisible:', 'id: onetap-FNO-unit'], screen)
  assert.ok(stepAt(steps, ['- takeScreenshot: onetap'], inc) > inc)
  for (const s of steps) {
    if (/^- (?:tapOn|scrollUntilVisible|swipe)\b/.test(s)) {
      assert.match(s, /waitToSettleTimeoutMs: 500/, `settles in 500 ms: ${s.split('\n')[0]}`)
    }
  }

  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const script = ci.slice(
    ci.indexOf('cat > "$RUNNER_TEMP/e2e.sh" <<\'SCRIPT\''),
    ci.indexOf('          SCRIPT\n'),
  )
  const pass = script.indexOf('PASS=360-dark-1.3x')
  const run = 'reset_mock\n          run_flow account-onetap'
  const first = script.indexOf(run)
  assert.ok(first > 0 && first < pass, 'the default run has it')
  const phone = script.indexOf(run, pass)
  assert.ok(phone > pass, 'the phone pass has it')
  assert.ok(phone < script.indexOf('phone_reset\n          trap - EXIT', pass))
  // on the live mock (start_mock 8765), as onboarding-live needs
  for (const at of [first, phone]) {
    assert.ok(script.lastIndexOf('start_mock 8765', at) > script.lastIndexOf('stop_mock', at))
  }
  // an API key flow: both runs sit in the block PROFILE 2.0.3.7 skips
  const others = script.indexOf('if [ "$PROFILE" != "2.0.3.7" ]; then')
  const device = script.indexOf('if [ "$PROFILE" = "2.0.3.7" ]; then', others)
  assert.ok(others >= 0 && others < first && phone < device)
})

// Device sign-in (its design 17): the flows for the mock's 2.0.3.7 profile start from
// onboarding-device.yaml, which launches with clearState itself. Before it a flow may only set
// the mock's controls; device-account.yaml (Account's track) is checked once it is in the tree.
const DEVICE_FLOWS = ['device-signedout', 'trading-device', 'device-account']

test('the device flows run onboarding-device first, with only mock controls before it', () => {
  const present = DEVICE_FLOWS.filter((f) => existsSync(join(e2e, `${f}.yaml`)))
  for (const f of ['device-signedout', 'trading-device']) assert.ok(present.includes(f), f)
  for (const f of present) {
    const steps = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
      .split('\n---\n')[1]
      .split(/\n(?=- )/)
      .map((s) => s.replace(/^\s*#.*$/gm, '').trim())
      .filter(Boolean)
    const first = steps.indexOf('- runFlow: onboarding-device.yaml')
    assert.ok(first >= 0, `${f} runs onboarding-device.yaml`)
    const before = steps.slice(0, first)
    assert.ok(
      before.every((s) => /^- runScript:\n\s+file: scripts\/mock\.js/.test(s)),
      `${f}: only mock controls before onboarding`,
    )
  }
  // the device flows never fall back to the API key onboarding
  for (const f of present) {
    assert.ok(
      !/onboarding-(?:live|polling)\.yaml/.test(readFileSync(join(e2e, `${f}.yaml`), 'utf8')),
    )
  }
})

/** Every step of a flow after its `---`, as written. */
function allStepsOf(f) {
  return readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    .split('\n---\n')[1]
    .split(/\n(?=- )/)
    .map((s) => s.replace(/\n\s*#.*$/gm, '').trim())
}

test('onboarding-device shows the code, the QR and Open approval page with no scroll, then approves', () => {
  const steps = allStepsOf('onboarding-device')
  assert.match(
    readFileSync(join(e2e, 'onboarding-device.yaml'), 'utf8'),
    /---\n- launchApp:\n\s+clearState: true/,
  )
  const code = stepAt(steps, [
    '- extendedWaitUntil:',
    'id: device-code',
    'text: "[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}"',
  ])
  const qr = stepAt(steps, ['- assertVisible:', 'id: device-qr'], code)
  const open = stepAt(steps, ['- assertVisible:', 'id: device-open'], code)
  const shot = stepAt(steps, ['- takeScreenshot: device-code'], Math.max(qr, open))
  assert.ok(!steps.slice(code, shot).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  const approve = stepAt(
    steps,
    ['CONTROL: \'{"deviceApprove":{"scopes":["read:market","read:account","write:orders"]}}\''],
    shot,
  )
  const test = stepAt(steps, ['- tapOn:', 'id: feed-test'], approve)
  const live = stepAt(steps, ['id: feed-live'], test)
  const save = stepAt(steps, ['- tapOn:', 'id: onboarding-save'], live)
  const price = stepAt(steps, ['id: watch-ltp-NSE-RELIANCE'], save)
  stepAt(steps, ['- assertNotVisible:', 'id: badge-polling'], price)
})

test('device-signedout revokes, waits for the signed-out screen and signs in again', () => {
  const steps = stepsOf('device-signedout')
  const revoke = stepAt(steps, ['CONTROL: \'{"deviceRevoke":true}\''])
  const screen = stepAt(
    steps,
    ['- extendedWaitUntil:', 'id: signedout-screen', 'timeout: 20000'],
    revoke,
  )
  stepAt(steps, ['- assertVisible:', 'id: signedout-reason'], screen)
  const again = stepAt(steps, ['- tapOn:', 'id: signedout-signin'], screen)
  stepAt(steps, ['id: device-code'], again)
})

test('CI runs the device flows for PROFILE 2.0.3.7 only, each from a reset mock, and the phone pass', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(ci, /PROFILE: \["2\.0\.3\.5", "2\.0\.3\.7"\]/)
  const script = ci.slice(
    ci.indexOf('cat > "$RUNNER_TEMP/e2e.sh" <<\'SCRIPT\''),
    ci.indexOf('          SCRIPT\n'),
  )
  const at = (s, from = 0) => {
    const i = script.indexOf(s, from)
    assert.ok(i >= 0, `the e2e script has ${s}`)
    return i
  }
  // every other flow is behind the not-2.0.3.7 guard; the device flows behind their own
  const others = at('if [ "$PROFILE" != "2.0.3.7" ]; then')
  const device = at('if [ "$PROFILE" = "2.0.3.7" ]; then', others)
  assert.ok(at('run_flow onboarding-live', others) < device)
  assert.ok(at('run_flow arbitrage-analyzer', others) < device)
  const block = script.slice(device)
  assert.ok(!/run_flow (onboarding-live|onboarding-polling|trading-analyzer)/.test(block))
  assert.match(
    block,
    /for flow in onboarding-device device-signedout trading-device device-account; do\n\s+reset_mock\n\s+run_flow "\$flow"\n\s+done/,
  )
  // the phone pass: 360 dp, dark, font 1.3, put back in a trap, then onboarding-device again
  const trap = block.indexOf('trap phone_reset EXIT')
  assert.ok(trap > 0)
  const pass = block.indexOf('PASS=360-dark-1.3x', trap)
  for (const set of [
    'adb shell wm density 480',
    'adb shell cmd uimode night yes',
    'adb shell settings put system font_scale 1.3',
  ]) {
    const i = block.indexOf(set, trap)
    assert.ok(i > trap && i < pass, set)
  }
  const again = block.indexOf('reset_mock\n          run_flow onboarding-device', pass)
  assert.ok(again > pass)
  assert.ok(block.indexOf('phone_reset\n          trap - EXIT', again) > again)
  // phone_reset is defined before either block uses it
  assert.ok(at('phone_reset() {') < others)
})

// Chart sync (its design 14.6): the flow sets the mock's chart sync before its only launch, signs
// in with a code as onboarding-device does but with Charts approved (that flow's approval lists no
// read:charts, which the mock grants without it), then checks the line and its sheet on a chart.
test('chart-sync-device: chart sync on before its one clearState launch, Charts approved, the line and its sheet', () => {
  const steps = allStepsOf('chart-sync-device')
  assert.match(steps[0], /^- runScript:\n\s+file: scripts\/mock\.js/)
  assert.match(steps[0], /CONTROL: '\{"chartSync":true,"chartSyncDoc":"fixture"\}'/)
  assert.match(steps[1], /^- launchApp:\n\s+clearState: true$/)
  assert.equal(steps.filter((s) => /^- launchApp\b/.test(s)).length, 1)
  assert.ok(!steps.some((s) => /runFlow: onboarding-/.test(s)), 'its own onboarding steps')
  // onboarding-device's steps, the approval with Charts
  const code = stepAt(steps, ['- extendedWaitUntil:', 'id: device-code'])
  const approve = stepAt(
    steps,
    [
      'CONTROL: \'{"deviceApprove":{"scopes":["read:market","read:account","write:orders","read:charts"]}}\'',
    ],
    code,
  )
  const save = stepAt(
    steps,
    ['- tapOn:', 'id: onboarding-save'],
    stepAt(steps, ['id: feed-live'], approve),
  )
  const price = stepAt(steps, ['id: watch-ltp-NSE-RELIANCE'], save)
  // the watchlist and the chart tick: every tap after onboarding settles within 500 ms
  for (const s of steps.slice(price)) {
    if (/^- (?:tapOn|scrollUntilVisible|swipe)\b/.test(s)) {
      assert.match(s, /waitToSettleTimeoutMs: 500/, `settles in 500 ms: ${s.split('\n')[0]}`)
    }
  }
  const ready = stepAt(steps, ['- extendedWaitUntil:', 'id: chart-ready'], price)
  const line = stepAt(
    steps,
    ['- extendedWaitUntil:', 'id: chart-setup-note', 'text: "Chart setup comes from OpenAlgo web"'],
    ready,
  )
  const shot = stepAt(steps, ['- takeScreenshot: chart-setup-note'], line)
  const tap = stepAt(steps, ['- tapOn:', 'id: chart-setup-note'], shot)
  const sheet = stepAt(steps, ['- assertVisible:', 'id: chart-setup-sheet'], tap)
  stepAt(steps, ['- takeScreenshot: chart-setup-sheet'], sheet)
  stepAt(steps, ['- tapOn:', 'id: chart-setup-sheet-close'], sheet)
})

test('CI runs chart-sync-device for PROFILE 2.0.3.7 from a reset mock, and again in its phone pass', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  const script = ci.slice(
    ci.indexOf('cat > "$RUNNER_TEMP/e2e.sh" <<\'SCRIPT\''),
    ci.indexOf('          SCRIPT\n'),
  )
  const device = script.indexOf('if [ "$PROFILE" = "2.0.3.7" ]; then')
  assert.ok(device > 0)
  const block = script.slice(device)
  const run = 'reset_mock\n          run_flow chart-sync-device'
  const first = block.indexOf(run)
  const pass = block.indexOf('PASS=360-dark-1.3x')
  assert.ok(first > block.indexOf('run_flow "$flow"') && first < pass, 'the default run has it')
  assert.ok(block.lastIndexOf('start_mock 8765', first) > block.lastIndexOf('stop_mock', first))
  const phone = block.indexOf(run, pass)
  assert.ok(phone > block.indexOf('run_flow onboarding-device', pass), 'the phone pass has it')
  assert.ok(phone < block.indexOf('phone_reset\n          trap - EXIT', pass))
  // never on the API key profile's run
  assert.ok(!script.slice(0, device).includes('chart-sync-device'))
})
