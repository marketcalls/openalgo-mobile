const fs = require('node:fs')
const path = require('node:path')
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins')
const { applyBackupRules, RULES_FILES } = require('./backupRules')

module.exports = function withNoBackup(config) {
  const withManifest = withAndroidManifest(config, (c) => {
    c.modResults = applyBackupRules(c.modResults)
    return c
  })
  // no mod reads or writes res/xml, so the files are written as they are
  return withDangerousMod(withManifest, [
    'android',
    async (c) => {
      const main = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main')
      for (const [file, text] of Object.entries(RULES_FILES)) {
        const at = path.join(main, file)
        await fs.promises.mkdir(path.dirname(at), { recursive: true })
        await fs.promises.writeFile(at, text)
      }
      return c
    },
  ])
}
