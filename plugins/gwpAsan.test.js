const { applyGwpAsanNever, MODE } = require('./gwpAsan')

describe('applyGwpAsanNever', () => {
  test('sets gwpAsanMode never on <application>, keeping its other attributes', () => {
    const manifest = {
      manifest: {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        application: [
          { $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false' } },
        ],
      },
    }
    const out = applyGwpAsanNever(manifest)
    expect(MODE).toBe('android:gwpAsanMode')
    expect(out.manifest.application[0].$).toEqual({
      'android:name': '.MainApplication',
      'android:allowBackup': 'false',
      [MODE]: 'never',
    })
  })

  test('an <application> with no attributes gets it too', () => {
    const out = applyGwpAsanNever({ manifest: { application: [{}] } })
    expect(out.manifest.application[0].$).toEqual({ [MODE]: 'never' })
  })

  test('a manifest without <application> fails the prebuild', () => {
    expect(() => applyGwpAsanNever({ manifest: {} })).toThrow('no <application>')
  })
})
