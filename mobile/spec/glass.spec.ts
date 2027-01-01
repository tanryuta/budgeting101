/**
 * Every text colour must stay readable on the glass it sits on (WCAG AA: 4.5 to 1 for body text).
 *
 * Glass is see-through, so the colour behind text depends on which glow of the backdrop is under it.
 * The worst case is a glow at full strength with no blur to soften it, or two glows overlapping, so
 * those are the backdrops checked. Blur only averages colours, so real screens are never worse.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrast, over, parseColor, type RGBA } from '../src/ui/contrast';
import { dark, light, type Palette } from '../src/ui/palette';

const AA = 4.5;

function backdrops(p: Palette): RGBA[] {
  const base = parseColor(p.backdrop.base);
  const glows = p.backdrop.glows.map((g) => ({ color: parseColor(g.color), alpha: g.alpha }));
  const out = [base, ...glows.map((g) => over(g.color, base, g.alpha))];
  for (const [i, a] of glows.entries())
    for (const b of glows.slice(i + 1)) out.push(over(b.color, over(a.color, base, a.alpha), b.alpha));
  return out;
}

/** The weakest contrast of `text` over all of `backgrounds`. */
const worst = (text: string, backgrounds: RGBA[]) => Math.min(...backgrounds.map((b) => contrast(parseColor(text), b)));

for (const [name, p] of [['light', light], ['dark', dark]] as const) {
  const behind = backdrops(p);
  const card = behind.map((b) => over(parseColor(p.glass.card), b));
  const bar = behind.map((b) => over(parseColor(p.glass.bar), b));
  const controlOnCard = card.map((b) => over(parseColor(p.glass.control), b));
  const controlOnBackdrop = behind.map((b) => over(parseColor(p.glass.control), b));
  const solid = [parseColor(p.card), parseColor(p.bg)];
  const colours = ['text', 'sub', 'blue', 'green', 'red', 'orange'] as const;

  test(`${name}: every text colour is readable on glass cards and on solid surfaces`, () => {
    for (const k of colours) {
      assert.ok(worst(p[k], card) >= AA, `${k} on a glass card: ${worst(p[k], card).toFixed(2)}`);
      assert.ok(worst(p[k], solid) >= AA, `${k} with Reduce Transparency: ${worst(p[k], solid).toFixed(2)}`);
    }
  });

  test(`${name}: text in text boxes is readable, on a card or straight on the backdrop`, () => {
    for (const k of ['text', 'sub'] as const) {
      assert.ok(worst(p[k], controlOnCard) >= AA, `${k} in a box on a card`);
      assert.ok(worst(p[k], controlOnBackdrop) >= AA, `${k} in a box on the backdrop`);
    }
  });

  test(`${name}: titles, captions and notes are readable on the backdrop itself`, () => {
    // Only these two colours are used straight on the backdrop. Coloured messages sit on a glass pill.
    for (const k of ['text', 'sub'] as const) assert.ok(worst(p[k], behind) >= AA, `${k} on the backdrop`);
  });

  test(`${name}: tab bar labels and white button text are readable`, () => {
    assert.ok(worst(p.sub, bar) >= AA, 'inactive tab label');
    assert.ok(worst(p.blue, bar) >= AA, 'selected tab label');
    assert.ok(contrast(parseColor('#FFFFFF'), parseColor(p.accent)) >= AA, 'white on a filled button');
  });
}

test('contrast maths matches known WCAG values', () => {
  assert.equal(contrast(parseColor('#000'), parseColor('#FFFFFF')), 21);
  assert.equal(contrast(parseColor('#777777'), parseColor('#777777')), 1);
  // #767676 is the lightest grey that passes AA on white.
  assert.ok(contrast(parseColor('#767676'), parseColor('#FFF')) >= 4.5);
  assert.ok(contrast(parseColor('#777777'), parseColor('#FFF')) < 4.5);
  // Half-transparent black over white is mid grey.
  const mid = over(parseColor('rgba(0, 0, 0, 0.5)'), parseColor('#FFF'));
  assert.deepEqual([mid.r, mid.g, mid.b, mid.a], [127.5, 127.5, 127.5, 1]);
});
