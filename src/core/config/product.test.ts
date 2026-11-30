import { namedVersion, productFromVersion, readProduct, serverName, serverProduct } from './product'
import { normalizeVersion } from './version'

describe('owner 2026-11-30: OpenAlgo web or OpenAlgo Desktop', () => {
  test("a `product` field: 'desktop' is Desktop, any other string is web, anything else names none", () => {
    expect(readProduct('desktop')).toBe('desktop')
    expect(readProduct(' Desktop ')).toBe('desktop')
    expect(readProduct('web')).toBe('web')
    // an unknown product is web (owner 2026-11-30)
    expect(readProduct('tv')).toBe('web')
    expect(readProduct('')).toBe('web')
    for (const v of [undefined, null, 1, true, {}, ['desktop']]) expect(readProduct(v)).toBeNull()
  })

  test('without one, a three-part version with major 1 is Desktop: 1.0.10, 1.0.11', () => {
    for (const v of ['1.0.10', '1.0.11', '1.2.0', '1.0.11-rc.1']) {
      expect([v, productFromVersion(v)]).toEqual([v, 'desktop'])
    }
  })

  test('web stays web: four-part 2.x (2.0.3.8), a three-part 2.x, the four-part 1.0.0.41, none', () => {
    for (const v of ['2.0.3.8', '2.0.3.7', '2.0.3', '2.1.0', '1.0.0.41', '1.0', '10.0.1', null]) {
      expect([v, productFromVersion(v)]).toEqual([v, 'web'])
    }
  })

  test("discovery's product beats app-info's, which beats the version's shape", () => {
    expect(serverProduct({ version: '1.0.11' })).toBe('desktop')
    expect(serverProduct({ version: '2.0.3.8' })).toBe('web')
    expect(serverProduct({ appInfo: 'desktop', version: '2.5.0.0' })).toBe('desktop')
    expect(serverProduct({ appInfo: 'web', version: '1.0.11' })).toBe('web')
    expect(serverProduct({ appInfo: null, version: '1.0.11' })).toBe('desktop')
    // both named and they disagree: discovery wins (owner 2026-11-30)
    expect(serverProduct({ discovery: 'desktop', appInfo: 'web', version: '2.0.3.8' })).toBe(
      'desktop',
    )
    expect(serverProduct({ discovery: 'web', appInfo: 'desktop', version: '1.0.11' })).toBe('web')
    expect(serverProduct({ discovery: null, appInfo: 'desktop', version: null })).toBe('desktop')
  })

  test('normalizeVersion leaves a three-part Desktop version as it is', () => {
    expect(normalizeVersion('1.0.10')).toBe('1.0.10')
    expect(normalizeVersion(' v1.0.11 ')).toBe('1.0.11')
  })

  test('the names the app shows: "OpenAlgo 2.0.3.8", "OpenAlgo Desktop 1.0.11"', () => {
    expect(serverName('web', '2.0.3.8')).toBe('OpenAlgo 2.0.3.8')
    expect(serverName('desktop', '1.0.11')).toBe('OpenAlgo Desktop 1.0.11')
    // beside a bare web version (as the gates always said) a Desktop one is named
    expect(namedVersion('web', '2.0.3.8')).toBe('2.0.3.8')
    expect(namedVersion('desktop', '1.0.11')).toBe('OpenAlgo Desktop 1.0.11')
  })
})
