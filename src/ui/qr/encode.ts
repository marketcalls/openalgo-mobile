/*
 * QR Code generator library (TypeScript)
 *
 * Copyright (c) Project Nayuki. (MIT License)
 * https://www.nayuki.io/page/qr-code-generator-library
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in an action of contract, tort or otherwise, arising from,
 *   out of or in connection with the Software or the use or other dealings in the
 *   Software.
 */

// Vendored and trimmed for OpenAlgo Mobile (design 5.3, the device sign-in QR): one byte-mode
// segment, versions 1 to 10, error correction level M (never boosted), the eight masks chosen by
// the standard penalty. Nothing else of the library is kept. Known answers: vectors.json, written
// by scripts/gen-qr-vectors.mjs with an independent encoder.

/** The largest version the app draws (57 x 57 modules); a longer text draws nothing. */
export const QR_MAX_VERSION = 10

export type QrMatrix = {
  version: number
  /** Modules per side: 17 + 4 x version. */
  size: number
  /** The mask the penalty chose (or the one asked for), 0 to 7. */
  mask: number
  /** `modules[y][x]`, true for a dark module. No quiet zone. */
  modules: readonly (readonly boolean[])[]
}

// Error correction level M, versions 0 (unused) to 10 (ISO/IEC 18004 table 9).
const ECC_CODEWORDS_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26]
const NUM_ERROR_CORRECTION_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5]
/** Level M's two format bits. */
const ECL_FORMAT_BITS = 0
const MODE_BYTE = 0x4

const PENALTY_N1 = 3
const PENALTY_N2 = 3
const PENALTY_N3 = 40
const PENALTY_N4 = 10

/** The text's UTF-8 bytes (no TextEncoder: Hermes builds differ in what they ship). */
function utf8(text: string): number[] {
  const out: number[] = []
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0
    if (cp < 0x80) out.push(cp)
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      )
    }
  }
  return out
}

const getBit = (x: number, i: number): boolean => ((x >>> i) & 1) !== 0

/** Data and ECC bits a version holds, after the function patterns. */
function getNumRawDataModules(ver: number): number {
  let result = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const numAlign = Math.floor(ver / 7) + 2
    result -= (25 * numAlign - 10) * numAlign - 55
    if (ver >= 7) result -= 36
  }
  return result
}

function getNumDataCodewords(ver: number): number {
  return (
    Math.floor(getNumRawDataModules(ver) / 8) -
    (ECC_CODEWORDS_PER_BLOCK[ver] ?? 0) * (NUM_ERROR_CORRECTION_BLOCKS[ver] ?? 0)
  )
}

/** The byte segment's character-count width. */
const countBits = (ver: number) => (ver <= 9 ? 8 : 16)

// Reed-Solomon over GF(2^8/0x11D).
function reedSolomonMultiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function reedSolomonComputeDivisor(degree: number): number[] {
  const result: number[] = []
  for (let i = 0; i < degree - 1; i++) result.push(0)
  result.push(1)
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < result.length; j++) {
      result[j] = reedSolomonMultiply(result[j] ?? 0, root)
      if (j + 1 < result.length) result[j] = (result[j] ?? 0) ^ (result[j + 1] ?? 0)
    }
    root = reedSolomonMultiply(root, 0x02)
  }
  return result
}

function reedSolomonComputeRemainder(
  data: readonly number[],
  divisor: readonly number[],
): number[] {
  const result = divisor.map(() => 0)
  for (const b of data) {
    const factor = b ^ (result.shift() ?? 0)
    result.push(0)
    divisor.forEach((coef, i) => {
      result[i] = (result[i] ?? 0) ^ reedSolomonMultiply(coef, factor)
    })
  }
  return result
}

class Builder {
  readonly size: number
  readonly modules: boolean[][]
  readonly isFunction: boolean[][]

  constructor(readonly version: number) {
    this.size = version * 4 + 17
    this.modules = Array.from({ length: this.size }, () => Array<boolean>(this.size).fill(false))
    this.isFunction = Array.from({ length: this.size }, () => Array<boolean>(this.size).fill(false))
  }

  private setFunctionModule(x: number, y: number, isDark: boolean): void {
    const row = this.modules[y]
    const fn = this.isFunction[y]
    if (!row || !fn) return
    row[x] = isDark
    fn[x] = true
  }

