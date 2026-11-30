/**
 * Section colors (T35): hex strings, measured in OKLab (a color space where equal distances
 * look about equally different) so new sections get colors that are easy to tell apart.
 */

/** "#rrggbb", the only shape a stored color may have (it goes straight into CSS). */
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

/** An HSL color (hue in degrees, saturation and lightness 0–1) as "#rrggbb". */
export function hslToHex(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

/** The app's section tone for a hue: the same saturation and lightness every chip uses. */
export const hueColor = (hue: number) => hslToHex(hue, 0.55, 0.6)

/** Gray: a section without a kind, from before sections had their own colors. */
export const GRAY = '#8b919b'

function oklab(hex: string): [number, number, number] {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = [lin(1), lin(3), lin(5)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** How different two colors look (OKLab distance: ~0.02 is barely visible, 0.1+ clearly different). */
export function colorDistance(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a)
  const [l2, a2, b2] = oklab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2)
}

/** The swatches offered for a section, in rainbow order, with names for screen readers. The section kinds' colors are among them. */
export const SECTION_SWATCHES: { name: string; color: string }[] = [
  { name: 'Red', hue: 10 },
  { name: 'Orange', hue: 28 },
  { name: 'Yellow', hue: 45 },
  { name: 'Lime', hue: 95 },
  { name: 'Green', hue: 125 },
  { name: 'Mint', hue: 150 },
  { name: 'Sky', hue: 190 },
  { name: 'Blue', hue: 215 },
  { name: 'Indigo', hue: 245 },
  { name: 'Purple', hue: 270 },
  { name: 'Magenta', hue: 300 },
  { name: 'Pink', hue: 330 },
].map(({ name, hue }) => ({ name, color: hueColor(hue) }))

/** What a new color is picked from: the swatches first, then hues in between them. */
const CANDIDATES = [...SECTION_SWATCHES.map((s) => s.color), ...Array.from({ length: 36 }, (_, i) => hueColor(i * 10 + 5))]

/** Close enough to an existing color that a new section shouldn't take it. */
const TOO_CLOSE = 0.07

/**
 * A color for a new section that's easy to tell from the `taken` ones: `preferred` (its
 * kind's color: Chorus is pink) if nothing near it is taken, else the candidate farthest
 * from every taken color. With up to a dozen or so sections they all look different.
 */
export function distinctColor(taken: string[], preferred: string | null = null): string {
  const nearest = (c: string) => Math.min(Infinity, ...taken.map((t) => colorDistance(c, t)))
  if (preferred && nearest(preferred) >= TOO_CLOSE) return preferred
  let best = CANDIDATES[0]
  let bestDistance = -1
  for (const c of CANDIDATES) {
    const d = nearest(c)
    if (d > bestDistance + 1e-9) {
      best = c
      bestDistance = d
    }
  }
  return best
}
