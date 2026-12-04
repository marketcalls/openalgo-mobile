// No app data in Android backups or device-to-device transfer (owner 2026-12-04, for the Play build
// and the GitHub one alike).
//
// android:allowBackup="false" (app.config.ts) turns Auto Backup off on Android 11 and lower, and
// cloud backup off on Android 12 and later, but there it does not stop a device-to-device transfer
// to a new phone: only android:dataExtractionRules does (developer.android.com/about/versions/12/
// behavior-changes-12#backup-restore). These rules exclude every domain from both, and
// android:fullBackupContent says the same to Android 11 and lower. What the app keeps (its server,
// the device sign-in, watchlists, settings) stays on this phone; a new phone signs in afresh.

const RULES_ATTR = 'android:dataExtractionRules'
const FULL_ATTR = 'android:fullBackupContent'

/** The res/xml resources the manifest names. */
const FILES = { rules: 'data_extraction_rules', full: 'backup_rules' }

// Every domain Android backs up from: credential-encrypted storage and, from Android 7, the
// device-encrypted one (developer.android.com/identity/data/autobackup#XMLSyntax). "." is the
// domain's own directory, so each exclude takes all of it.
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

const HEADER =
  '<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by plugins/withNoBackup.js. -->\n'

const excludes = (indent) =>
  DOMAINS.map((d) => `${indent}<exclude domain="${d}" path="."/>\n`).join('')

/** Android 12+: nothing in cloud backup, nothing in a device-to-device transfer. */
const DATA_EXTRACTION_RULES = `${HEADER}<data-extraction-rules>
  <cloud-backup>
${excludes('    ')}  </cloud-backup>
  <device-transfer>
${excludes('    ')}  </device-transfer>
</data-extraction-rules>
`

/** Android 11 and lower: nothing in a full backup (allowBackup="false" already stops it). */
const FULL_BACKUP_CONTENT = `${HEADER}<full-backup-content>
${excludes('  ')}</full-backup-content>
`

/** Points <application> at both rules files, replacing any another plugin set. */
function applyBackupRules(manifest) {
  const app = manifest?.manifest?.application?.[0]
  if (!app) throw new Error('AndroidManifest.xml has no <application>')
  app.$ = { ...app.$, [RULES_ATTR]: `@xml/${FILES.rules}`, [FULL_ATTR]: `@xml/${FILES.full}` }
  return manifest
}

/** The rules files, by their path under the app module's src/main. */
const RULES_FILES = {
  [`res/xml/${FILES.rules}.xml`]: DATA_EXTRACTION_RULES,
  [`res/xml/${FILES.full}.xml`]: FULL_BACKUP_CONTENT,
}

module.exports = { applyBackupRules, RULES_FILES }