  drawFunctionPatterns(): void {
    for (let i = 0; i < this.size; i++) {
      this.setFunctionModule(6, i, i % 2 === 0)
      this.setFunctionModule(i, 6, i % 2 === 0)
    }
    this.drawFinderPattern(3, 3)
    this.drawFinderPattern(this.size - 4, 3)
    this.drawFinderPattern(3, this.size - 4)
    const pos = this.getAlignmentPatternPositions()
    const n = pos.length
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (!((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0))) {
          this.drawAlignmentPattern(pos[i] ?? 0, pos[j] ?? 0)
        }
      }
    }
    this.drawFormatBits(0) // a placeholder, overwritten once the mask is known
    this.drawVersion()
  }

  drawFormatBits(mask: number): void {
    const data = (ECL_FORMAT_BITS << 3) | mask
    let rem = data
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const bits = ((data << 10) | rem) ^ 0x5412
    // around the top left finder
    for (let i = 0; i <= 5; i++) this.setFunctionModule(8, i, getBit(bits, i))
    this.setFunctionModule(8, 7, getBit(bits, 6))
    this.setFunctionModule(8, 8, getBit(bits, 7))
    this.setFunctionModule(7, 8, getBit(bits, 8))
    for (let i = 9; i < 15; i++) this.setFunctionModule(14 - i, 8, getBit(bits, i))
    // the second copy, by the other two finders
    for (let i = 0; i < 8; i++) this.setFunctionModule(this.size - 1 - i, 8, getBit(bits, i))
    for (let i = 8; i < 15; i++) this.setFunctionModule(8, this.size - 15 + i, getBit(bits, i))
    this.setFunctionModule(8, this.size - 8, true) // always dark
  }

  private drawVersion(): void {
    if (this.version < 7) return
    let rem = this.version
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const bits = (this.version << 12) | rem
    for (let i = 0; i < 18; i++) {
      const color = getBit(bits, i)
      const a = this.size - 11 + (i % 3)
      const b = Math.floor(i / 3)
      this.setFunctionModule(a, b, color)
      this.setFunctionModule(b, a, color)
    }
  }

  private drawFinderPattern(x: number, y: number): void {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        const xx = x + dx
        const yy = y + dy
        if (xx >= 0 && xx < this.size && yy >= 0 && yy < this.size) {
          this.setFunctionModule(xx, yy, dist !== 2 && dist !== 4)
        }
      }
    }
  }

  private drawAlignmentPattern(x: number, y: number): void {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        this.setFunctionModule(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
      }
    }
  }

  private getAlignmentPatternPositions(): number[] {
    if (this.version === 1) return []
    const numAlign = Math.floor(this.version / 7) + 2
    const step = Math.floor((this.version * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2
    const result = [6]
    for (let pos = this.size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos)
    return result
  }

  addEccAndInterleave(data: readonly number[]): number[] {
    const ver = this.version
    const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ver] ?? 1
    const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ver] ?? 0
    const rawCodewords = Math.floor(getNumRawDataModules(ver) / 8)
    const numShortBlocks = numBlocks - (rawCodewords % numBlocks)
    const shortBlockLen = Math.floor(rawCodewords / numBlocks)
    const blocks: number[][] = []
    const rsDiv = reedSolomonComputeDivisor(blockEccLen)
    for (let i = 0, k = 0; i < numBlocks; i++) {
      const dat = data.slice(k, k + shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1))
      k += dat.length
      const ecc = reedSolomonComputeRemainder(dat, rsDiv)
      if (i < numShortBlocks) dat.push(0)
      blocks.push(dat.concat(ecc))
    }
    const result: number[] = []
    const len = blocks[0]?.length ?? 0
    for (let i = 0; i < len; i++) {
      blocks.forEach((block, j) => {
        if (i !== shortBlockLen - blockEccLen || j >= numShortBlocks) result.push(block[i] ?? 0)
      })
    }
    return result
  }

  drawCodewords(data: readonly number[]): void {
    let i = 0
    for (let right = this.size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5
      for (let vert = 0; vert < this.size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j
          const upward = ((right + 1) & 2) === 0
          const y = upward ? this.size - 1 - vert : vert
          const row = this.modules[y]
          if (row && !this.isFunction[y]?.[x] && i < data.length * 8) {
            row[x] = getBit(data[i >>> 3] ?? 0, 7 - (i & 7))
            i++
          }
        }
      }
    }
  }

  /** XORs mask `mask` over the data modules; applying it twice undoes it. */
  applyMask(mask: number): void {
    for (let y = 0; y < this.size; y++) {
      const row = this.modules[y]
      const fn = this.isFunction[y]
      if (!row || !fn) continue
      for (let x = 0; x < this.size; x++) {
        let invert: boolean
        switch (mask) {
          case 0:
            invert = (x + y) % 2 === 0
            break
          case 1:
            invert = y % 2 === 0
            break
          case 2:
            invert = x % 3 === 0
            break
          case 3:
            invert = (x + y) % 3 === 0
            break
          case 4:
            invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
            break
          case 5:
            invert = ((x * y) % 2) + ((x * y) % 3) === 0
            break
          case 6:
            invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0
            break
          default:
            invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
        }
        if (!fn[x] && invert) row[x] = !row[x]
      }
    }
  }

  getPenaltyScore(): number {
    const size = this.size
    const at = (x: number, y: number) => this.modules[y]?.[x] ?? false
    let result = 0
    // runs of one colour, and finder-like patterns, in rows then columns
    for (const byRow of [true, false]) {
      for (let a = 0; a < size; a++) {
        let runColor = false
        let run = 0
        const history = [0, 0, 0, 0, 0, 0, 0]
        for (let b = 0; b < size; b++) {
          const color = byRow ? at(b, a) : at(a, b)
          if (color === runColor) {
            run++
            if (run === 5) result += PENALTY_N1
            else if (run > 5) result++
          } else {
            this.finderPenaltyAddHistory(run, history)
            if (!runColor) result += this.finderPenaltyCountPatterns(history) * PENALTY_N3
            runColor = color
            run = 1
          }
        }
        result += this.finderPenaltyTerminateAndCount(runColor, run, history) * PENALTY_N3
      }
    }
    // 2 x 2 blocks of one colour
    for (let y = 0; y < size - 1; y++) {
      for (let x = 0; x < size - 1; x++) {
        const color = at(x, y)
        if (color === at(x + 1, y) && color === at(x, y + 1) && color === at(x + 1, y + 1)) {
          result += PENALTY_N2
        }
      }
    }
    // the balance of dark and light
    let dark = 0
    for (const row of this.modules) for (const color of row) if (color) dark++
    const total = size * size
    const k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1
    result += k * PENALTY_N4
    return result
  }

  private finderPenaltyCountPatterns(h: readonly number[]): number {
    const n = h[1] ?? 0
    const core = n > 0 && h[2] === n && h[3] === n * 3 && h[4] === n && h[5] === n
    const h0 = h[0] ?? 0
    const h6 = h[6] ?? 0
    return (core && h0 >= n * 4 && h6 >= n ? 1 : 0) + (core && h6 >= n * 4 && h0 >= n ? 1 : 0)
  }

  private finderPenaltyTerminateAndCount(color: boolean, run: number, h: number[]): number {
    let length = run
    if (color) {
      this.finderPenaltyAddHistory(length, h)
      length = 0
    }
    length += this.size // the light border after the last run
    this.finderPenaltyAddHistory(length, h)
    return this.finderPenaltyCountPatterns(h)
  }

  private finderPenaltyAddHistory(run: number, h: number[]): void {
    const length = h[0] === 0 ? run + this.size : run // the light border before the first run
    h.pop()
    h.unshift(length)
  }
}

