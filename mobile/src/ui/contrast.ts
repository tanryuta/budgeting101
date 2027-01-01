/**
 * WCAG 2 contrast maths for colours that are partly see-through.
 * Glass is a tint laid over whatever is behind it, so a text colour has to be checked against the
 * colour you actually end up seeing: the tint blended over the backdrop.
 */

export type RGBA = { r: number; g: number; b: number; a: number };

/** Reads '#RGB', '#RRGGBB' or 'rgba(r, g, b, a)'. */
export function parseColor(css: string): RGBA {
  const s = css.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const fn = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(s);
  if (fn) return { r: +fn[1], g: +fn[2], b: +fn[3], a: fn[4] === undefined ? 1 : +fn[4] };
  throw new Error(`Not a colour this helper reads: ${css}`);
}

/** `top` drawn over `bottom` with `top`'s own alpha times `alpha`. The result is opaque if `bottom` is. */
export function over(top: RGBA, bottom: RGBA, alpha = 1): RGBA {
  const a = top.a * alpha;
  const mix = (t: number, b: number) => t * a + b * (1 - a);
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: a + bottom.a * (1 - a) };
}

/** Relative luminance, as WCAG 2 defines it. */
export function luminance({ r, g, b }: RGBA) {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** From 1 (no contrast) to 21 (black on white). Body text needs 4.5 for WCAG AA. */
export function contrast(a: RGBA, b: RGBA) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
