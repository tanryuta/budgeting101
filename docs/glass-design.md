# The iPhone app's glass look

The app's screens sit on a soft, coloured background, and their panels (cards, the tab bar, sheets, text
boxes, messages) are frosted glass in front of it. It is an original design in the spirit of iOS
translucency, built from a few parts in `mobile/src/ui/`.

## The layers

From back to front:

1. **Backdrop** (`Backdrop` in `glass.tsx`): a flat base colour with four large, faint radial glows (blue,
   mint, peach and lavender in light mode, deeper versions in dark mode). It is drawn once behind the whole
   app, and once more inside each sheet, because a sheet is a separate window.
2. **Glass** (`Glass` in `glass.tsx`): a see-through tint over whatever is behind it, a hairline edge, and a
   brighter line along the top edge, as if light caught it. There are three tints: `card` for cards and
   sheets, `bar` for the tab bar, and `control` for text boxes and pickers.
3. **Text and icons.**

Every colour is in `palette.ts`, in one place, with light and dark versions. `palette.ts` has no React
Native imports, so the tests can load it on their own.

## Where real blur is used, and where it is not

Only the tab bar uses real blur (expo-blur), because it is the one surface that content scrolls under.
Cards scroll together with their content, so all that is ever behind a card is the backdrop, which is already
a smooth gradient: blurring it would look the same and cost one native blur view per card. Cards therefore use
the tint alone. The same goes for the rows of the Transactions list, which are drawn one by one.

Android's blur in expo-blur is still experimental, so on Android the tab bar uses the tint alone as well.

## Readable on any part of the glass

Text has to pass WCAG AA (a contrast of 4.5 to 1) wherever it sits, and what is behind see-through glass
changes across the screen. `mobile/spec/glass.spec.ts` checks every text colour against the worst case:

- each glow at full strength, and every pair of glows overlapping, with no blur to soften them (blur only
  averages colours, so a real screen is never worse than this);
- then the glass tint on top, for cards, the tab bar, and text boxes on a card or on the backdrop;
- and the solid colours used when Reduce Transparency is on.

Meeting this meant a few changes from the iOS system colours. Blue, green, red and orange text are a shade
darker in light mode (iOS's `#007AFF` blue is 4.0 to 1 on white, under AA for 17-point text), and filled
buttons use a slightly darker blue (`accent`) so their white label passes in dark mode too. Only black or
white text and the secondary grey are used straight on the backdrop. Coloured messages, such as errors and
the offline notice, sit on a small glass pill, so they are always checked against glass.

## Accessibility settings

`LookProvider` reads two iOS settings once for the whole app and follows them while it is open:

| Setting | What changes |
|---|---|
| Reduce Transparency | Every glass surface becomes solid (white or near-black), and the backdrop becomes a flat colour. |
| Reduce Motion | Sheets fade in instead of sliding up, and buttons no longer shrink slightly when pressed. |

Dark mode follows the phone's appearance setting, as before.

## Small touches

- The tab bar floats over the screen. Screens leave room for it at the bottom of their scrolling content
  (`useBottomSpace` in `kit.tsx`), so the last row is never hidden behind it.
- The selected segment of a picker and filled buttons have a soft shadow, so they read as raised.
- Changing a segmented picker or a category chip gives the light tick iOS uses for pickers (expo-haptics).

## Not checked yet

The look has been built and type-checked, the web build bundles, and the contrast tests pass, but it has not
been seen on a real iPhone. Blur strength and glow placement are the first things to tune once it has.