/**
 * Encodes `text` (as UTF-8, one byte segment) at level M in the smallest version that holds it,
 * or null when that would be past QR_MAX_VERSION. `mask` forces a mask (the known-answer tests);
 * otherwise the lowest penalty wins, the first on a tie.
 */
export function encodeQr(text: string, o: { mask?: number } = {}): QrMatrix | null {
  const bytes = utf8(text)
  let version = 1
  for (; ; version++) {
    if (version > QR_MAX_VERSION) return null
    if (4 + countBits(version) + bytes.length * 8 <= getNumDataCodewords(version) * 8) break
  }

  const bits: boolean[] = []
  const append = (value: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push(getBit(value, i))
  }
  append(MODE_BYTE, 4)
  append(bytes.length, countBits(version))
  for (const b of bytes) append(b, 8)
  const capacity = getNumDataCodewords(version) * 8
  append(0, Math.min(4, capacity - bits.length))
  append(0, (8 - (bits.length % 8)) % 8)
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) append(pad, 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) byte = (byte << 1) | (bits[i + j] ? 1 : 0)
    data.push(byte)
  }

  const qr = new Builder(version)
  qr.drawFunctionPatterns()
  qr.drawCodewords(qr.addEccAndInterleave(data))
  let mask = o.mask ?? -1
  if (mask < 0 || mask > 7) {
    let min = Number.POSITIVE_INFINITY
    for (let i = 0; i < 8; i++) {
      qr.applyMask(i)
      qr.drawFormatBits(i)
      const penalty = qr.getPenaltyScore()
      if (penalty < min) {
        mask = i
        min = penalty
      }
      qr.applyMask(i)
    }
  }
  qr.applyMask(mask)
  qr.drawFormatBits(mask)
  return { version, size: qr.size, mask, modules: qr.modules }
}
