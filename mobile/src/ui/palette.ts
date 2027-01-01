/**
 * Colour tokens for the glass look, light and dark. Plain data with no React Native imports, so
 * `spec/glass.spec.ts` can check every text colour's contrast against the glass it sits on.
 *
 * How the layers stack, back to front:
 *   1. `backdrop.base`, a flat colour filling the screen.
 *   2. `backdrop.glows`, soft coloured glows drawn on top at `alpha`. They give the blur something to show.
 *   3. Glass surfaces (cards, tab bar, sheets): the blurred backdrop with `glass.*` tint laid over it.
 *   4. Text and icons.
 *
 * Tints are fairly opaque on purpose: the glass reads as frosted, and text stays above WCAG AA
 * contrast (4.5:1) wherever a glow passes behind it.
 */

export type Glow = { color: string; alpha: number; x: number; y: number; r: number };

export type Palette = {
  /** Text colours. */
  text: string;
  sub: string;
  blue: string;
  green: string;
  red: string;
  orange: string;
  /** Fill behind white text: filled buttons and the selected chip. */
  accent: string;
  /** Solid surfaces, used when Reduce Transparency is on, and for small controls. */
  bg: string;
  card: string;
  line: string;
  fill: string;
  segment: string;
  /** The layers behind glass. Glow x, y and r are fractions of the screen size. */
  backdrop: { base: string; glows: Glow[] };
  glass: {
    /** Tint over the blur for cards and sheets. */
    card: string;
    /** Tint over the blur for the tab bar, a little lighter than cards so it reads as floating. */
    bar: string;
    /** Hairline drawn around glass, brighter at the top, like light catching an edge. */
    edge: string;
    highlight: string;
    /** Tint for text boxes and other controls that sit on glass. */
    control: string;
    /** Blur strength for expo-blur (0 to 100). */
    blur: number;
    tint: 'light' | 'dark';
  };
};

export const light: Palette = {
  text: '#000000',
  sub: '#545459',
  // A shade darker than the iOS system colours, so 17-point text passes 4.5:1 on frosted white.
  blue: '#0062CC',
  green: '#1E7A34',
  red: '#C80013',
  orange: '#B32E00',
  accent: '#0062CC',
  bg: '#F2F2F7',
  card: '#FFFFFF',
  line: 'rgba(60, 60, 67, 0.22)',
  fill: 'rgba(118, 118, 128, 0.14)',
  segment: '#FFFFFF',
  backdrop: {
    base: '#EEF1F8',
    glows: [
      { color: '#7FB2FF', alpha: 0.34, x: 0.05, y: 0.02, r: 0.75 },
      { color: '#9EE6C8', alpha: 0.3, x: 0.95, y: 0.35, r: 0.65 },
      { color: '#FFC3A8', alpha: 0.3, x: 0.15, y: 0.8, r: 0.7 },
      { color: '#C8B8FF', alpha: 0.28, x: 0.9, y: 1.0, r: 0.6 },
    ],
  },
  glass: {
    card: 'rgba(255, 255, 255, 0.68)',
    bar: 'rgba(255, 255, 255, 0.6)',
    edge: 'rgba(255, 255, 255, 0.55)',
    highlight: 'rgba(255, 255, 255, 0.9)',
    control: 'rgba(255, 255, 255, 0.55)',
    blur: 40,
    tint: 'light',
  },
};

export const dark: Palette = {
  text: '#FFFFFF',
  sub: '#A1A1A8',
  blue: '#3D9BFF',
  green: '#30D158',
  red: '#FF6961',
  orange: '#FFA733',
  accent: '#0062D1',
  bg: '#000000',
  card: '#1C1C1E',
  line: 'rgba(84, 84, 88, 0.6)',
  fill: 'rgba(118, 118, 128, 0.24)',
  segment: '#636366',
  backdrop: {
    base: '#05060A',
    glows: [
      { color: '#1D4ED8', alpha: 0.34, x: 0.05, y: 0.02, r: 0.75 },
      { color: '#0F766E', alpha: 0.3, x: 0.95, y: 0.35, r: 0.65 },
      { color: '#9A3412', alpha: 0.28, x: 0.15, y: 0.8, r: 0.7 },
      { color: '#6D28D9', alpha: 0.28, x: 0.9, y: 1.0, r: 0.6 },
    ],
  },
  glass: {
    card: 'rgba(28, 28, 32, 0.62)',
    bar: 'rgba(28, 28, 32, 0.55)',
    edge: 'rgba(255, 255, 255, 0.12)',
    highlight: 'rgba(255, 255, 255, 0.22)',
    control: 'rgba(0, 0, 0, 0.28)',
    blur: 50,
    tint: 'dark',
  },
};
