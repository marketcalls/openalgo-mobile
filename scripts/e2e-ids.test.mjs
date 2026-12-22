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
// 46091731232: optionchain-analyzer twice, gtt-analyzer). Each onboarding flow launches the app:
// the two that sign in with a device code (device-only design 8.4).
const ONBOARDING_FLOWS = ['onboarding-live', 'onboarding-polling']

test('no flow launches the app before its onboarding flow does', () => {
  for (const f of ONBOARDING_FLOWS) {
    const text = readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    assert.match(text, /---\n(?:#.*\n)*- launchApp:\n\s+clearState: true/, `${f} launches`)
  }
  const offending = []
  for (const f of readdirSync(e2e).filter((n) => n.endsWith('.yaml'))) {
    const text = readFileSync(join(e2e, f), 'utf8')
    const onboarding = text.search(/- runFlow: onboarding-(?:live|polling)\.yaml/)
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
      // and each one nested in a retry's or a runFlow's commands
      for (const [i, text] of lines.entries()) {
        const m = text.match(/^(\s+)- (?:tapOn|scrollUntilVisible|swipe)\b/)
        if (!m) continue
        const body = [text]
        for (const next of lines.slice(i + 1)) {
          if (/^\s*#/.test(next)) continue
          if (next.trim() !== '' && next.match(/^\s*/)[0].length <= m[1].length) break
          body.push(next)
        }
        if (!/\n\s+waitToSettleTimeoutMs: 500[ \t]*(?:#.*)?(?:\n|$)/.test(body.join('\n'))) {
          offending.push(`${f}:${line + i} ${text.trim()}`)
        }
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

/** The commands of a retry or runFlow step, one string each, dedented so each starts with "- ". */
function commandsOf(step) {
  const lines = step.split('\n')
  const at = lines.findIndex((l) => /^\s+commands:\s*$/.test(l))
  assert.ok(at > 0, `${lines[0]} has commands`)
  const indent = lines[at + 1]?.match(/^(\s*)- /)?.[1].length
  assert.ok(indent !== undefined, `${lines[0]}: commands is a list`)
  const out = []
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === '') continue
    const lead = line.match(/^\s*/)[0].length
    if (lead < indent) break
    const text = line.slice(indent)
    if (lead === indent && text.startsWith('- ')) out.push(text)
    else out[out.length - 1] += `\n${text}`
  }
  return out
}

// F11-03 and the payoff's tree. In runs 46582022224 and 46620576638 (phone pass) the scroll to the
// title failed with the payoff on the screen: the WebView exposed the payoff's tab panel as one
// empty node, "Payoff", while the screen showed its figures, so no look could find the title. The
// Execute dialog hides the page from accessibility while the basket is reviewed, and the page
// comes back to it as that dialog closes, under the result sheet; the panel the WebView handed out
// then can stay empty. So the panel is made anew first: Greeks, then Payoff again (the panel's
// content goes with Greeks and comes back whole), and the flow waits for the payoff's region
// before it looks. The title is looked for in short, slow steps, down and then back up if a step
// carried it past (ruling V-R14). The block runs again if any of it fails.
test('tools-strategy-basket makes the payoff anew, finds its title from either side, then swipes from it (F11-03)', () => {
  const steps = stepsOf('tools-strategy-basket')
  const done = stepAt(steps, ['- tapOn:', 'id: basket-done'])
  const block = done + 1
  assert.match(steps[block], /^- retry:\n\s+maxRetries: [12]\n\s+commands:\n/)
  const cmds = commandsOf(steps[block])
  const has = (s, line) => s.split('\n').some((l) => l.trim() === line)
  // Maestro's default is 40 (a 601 ms swipe); 5 to 20 is an 801 to 951 ms one, with a shorter fling
  const slow = (s) => {
    const m = s.match(/\n\s+speed: (\d+)(?:\n|$)/)
    return m !== null && Number(m[1]) >= 5 && Number(m[1]) <= 20
  }
  const optional = (s) => has(s, 'optional: true')
  const search = (text, direction) => (s) =>
    s.startsWith('- scrollUntilVisible:\n') &&
    has(s, `text: "${text}"`) &&
    has(s, `direction: ${direction}`) &&
    has(s, 'centerElement: true') &&
    slow(s)
  // a search down that may end with the target passed, then one back up that must find it
  const fromEitherSide = (text) => [
    [`${text}, down`, (s) => search(text, 'DOWN')(s) && optional(s)],
    [
      `${text}, back up`,
      (s) => {
        if (!s.startsWith(`- runFlow:\n    when:\n      notVisible: "${text}"\n`)) return false
        const inner = commandsOf(s)
        return inner.length === 1 && search(text, 'UP')(inner[0]) && !optional(inner[0])
      },
    ],
  ]
  const expected = [
    // the tab list sits outside the panel, so it is in the tree whatever the panel exposes
    ...fromEitherSide('Greeks'),
    ['Greeks', (s) => /^- tapOn:\n {4}text: "Greeks"\n/.test(s)],
    ['Payoff again', (s) => /^- tapOn:\n {4}text: "Payoff"\n/.test(s)],
    // the payoff's region (its section's name) is in the tree again
    [
      'the payoff region',
      (s) => /^- extendedWaitUntil:\n {4}visible: "\.\+ payoff analysis"\n/.test(s),
    ],
    ...fromEitherSide('Profit / Loss'),
  ]
  assert.deepEqual(
    cmds.map((c) => c.split('\n')[0]),
    [
      '- scrollUntilVisible:',
      '- runFlow:',
      '- tapOn:',
      '- tapOn:',
      '- extendedWaitUntil:',
      '- scrollUntilVisible:',
      '- runFlow:',
    ],
  )
  for (const [i, [name, ok]] of expected.entries()) assert.ok(ok(cmds[i]), `${name}:\n${cmds[i]}`)
  // the title is looked for only there, and the swipe comes right after it is centred
  assert.equal(steps.filter((s) => s.includes('text: "Profit / Loss"')).length, 1)
  assert.match(steps[block + 1], /^- swipe:\n\s+start: 50%, 57%\n\s+end: 50%, 5%/)
  // a zoom would leave the title where it was; a scroll takes it off the screen
  assert.match(steps[block + 2], /^- extendedWaitUntil:\n\s+notVisible: "Profit \/ Loss"/)
  // what is below the payoff: its Maximum profit and loss cards, then its table. The fling's
  // length varies, and one landed past both cards at font 1 and 1.3 (run 46405913913), so any of
  // the three counts. What-If is not reached at 1.3 (run 46342091798).
  assert.equal(
    steps[block + 3],
    '- assertVisible: "Maximum (profit|loss)|Representative payoff values"',
  )
  assert.ok(!steps.some((s) => s.includes('What-If Simulator')))
  assert.ok(stepAt(steps, ['- takeScreenshot: builder-payoff-swipe'], block) > block)
})

// ux-bar T16F-02: the ranked list may not mount the row, so the search finds it; Review is pinned
// in the trade sheet's footer, so nothing scrolls before it is tapped.
test('arbitrage-analyzer picks All, searches for its row, shoots the list and the sheet, and taps Review with no scroll (T16F-02)', () => {
  const steps = stepsOf('arbitrage-analyzer')
  const search = stepAt(steps, ['- tapOn:', 'id: arb-search'])
  assert.equal(steps[search + 1], '- inputText: NIFTY')
  // From 15:30 to 23:30 IST on a weekday NFO is closed and MCX open, and the screen opens on MCX;
  // All keeps the NIFTY pair in the list at any hour (run 46389016463)
  assert.match(steps[search - 1] ?? '', /^- tapOn:\n\s+id: arb-ex-ALL/)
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
})

// Device sign-in only (device-only design 8.4): onboarding-live.yaml is the shared device sign-in
// subflow and every flow signs in through it (or onboarding-polling.yaml). The device duplicates
// are gone: no flow and no line of the CI job names them (the README says why they went).
const REMOVED_FLOWS = ['onboarding-device', 'trading-device']

test('no flow and no line of CI names the removed device flows', () => {
  for (const f of REMOVED_FLOWS) assert.ok(!existsSync(join(e2e, `${f}.yaml`)), `${f} is gone`)
  const texts = readdirSync(e2e)
    .filter((n) => n.endsWith('.yaml'))
    .map((n) => [n, readFileSync(join(e2e, n), 'utf8')])
  texts.push(['ci.yml', readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')])
  const named = texts.flatMap(([n, t]) =>
    REMOVED_FLOWS.filter((f) => t.includes(f)).map((f) => `${n}: ${f}`),
  )
  assert.deepEqual(named, [])
})

test('every flow has a row in the flow table', () => {
  const readme = readFileSync(join(e2e, 'README.md'), 'utf8').split(/^## Test IDs$/m)[0] ?? ''
  const missing = readdirSync(e2e)
    .filter((n) => n.endsWith('.yaml'))
    .filter((n) => !readme.includes(`| \`${n}\` |`))
  assert.deepEqual(missing, [])
})

/** Every step of a flow after its `---`, as written. */
function allStepsOf(f) {
  return readFileSync(join(e2e, `${f}.yaml`), 'utf8')
    .split('\n---\n')[1]
    .split(/\n(?=- )/)
    .map((s) => s.replace(/\n\s*#.*$/gm, '').trim())
    .filter((s) => s && !s.startsWith('#'))
}

const isControl = (s) => /^- runScript:\n\s+file: scripts\/mock\.js/.test(s)

// Rulings 15: a flow that is not an onboarding flow and does not launch itself runs the shared
// onboarding first, with only the mock's controls before it.
test('every other flow runs onboarding first, with only mock controls before it', () => {
  const offending = []
  for (const n of readdirSync(e2e).filter((x) => x.endsWith('.yaml'))) {
    const f = n.replace(/\.yaml$/, '')
    if (ONBOARDING_FLOWS.includes(f) || f === 'device-off' || f === 'desktop-not-yet') continue
    const steps = allStepsOf(f)
    const first = steps.findIndex((s) => /^- runFlow: onboarding-(?:live|polling)\.yaml$/.test(s))
    if (first < 0 || !steps.slice(0, first).every(isControl)) offending.push(f)
    if (steps.some((s) => /^- launchApp\b/.test(s))) offending.push(`${f} launches`)
  }
  assert.deepEqual(offending, [])
})

/** Onboarding's device steps, from the server address to the price on the watchlist. */
function deviceOnboarding(f) {
  const steps = allStepsOf(f)
  assert.match(steps[0], /^- launchApp:\n\s+clearState: true$/, `${f} launches first`)
  assert.equal(steps.filter((s) => /^- launchApp\b/.test(s)).length, 1, `${f} launches once`)
  const ack = stepAt(steps, ['- tapOn:', 'id: http-ack'])
  const code = stepAt(
    steps,
    [
      '- extendedWaitUntil:',
      'id: device-code',
      'text: "[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}"',
    ],
    ack,
  )
  // the mock approves what the app asked for: Market data, Account, Trading (and Charts when a
  // flow turned chart sync on before it)
  const approve = stepAt(steps, ['scripts/mock.js', `CONTROL: '{"deviceApprove":true}'`], code)
  const feedTest = stepAt(steps, ['- tapOn:', 'id: feed-test'], approve)
  // no step of a key screen anywhere
  assert.ok(!steps.some((s) => /id: key-|API_KEY|apikey/i.test(s)), `${f} holds no key`)
  return { steps, code, approve, feedTest }
}

test('onboarding-live signs in with a code: the code, the QR and Open approval page with no scroll, the approval, the live feed', () => {
  const { steps, code, approve, feedTest } = deviceOnboarding('onboarding-live')
  stepAt(steps, ['- assertVisible:', 'id: device-screen'], code)
  const qr = stepAt(steps, ['- assertVisible:', 'id: device-qr'], code)
  const open = stepAt(steps, ['- assertVisible:', 'id: device-open'], code)
  const shot = stepAt(steps, ['- takeScreenshot: device-code'], Math.max(qr, open))
  assert.ok(shot < approve)
  assert.ok(!steps.slice(code, shot).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  const live = stepAt(steps, ['id: feed-live'], feedTest)
  const save = stepAt(steps, ['- tapOn:', 'id: onboarding-save'], live)
  const price = stepAt(steps, ['id: watch-ltp-NSE-RELIANCE', 'timeout: 10000'], save)
  stepAt(steps, ['- assertNotVisible:', 'id: badge-polling'], price)
  stepAt(steps, ['- assertNotVisible:', 'text: View only'], price)
})

test('onboarding-polling signs in with a code, then the feed test fails and the profile saves polling', () => {
  const { steps, feedTest } = deviceOnboarding('onboarding-polling')
  const help = stepAt(steps, ['- extendedWaitUntil:', 'id: feed-help'], feedTest)
  const save = stepAt(steps, ['- tapOn:', 'id: onboarding-save'], help)
  const badge = stepAt(steps, ['- extendedWaitUntil:', 'id: badge-polling'], save)
  stepAt(steps, ['id: watch-ltp-NSE-RELIANCE'], badge)
})

test('device-signedout revokes, waits for the signed-out screen and signs in again', () => {
  const steps = stepsOf('device-signedout')
  assert.equal(steps[0], '- runFlow: onboarding-live.yaml')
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

test('device-account shows This device and its permissions, no key, and signs out to the server step', () => {
  const text = readFileSync(join(e2e, 'device-account.yaml'), 'utf8')
  assert.ok(!/link-use-key|key-input|key-save|API_KEY/.test(text), 'no key path')
  const steps = stepsOf('device-account')
  assert.equal(steps[0], '- runFlow: onboarding-live.yaml')
  const tab = stepAt(steps, ['- tapOn:', 'text: "Account"', 'waitToSettleTimeoutMs: 500'])
  const method = stepAt(steps, ['id: account-signin-method', 'text: "This device"'], tab)
  stepAt(steps, ['- assertVisible:', 'id: account-device-name'], method)
  stepAt(
    steps,
    ['id: account-device-scopes', 'text: "Permissions: Market data · Account · Trading"'],
    method,
  )
  const noKey = stepAt(steps, ['- assertNotVisible:', 'text: ".*API key.*"'], method)
  const out = stepAt(steps, ['- tapOn:', 'id: device-sign-out'], noKey)
  const confirm = stepAt(steps, ['- tapOn:', 'id: sign-out-confirm'], out)
  const server = stepAt(steps, ['- extendedWaitUntil:', 'id: server-url'], confirm)
  stepAt(steps, ['- assertNotVisible:', 'id: signedout-screen'], server)
  for (const s of steps.slice(1)) {
    if (/^- (?:tapOn|scrollUntilVisible|swipe)\b/.test(s)) {
      assert.match(s, /waitToSettleTimeoutMs: 500/, `settles in 500 ms: ${s.split('\n')[0]}`)
    }
  }
})

// Device-only design 4.1 and 8.4: a 2.0.3.7 server with device sign-in switched off, as every
// OpenAlgo starts (owner 2026-11-29). Only the mock's control comes before the flow's one launch
// (rulings 15).
test('device-off: turned off before its one launch, the reason, the admin page button and Check again in view, no key and no .env; on again opens the code', () => {
  const steps = allStepsOf('device-off')
  assert.ok(isControl(steps[0]))
  assert.match(steps[0], /CONTROL: '\{"deviceAuth":"off"\}'/)
  assert.match(steps[1], /^- launchApp:\n\s+clearState: true$/)
  assert.equal(steps.filter((s) => /^- launchApp\b/.test(s)).length, 1)
  assert.ok(!steps.some((s) => /runFlow: onboarding-/.test(s)), 'its own server step')
  const ack = stepAt(steps, ['- tapOn:', 'id: http-ack'])
  const screen = stepAt(steps, ['- extendedWaitUntil:', 'id: device-off-screen'], ack)
  const reason = stepAt(
    steps,
    [
      '- assertVisible:',
      'id: device-off-reason',
      'text: "Device sign-in is turned off on this server"',
    ],
    screen,
  )
  const admin = stepAt(
    steps,
    ['- assertVisible:', 'id: device-off-admin', 'text: "Open Device sign-in admin"'],
    screen,
  )
  const check = stepAt(steps, ['- assertVisible:', 'id: device-off-check'], screen)
  const shot = stepAt(steps, ['- takeScreenshot: device-off'], Math.max(reason, admin, check))
  // the switch is on OpenAlgo web's Admin page: no flow names a .env key for it
  assert.ok(!steps.some((s) => /DEVICE_AUTH_|device-off-env/.test(s)))
  // the admin button opens the browser: no flow taps it
  assert.ok(!steps.some((s) => /^- tapOn:\n\s+id: device-off-admin/.test(s)))
  // the phone pass's device-off-360-dark-1.3x.png: all of it in view with no scroll
  assert.ok(!steps.slice(screen, shot).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  stepAt(steps, ['- assertNotVisible:', 'text: ".*API key.*"'], screen)
  const on = stepAt(steps, [`CONTROL: '{"deviceAuth":"on"}'`], shot)
  const again = stepAt(steps, ['- tapOn:', 'id: device-off-check'], on)
  stepAt(
    steps,
    [
      '- extendedWaitUntil:',
      'id: device-code',
      'text: "[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}"',
    ],
    again,
  )
})

// Owner 2026-11-30: OpenAlgo Desktop without device sign-in. Only the mock's control (its
// desktop-1.0.11 profile) comes before the flow's one launch (rulings 15).
test('desktop-not-yet: the Desktop profile before its one launch, the reason, the browser line, Open and Check again in view, never the update screen or a key', () => {
  const steps = allStepsOf('desktop-not-yet')
  assert.ok(isControl(steps[0]))
  assert.match(steps[0], /CONTROL: '\{"profile":"desktop-1\.0\.11"\}'/)
  assert.match(steps[1], /^- launchApp:\n\s+clearState: true$/)
  assert.equal(steps.filter((s) => /^- launchApp\b/.test(s)).length, 1)
  assert.ok(!steps.some((s) => /runFlow: onboarding-/.test(s)), 'its own server step')
  const ack = stepAt(steps, ['- tapOn:', 'id: http-ack'])
  const screen = stepAt(steps, ['- extendedWaitUntil:', 'id: desktop-not-yet'], ack)
  const reason = stepAt(
    steps,
    [
      '- assertVisible:',
      'id: desktop-not-yet-reason',
      'text: "OpenAlgo Desktop does not offer device sign-in yet"',
    ],
    screen,
  )
  // the address as typed, its port included
  const browser = stepAt(
    steps,
    ['- assertVisible:', 'id: desktop-not-yet-browser', '10\\\\.0\\\\.2\\\\.2:5000'],
    screen,
  )
  const open = stepAt(
    steps,
    ['- assertVisible:', 'id: desktop-not-yet-open', 'text: "Open in browser"'],
    screen,
  )
  const check = stepAt(steps, ['- assertVisible:', 'id: desktop-not-yet-check'], screen)
  const shot = stepAt(
    steps,
    ['- takeScreenshot: desktop-not-yet'],
    Math.max(reason, browser, open, check),
  )
  // the phone pass's desktop-not-yet-360-dark-1.3x.png: all of it in view with no scroll
  assert.ok(!steps.slice(screen, shot).some((s) => /^- (scrollUntilVisible|swipe)/.test(s)))
  // the open button opens the browser: no flow taps it
  assert.ok(!steps.some((s) => /^- tapOn:\n\s+id: desktop-not-yet-open/.test(s)))
  stepAt(steps, ['- assertNotVisible:', 'id: update-floor'], screen)
  stepAt(steps, ['- assertNotVisible:', 'text: ".*API key.*"'], screen)
  assert.ok(!steps.some((s) => /2\.0\.3\.7|update\.sh|docker pull/.test(s)))
})

// Chart sync (its design 14.6): the flow turns the mock's chart sync on, its only step before the
// shared onboarding, whose approval grants what the app asked for (Charts among it), then checks
// the line and its sheet on a chart.
test('chart-sync-device: chart sync on, then the shared onboarding; the line and its sheet', () => {
  const steps = allStepsOf('chart-sync-device')
  assert.ok(isControl(steps[0]))
  assert.match(steps[0], /CONTROL: '\{"chartSync":true,"chartSyncDoc":"fixture"\}'/)
  assert.equal(steps[1], '- runFlow: onboarding-live.yaml')
  assert.ok(!steps.some((s) => /^- launchApp\b/.test(s)), 'onboarding-live launches')
  // the watchlist and the chart tick: every tap after onboarding settles within 500 ms
  for (const s of steps.slice(2)) {
    if (/^- (?:tapOn|scrollUntilVisible|swipe)\b/.test(s)) {
      assert.match(s, /waitToSettleTimeoutMs: 500/, `settles in 500 ms: ${s.split('\n')[0]}`)
    }
  }
  const ready = stepAt(steps, ['- extendedWaitUntil:', 'id: chart-ready'], 2)
  const more = stepAt(steps, ['- tapOn:', 'id: chart-bar-more'], ready)
  // the line is More's last row, below the fold: scrolled to (three swipes at font 1.3, each
  // look up to 14 s while the chart ticks, run 46597189001), then the sheet swiped to its end
  const scroll = stepAt(
    steps,
    ['- scrollUntilVisible:', 'id: chart-setup-note', 'timeout: 60000'],
    more,
  )
  const end = stepAt(steps, ['- swipe:'], scroll)
  assert.equal(scroll + 1, end)
  const line = stepAt(
    steps,
    ['- extendedWaitUntil:', 'id: chart-setup-note', 'text: "Chart setup comes from OpenAlgo web"'],
    end,
  )
  const shot = stepAt(steps, ['- takeScreenshot: chart-setup-note'], line)
  const tap = stepAt(steps, ['- tapOn:', 'id: chart-setup-note'], shot)
  const sheet = stepAt(steps, ['- assertVisible:', 'id: chart-setup-sheet'], tap)
  stepAt(steps, ['- takeScreenshot: chart-setup-sheet'], sheet)
  stepAt(steps, ['- tapOn:', 'id: chart-setup-sheet-close'], sheet)
})

/** The CI job's e2e script, between its heredoc markers. */
function e2eScript() {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  return ci.slice(
    ci.indexOf('cat > "$RUNNER_TEMP/e2e.sh" <<\'SCRIPT\''),
    ci.indexOf('          SCRIPT\n'),
  )
}

/** The flows `run_flow` runs in a part of the script, in order; each must follow a reset. */
function runsIn(part) {
  const lines = part.split('\n').map((l) => l.trim())
  const runs = []
  for (const [i, l] of lines.entries()) {
    const m = /^run_flow (\S+)$/.exec(l)
    if (!m) continue
    const before = lines.slice(0, i).filter((x) => x && !x.startsWith('#'))
    runs.push({ flow: m[1], reset: before.at(-1) === 'reset_mock' })
  }
  return runs
}

// Device-only design 8.4: CI's e2e runs on 2.0.3.7 only, one block of every flow, each from a
// reset mock, then the phone pass with the turned-off screen and chart sync.
const DEFAULT_PASS = [
  'onboarding-live',
  'onboarding-polling',
  'trading-analyzer',
  'trading-semiauto',
  'watchlist-kite',
  'gtt-analyzer',
  'depth-levels',
  'chart-analyzer',
  'chart-controls',
  'search-categories',
  'tools-maxpain',
  'optionchain-analyzer',
  'tools-strategy-basket',
  'arbitrage-analyzer',
  'account-onetap',
  'device-signedout',
  'device-account',
  'device-off',
  'desktop-not-yet',
  'chart-sync-device',
  'tools-polling',
]
const PHONE_PASS = [
  'tools-maxpain',
  'optionchain-analyzer',
  'tools-strategy-basket',
  'arbitrage-analyzer',
  'chart-analyzer',
  'chart-controls',
  'search-categories',
  'account-onetap',
  'device-off',
  'desktop-not-yet',
  'chart-sync-device',
]

test('CI runs every flow on PROFILE 2.0.3.7 in one block, each from a reset mock, then the phone pass', () => {
  const ci = readFileSync(join(root, '.github', 'workflows', 'ci.yml'), 'utf8')
  assert.match(ci, /^\s+PROFILE: \["2\.0\.3\.7"\]$/m)
  // the artifacts still carry the profile's name
  assert.match(ci, /artifact: android-apk-e2e-\$\{\{ matrix\.PROFILE \}\}/)
  assert.match(ci, /name: e2e-debug-\$\{\{ matrix\.PROFILE \}\}/)
  const script = e2eScript()
  assert.ok(!/\$PROFILE" [!=]+ "/.test(script), 'no block for another profile')
  const pass = script.indexOf('PASS=360-dark-1.3x')
  assert.ok(pass > 0)
  const first = runsIn(script.slice(0, pass))
  const phone = runsIn(script.slice(pass))
  assert.deepEqual(
    first.map((r) => r.flow),
    DEFAULT_PASS,
  )
  assert.deepEqual(
    phone.map((r) => r.flow),
    PHONE_PASS,
  )
  assert.deepEqual(
    [...first, ...phone].filter((r) => !r.reset).map((r) => r.flow),
    [],
    'each flow runs after reset_mock',
  )
  // every flow in e2e/ runs in the first pass
  const flows = readdirSync(e2e)
    .filter((n) => n.endsWith('.yaml'))
    .map((n) => n.replace(/\.yaml$/, ''))
  assert.deepEqual([...flows].sort(), [...DEFAULT_PASS].sort())
  // the polling flows on the mock with its WS proxy off, the others on the live one
  for (const f of DEFAULT_PASS) {
    const at = script.indexOf(`run_flow ${f}\n`)
    const started = script.slice(script.lastIndexOf('start_mock', at), at).split('\n')[0]
    const off = f === 'onboarding-polling' || f === 'tools-polling'
    assert.match(started, off ? /^start_mock off$/ : /^start_mock 8765( dhan)?$/, f)
  }
  // device-off, desktop-not-yet and chart-sync-device run in the phone pass before the screen is
  // put back
  const reset = script.indexOf('phone_reset\n          trap - EXIT', pass)
  for (const f of ['device-off', 'desktop-not-yet', 'chart-sync-device']) {
    const at = script.indexOf(`reset_mock\n          run_flow ${f}`, pass)
    assert.ok(at > pass && at < reset, `${f} in the phone pass`)
  }
})

/** Every tap, long press and scroll in a step, and how many of them carry the 500 ms settle. */
function settles(step) {
  const acts = (step.match(/^\s*(?:- )?(?:tapOn|longPressOn|scrollUntilVisible|swipe):/gm) ?? [])
    .length
  const set = (step.match(/waitToSettleTimeoutMs: 500[ \t]*(?:\n|$)/g) ?? []).length
  return { acts, set }
}

// The chart ticks 10 times a second in the mock, so after onboarding every tap and scroll on it
// waits at most 500 ms to settle; no step asserts a price or a market state, and a scroll's
// landing never matters (Global Constraints).
function pinsSettle(f) {
  const steps = stepsOf(f)
  for (const s of steps.slice(1)) {
    const { acts, set } = settles(s)
    assert.equal(set, acts, `${f}: settles in 500 ms: ${s.split('\n').slice(0, 2).join(' ')}`)
  }
  assert.equal(steps[0], '- runFlow: onboarding-live.yaml')
  assert.ok(!/launchApp/.test(readFileSync(join(e2e, `${f}.yaml`), 'utf8')))
  return steps
}

test('chart-controls: the bar, a long press through the overlay, the interval sheet, Draw, Indicators and More (RF 2)', () => {
  const steps = pinsSettle('chart-controls')
  const row = stepAt(steps, ['- scrollUntilVisible:', 'id: watch-row-NSE-RELIANCE'])
  const chart = stepAt(steps, ['- tapOn:', 'id: inst-chart'], row)
  const ready = stepAt(steps, ['- extendedWaitUntil:', 'id: chart-ready', 'timeout: 20000'], chart)
  let at = ready
  for (const c of ['symbol', 'interval', 'draw', 'indicators', 'buy', 'sell', 'more']) {
    at = stepAt(steps, ['- assertVisible:', `id: chart-bar-${c}`], at)
  }
  const bar = stepAt(steps, ['- takeScreenshot: chart-bar'], at)
  // the long press goes through the overlay's symbol to the price menu, which Cancel closes
  const press = stepAt(steps, ['- longPressOn:', 'id: chart-overlay-symbol'], bar)
  const title = stepAt(
    steps,
    ['- extendedWaitUntil:', 'id: chart-price-title', 'timeout: 5000'],
    press,
  )
  const cancel = stepAt(steps, ['- tapOn:', 'id: chart-price-cancel'], title)
  // the interval sheet: open, shot, the 15m row (below the fold, scrolled to) picked
  const open = stepAt(steps, ['- tapOn:', 'id: chart-bar-interval'], cancel)
  const sheet = stepAt(steps, ['- assertVisible:', 'id: interval-sheet'], open)
  const shot = stepAt(steps, ['- takeScreenshot: interval-sheet'], sheet)
  // each look in a sheet waits for the ticking chart to settle: 27 s for this one in run 46597189001
  const scroll = stepAt(
    steps,
    ['- scrollUntilVisible:', 'id: interval-row-15MIN', 'timeout: 60000'],
    shot,
  )
  const pick = stepAt(steps, ['- tapOn:', 'id: interval-row-15MIN'], scroll)
  assert.equal(scroll + 1, pick)
  const label = stepAt(steps, ['id: chart-bar-interval', 'text: 15m'], pick)
  // the star on 1H, from a known state: unstarred first, then starred (the favourite shows,
  // scrolled up to) and unstarred (it goes)
  const reopen = stepAt(steps, ['- tapOn:', 'id: chart-bar-interval'], label)
  const star = stepAt(steps, ['id: interval-star-1H', 'checked: true'], reopen)
  const on = stepAt(steps, ['- tapOn:', 'id: interval-star-1H'], star + 1)
  const fav = stepAt(steps, ['- scrollUntilVisible:', 'id: interval-fav-1H', 'direction: UP'], on)
  const off = stepAt(steps, ['- tapOn:', 'id: interval-star-1H'], fav)
  const gone = stepAt(steps, ['notVisible:', 'id: interval-fav-1H'], off)
  const range = stepAt(steps, ['- tapOn:', 'id: interval-range-5D'], gone)
  stepAt(steps, ['id: chart-bar-interval', 'text: 5m'], range)
  // Draw (shipped, Task 5) selects and deselects
  const draw = stepAt(steps, ['- tapOn:', 'id: chart-bar-draw'], range)
  const drawOn = stepAt(steps, ['id: chart-bar-draw', 'selected: true'], draw)
  const drawOff = stepAt(steps, ['- tapOn:', 'id: chart-bar-draw'], drawOn)
  stepAt(steps, ['id: chart-bar-draw', 'selected: false'], drawOff)
  // Indicators opens the widget's search, which Close shuts. The field reads its label and its
  // placeholder together, so the words are matched as its start (run 46597189001).
  const ind = stepAt(steps, ['- tapOn:', 'id: chart-bar-indicators'], drawOff)
  const search = stepAt(steps, ['"Search indicators.*"', 'timeout: 10000'], ind)
  stepAt(steps, ['- tapOn:', 'text: "Close"'], search)
  // More: the sheet, its shot, Heikin Ashi picked; reopened it is the selected type; Candlestick back.
  // Heikin Ashi is below the fold of the sheet's first snap point: scrolled to before each use.
  // At that snap the sheet's list starts at the screen's middle, so a centred row sits under the
  // header and a tap on it hits the title (runs 51007278260, 51034928349): each time the sheet
  // opens, its handle takes it to full height before the scroll, and no scroll in it centres.
  const fullHeight = (from) => {
    const handle = stepAt(steps, ['- tapOn:', 'id: chart-more-sheet-handle'], from)
    assert.equal(handle, from + 1, 'the handle is tapped as the sheet opens')
    const full = stepAt(steps, ['id: chart-more-sheet-handle', 'text: "Collapse"'], handle)
    assert.equal(full, handle + 1)
    return full
  }
  const more = stepAt(steps, ['- tapOn:', 'id: chart-bar-more'], search)
  const moreSheet = stepAt(steps, ['- assertVisible:', 'id: chart-more-sheet'], more)
  const moreShot = stepAt(steps, ['- takeScreenshot: chart-more'], moreSheet)
  const haScroll = stepAt(
    steps,
    ['- scrollUntilVisible:', 'id: chart-more-type-HEIKIN-ASHI', 'timeout: 60000'],
    moreShot,
  )
  assert.equal(fullHeight(moreShot) + 1, haScroll)
  const ha = stepAt(steps, ['- tapOn:', 'id: chart-more-type-HEIKIN-ASHI'], haScroll)
  assert.equal(haScroll + 1, ha)
  // picking a type closes the sheet
  const closed = stepAt(steps, ['- extendedWaitUntil:', 'notVisible:', 'id: chart-more-sheet'], ha)
  assert.equal(ha + 1, closed)
  const again = stepAt(steps, ['- tapOn:', 'id: chart-bar-more'], closed)
  const selScroll = stepAt(
    steps,
    ['- scrollUntilVisible:', 'id: chart-more-type-HEIKIN-ASHI', 'timeout: 60000'],
    again,
  )
  assert.equal(fullHeight(again) + 1, selScroll)
  const sel = stepAt(steps, ['id: chart-more-type-HEIKIN-ASHI', 'selected: true'], selScroll)
  assert.equal(selScroll + 1, sel)
  const backScroll = stepAt(
    steps,
    ['- scrollUntilVisible:', 'id: chart-more-type-CANDLESTICK', 'direction: UP'],
    sel,
  )
  const back = stepAt(steps, ['- tapOn:', 'id: chart-more-type-CANDLESTICK'], backScroll)
  assert.equal(backScroll + 1, back)
  for (const s of steps.slice(more, back)) {
    if (s.startsWith('- scrollUntilVisible:')) {
      assert.ok(!s.includes('centerElement'), `no scroll in More centres: ${s.split('\n')[2]}`)
    }
  }
  stepAt(steps, ['- tapOn:', 'id: chart-back'], back)
  // three shots, as the phone pass names them
  const shots = steps.filter((s) => s.startsWith('- takeScreenshot:')).map((s) => s.split(': ')[1])
  assert.deepEqual(shots, ['chart-bar', 'interval-sheet', 'chart-more'])
  // no price and no market state
  assert.ok(
    !/ltp|price: |market (open|closed)/i.test(steps.join('\n').replace(/chart-price-/g, '')),
  )
})

test('search-categories: a tab, the toggle on and off, then a pick from the chart that changes it in place', () => {
  const steps = pinsSettle('search-categories')
  const add = stepAt(steps, ['- tapOn:', 'id: wl-search-add'])
  const input = stepAt(steps, ['- tapOn:', 'id: search-input'], add)
  assert.equal(steps[input + 1], '- inputText: "NIFTY30DEC26"')
  const tab = stepAt(steps, ['- tapOn:', 'id: search-tab-FUTURES'], input)
  const fut = stepAt(steps, ['- scrollUntilVisible:', 'id: search-row-NFO-NIFTY30DEC26FUT'], tab)
  const ce = stepAt(steps, ['- assertNotVisible:', 'id: search-row-NFO-NIFTY30DEC2624000CE'], fut)
  const shot = stepAt(steps, ['- takeScreenshot: search-categories'], ce)
  const on = stepAt(steps, ['- tapOn:', 'id: search-toggle-NFO-NIFTY30DEC26FUT'], shot)
  const added = stepAt(steps, ['id: search-added-NFO-NIFTY30DEC26FUT'], on)
  assert.ok(!steps[added].includes('notVisible'))
  const off = stepAt(steps, ['- tapOn:', 'id: search-toggle-NFO-NIFTY30DEC26FUT'], added)
  const gone = stepAt(steps, ['notVisible:', 'id: search-added-NFO-NIFTY30DEC26FUT'], off)
  // Back only while the field is on screen (trading-analyzer's: hideKeyboard is itself a Back)
  const leave = stepAt(steps, ['- repeat:', 'id: search-input', 'times: 2', '- back'], gone)
  // the chart, then its symbol opens search, and the pick changes the chart in place
  const chart = stepAt(steps, ['- tapOn:', 'id: inst-chart'], leave)
  const ready = stepAt(steps, ['- extendedWaitUntil:', 'id: chart-ready'], chart)
  const sym = stepAt(steps, ['- tapOn:', 'id: chart-bar-symbol'], ready)
  const field = stepAt(steps, ['- tapOn:', 'id: search-input'], sym)
  assert.equal(steps[field + 1], '- inputText: "INFY"')
  const pick = stepAt(steps, ['- tapOn:', 'id: search-row-NSE-INFY'], field)
  const title = stepAt(steps, ['id: chart-overlay-symbol', 'text: INFY', 'timeout: 10000'], pick)
  const still = stepAt(steps, ['- assertVisible:', 'id: chart-ready'], title)
  stepAt(steps, ['- tapOn:', 'id: chart-back'], still)
  assert.ok(steps.filter((s) => s.startsWith('- takeScreenshot:')).length === 1)
})

test("chart-analyzer buys from the bar, and no flow names the page's old Chart buy", () => {
  const steps = stepsOf('chart-analyzer')
  stepAt(steps, ['- tapOn:', 'id: chart-bar-buy', 'waitToSettleTimeoutMs: 500'])
  for (const n of readdirSync(e2e).filter((x) => x.endsWith('.yaml'))) {
    const text = readFileSync(join(e2e, n), 'utf8')
    assert.ok(!/chart-buy|Chart buy/i.test(text), `${n} names the old Chart buy`)
  }
})
