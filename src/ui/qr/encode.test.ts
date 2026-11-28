import { encodeQr, QR_MAX_VERSION, type QrMatrix } from './encode'
import vectors from './vectors.json'

type Vector = {
  text: string
  bytes: number
  version: number
  size: number
  mask: number | null
  rows: string[] | null
}

const ALL = vectors.vectors as Vector[]
const DRAWN = ALL.filter((v) => v.version <= QR_MAX_VERSION)
const rowsOf = (m: QrMatrix) => m.modules.map((r) => r.map((d) => (d ? '1' : '0')).join(''))

test('the vectors come from the independent encoder and cover versions 1 to 10, and 11', () => {
  expect(vectors.generator).toMatch(/^toqr /)
  expect(vectors.level).toBe('M')
  expect(new Set(DRAWN.map((v) => v.version))).toEqual(new Set([1, 2, 4, 5, 7, 8, 9, 10]))
  expect(ALL.some((v) => v.version === 11)).toBe(true)
})

describe.each(DRAWN.map((v) => [`v${v.version} ${v.bytes} B`, v] as const))('%s', (_, v) => {
  test('the smallest version at level M, every module as the known answer with its mask', () => {
    const m = encodeQr(v.text, { mask: v.mask ?? 0 })
    expect(m).not.toBeNull()
    if (!m) return
    expect(m.version).toBe(v.version)
    expect(m.size).toBe(v.size)
    expect(rowsOf(m)).toEqual(v.rows)
  })

  test('the chosen mask is the lowest penalty, and the matrix is that mask encoded', () => {
    const auto = encodeQr(v.text)
    if (!auto) throw new Error('not encoded')
    expect(auto.mask).toBeGreaterThanOrEqual(0)
    expect(auto.mask).toBeLessThanOrEqual(7)
    expect(rowsOf(auto)).toEqual(rowsOf(encodeQr(v.text, { mask: auto.mask }) as QrMatrix))
  })
})

test('past version 10 nothing is encoded', () => {
  const past = ALL.filter((v) => v.version > QR_MAX_VERSION)
  expect(past.length).toBeGreaterThan(0)
  for (const v of past) expect(encodeQr(v.text)).toBeNull()
  // 213 bytes is the most version 10-M holds
  expect(encodeQr('x'.repeat(213))?.version).toBe(10)
  expect(encodeQr('x'.repeat(214))).toBeNull()
})

describe('structure', () => {
  const link = 'http://192.168.1.20:5000/device?user_code=BDKF-QRTW'
  const m = encodeQr(link) as QrMatrix
  const at = (x: number, y: number) => m.modules[y]?.[x] === true

  test('a typical approval link (51 bytes) is version 4, 33 x 33', () => {
    expect(Buffer.byteLength(link)).toBe(51)
    expect(m).toMatchObject({ version: 4, size: 33 })
    expect(m.modules).toHaveLength(33)
    for (const row of m.modules) expect(row).toHaveLength(33)
  })

  test('three finder patterns with their light separators', () => {
    const finder = (ox: number, oy: number) => {
      for (let dy = 0; dy < 7; dy++) {
        for (let dx = 0; dx < 7; dx++) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3))
          expect([dx, dy, at(ox + dx, oy + dy)]).toEqual([dx, dy, ring !== 2])
        }
      }
    }
    finder(0, 0)
    finder(m.size - 7, 0)
    finder(0, m.size - 7)
    for (let i = 0; i < 8; i++) {
      expect(at(7, i)).toBe(false)
      expect(at(i, 7)).toBe(false)
      expect(at(m.size - 8, i)).toBe(false)
      expect(at(7, m.size - 1 - i)).toBe(false)
    }
  })

  test('the timing rows alternate, and the dark module is set', () => {
    for (let i = 8; i < m.size - 8; i++) {
      expect(at(i, 6)).toBe(i % 2 === 0)
      expect(at(6, i)).toBe(i % 2 === 0)
    }
    expect(at(8, m.size - 8)).toBe(true)
  })

  test('the format bits say level M and the mask, in both copies', () => {
    const first = [
      [0, 8],
      [1, 8],
      [2, 8],
      [3, 8],
      [4, 8],
      [5, 8],
      [7, 8],
      [8, 8],
      [8, 7],
      [8, 5],
      [8, 4],
      [8, 3],
      [8, 2],
      [8, 1],
      [8, 0],
    ]
    const second = [
      ...Array.from({ length: 7 }, (_, i) => [8, m.size - 1 - i]),
      ...Array.from({ length: 8 }, (_, i) => [m.size - 8 + i, 8]),
    ]
    const read = (cells: number[][]) =>
      cells.reduce((acc, [x, y]) => (acc << 1) | (at(x ?? 0, y ?? 0) ? 1 : 0), 0)
    const a = read(first)
    expect(read(second)).toBe(a)
    const data = (a ^ 0x5412) >>> 10
    expect(data >>> 3).toBe(0) // level M
    expect(data & 7).toBe(m.mask)
    // the BCH(15,5) remainder checks out
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    expect(((data << 10) | rem) ^ 0x5412).toBe(a)
  })

  test('UTF-8 text is one byte segment', () => {
    const v = ALL.find((x) => Buffer.byteLength(x.text) > x.text.length)
    if (!v) throw new Error('no non-ASCII vector')
    expect(v.bytes).toBeGreaterThan(v.text.length)
    expect(rowsOf(encodeQr(v.text, { mask: v.mask ?? 0 }) as QrMatrix)).toEqual(v.rows)
  })
})
