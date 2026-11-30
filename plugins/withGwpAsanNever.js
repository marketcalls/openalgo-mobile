const { withAndroidManifest } = require('expo/config-plugins')
const { applyGwpAsanNever } = require('./gwpAsan')

module.exports = function withGwpAsanNever(config) {
  return withAndroidManifest(config, (c) => {
    c.modResults = applyGwpAsanNever(c.modResults)
    return c
  })
}
