const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { compileModsAsync, XML } = require('expo/config-plugins')
const { applyBackupRules } = require('./backupRules')
const withNoBackup = require('./withNoBackup')

// Every domain Android backs up from: credential-encrypted storage and, from Android 7, the
// device-encrypted one (developer.android.com/identity/data/autobackup#XMLSyntax; AGP lint's
// FullBackupContentDetector accepts these nine). Written out here, so the plugin cannot drop one.
const DOMAINS = [
  'root',
  'file',
  'database',
  'sharedpref',
  'external',
  'device_root',
  'device_file',
  'device_database',
  'device_sharedpref',
]

const RULES_ATTR = 'android:dataExtractionRules'
const FULL_ATTR = 'android:fullBackupContent'

const TEMPLATE_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
  <uses-permission android:name="android.permission.INTERNET"/>
  <application android:name=".MainApplication" android:label="@string/app_name" android:allowBackup="false" android:theme="@style/AppTheme">
    <activity android:name=".MainActivity" android:exported="true"/>
  </application>
</manifest>
`

/** A project with only the template's app manifest, as prebuild leaves it for the plugins. */
function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openalgo-backup-rules-'))
  const main = path.join(root, 'android', 'app', 'src', 'main')
  fs.mkdirSync(main, { recursive: true })
  fs.writeFileSync(path.join(main, 'AndroidManifest.xml'), TEMPLATE_MANIFEST)
  return { root, main }
}

/** Runs the plugin's mods as prebuild does, writing into the project. */
async function prebuild(root) {
  const config = withNoBackup({
    name: 'OpenAlgo',
    slug: 'openalgo-mobile',
    android: { package: 'in.openalgo.mobile' },
  })
  await compileModsAsync(config, {
    projectRoot: root,
    platforms: ['android'],
    assertMissingModProviders: false,
  })
}

const read = (file) => fs.readFileSync(file, 'utf8')
const parse = async (file) => XML.parseXMLAsync(read(file))

/** The file an `@xml/name` attribute names, in the generated project. */
const xmlResource = (main, ref) => {
  expect(ref).toMatch(/^@xml\/[a-z_]+$/)
  return path.join(main, 'res', 'xml', `${ref.slice('@xml/'.length)}.xml`)
}

/** One rules section's children: every domain excluded whole, nothing included. */
function expectExcludesEverything(section) {
  expect(Object.keys(section).filter((k) => k !== '$')).toEqual(['exclude'])
  expect(section.exclude.map((e) => e.$)).toEqual(DOMAINS.map((domain) => ({ domain, path: '.' })))
}

describe('applyBackupRules', () => {
  test('points <application> at both rules files, keeping its other attributes', () => {
    const manifest = {
      manifest: {
        application: [
          { $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false' } },
        ],
      },
    }
    expect(applyBackupRules(manifest).manifest.application[0].$).toEqual({
      'android:name': '.MainApplication',
      'android:allowBackup': 'false',
      [RULES_ATTR]: '@xml/data_extraction_rules',
      [FULL_ATTR]: '@xml/backup_rules',
    })
  })

  test('replaces rules another plugin set: ours exclude everything', () => {
    const manifest = {
      manifest: { application: [{ $: { [RULES_ATTR]: '@xml/other', [FULL_ATTR]: '@xml/other' } }] },
    }
    expect(applyBackupRules(manifest).manifest.application[0].$).toEqual({
      [RULES_ATTR]: '@xml/data_extraction_rules',
      [FULL_ATTR]: '@xml/backup_rules',
    })
  })

  test('a manifest without <application> fails the prebuild', () => {
    expect(() => applyBackupRules({ manifest: {} })).toThrow('no <application>')
  })
})

// The generated project: the plugin's manifest mod and the rules files it writes, read back from
// disk as Gradle reads them.
describe('withNoBackup in a prebuild', () => {
  let dir
  beforeAll(async () => {
    dir = project()
    await prebuild(dir.root)
  })
  afterAll(() => fs.rmSync(dir.root, { recursive: true, force: true }))

  test('the manifest names both rules files, and backup stays off', async () => {
    const app = (await parse(path.join(dir.main, 'AndroidManifest.xml'))).manifest.application[0].$
    expect(app[RULES_ATTR]).toBe('@xml/data_extraction_rules')
    expect(app[FULL_ATTR]).toBe('@xml/backup_rules')
    expect(app['android:allowBackup']).toBe('false')
    // the template's own attributes stay
    expect(app['android:name']).toBe('.MainApplication')
    for (const ref of [app[RULES_ATTR], app[FULL_ATTR]]) {
      expect(fs.existsSync(xmlResource(dir.main, ref))).toBe(true)
    }
  })

  test('Android 12+: no app data in cloud backup or device-to-device transfer', async () => {
    const app = (await parse(path.join(dir.main, 'AndroidManifest.xml'))).manifest.application[0].$
    const xml = await parse(xmlResource(dir.main, app[RULES_ATTR]))
    expect(Object.keys(xml)).toEqual(['data-extraction-rules'])
    const rules = xml['data-extraction-rules']
    expect(Object.keys(rules).filter((k) => k !== '$')).toEqual(['cloud-backup', 'device-transfer'])
    for (const name of ['cloud-backup', 'device-transfer']) {
      expect(rules[name]).toHaveLength(1)
      // no disableIfNoEncryptionCapabilities or other switch: the excludes alone decide
      expect(rules[name][0].$).toBeUndefined()
      expectExcludesEverything(rules[name][0])
    }
  })

  test('Android 11 and lower: no app data in a full backup', async () => {
    const app = (await parse(path.join(dir.main, 'AndroidManifest.xml'))).manifest.application[0].$
    const xml = await parse(xmlResource(dir.main, app[FULL_ATTR]))
    expect(Object.keys(xml)).toEqual(['full-backup-content'])
    expectExcludesEverything(xml['full-backup-content'])
  })

  test('the rules files are well-formed XML with a declaration', () => {
    for (const name of ['data_extraction_rules', 'backup_rules']) {
      expect(read(path.join(dir.main, 'res', 'xml', `${name}.xml`))).toMatch(
        /^<\?xml version="1\.0" encoding="utf-8"\?>\n/,
      )
    }
  })

  test('a second prebuild over the same project writes the same files', async () => {
    const files = [
      'AndroidManifest.xml',
      'res/xml/data_extraction_rules.xml',
      'res/xml/backup_rules.xml',
    ]
    const before = files.map((f) => read(path.join(dir.main, f)))
    await prebuild(dir.root)
    expect(files.map((f) => read(path.join(dir.main, f)))).toEqual(before)
  })
})

describe('app.config', () => {
  test('includes the no-backup plugin', () => {
    const config = require('../app.config').default({ config: {} })
    expect(config.plugins).toContain('./plugins/withNoBackup')
    expect(config.android.allowBackup).toBe(false)
  })
})
