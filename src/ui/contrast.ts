// WCAG 2.x contrast between two colours (#rrggbb or #rrggbbaa). A translucent foreground is laid
// over the background first, and a translucent background over `base` (the screen behind both).

type Rgba = [number, number, number, number]

function parse(hex: string): Rgba {
  const h = hex.replace('#', '')
  const at = (i: number) => Number.parseInt(h.slice(i, i + 2), 16)
  return [at(0), at(2), at(4), h.length >= 8 ? at(6) / 255 : 1]
}

const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3]
  return [
    top[0] * a + under[0] * (1 - a),
    top[1] * a + under[1] * (1 - a),
    top[2] * a + under[2] * (1 - a),
    1,
  ]
}

function luminance([r, g, b]: Rgba): number {
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** The contrast ratio, 1 to 21, of `fg` on `bg` (itself over `base`, white unless given). */
export function contrastRatio(fg: string, bg: string, base = '#ffffff'): number {
  const back = over(parse(bg), parse(base))
  const front = over(parse(fg), back)
  const [hi, lo] = [luminance(front), luminance(back)].sort((a, b) => b - a) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}
