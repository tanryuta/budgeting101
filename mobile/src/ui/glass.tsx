/**
 * The glass look: a soft coloured backdrop behind every screen, and frosted surfaces on top of it.
 *
 * Two accessibility settings change it:
 * - Reduce Transparency: every surface becomes solid and the backdrop becomes a flat colour.
 * - Reduce Motion: sheets fade in instead of sliding up.
 *
 * Real blur (expo-blur) is used only where content moves underneath a surface: the tab bar. Cards sit
 * inside the scrolling content, so all that is ever behind them is the backdrop, which is already a
 * smooth gradient. Blurring it would look the same and cost one native blur view per card, so cards
 * use the tint alone.
 */
import { BlurView } from 'expo-blur';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from './theme';

type Settings = { solid: boolean; still: boolean };
const SettingsContext = createContext<Settings>({ solid: false, still: false });

/** Follows one of the system's accessibility switches, and keeps following it while the app is open. */
function useSystemSetting(
  read: (() => Promise<boolean>) | undefined,
  event: 'reduceTransparencyChanged' | 'reduceMotionChanged',
) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    // Some platforms (Android for transparency, older web builds) do not have the setting at all.
    read?.call(AccessibilityInfo).then((v) => live && setOn(v), () => {});
    const sub = AccessibilityInfo.addEventListener?.(event, (v: boolean) => setOn(v));
    return () => {
      live = false;
      sub?.remove();
    };
  }, [read, event]);
  return on;
}

/** Reads the two settings once for the whole app, so each card does not add its own listener. */
export function LookProvider({ children }: { children: ReactNode }) {
  const solid = useSystemSetting(AccessibilityInfo.isReduceTransparencyEnabled, 'reduceTransparencyChanged');
  const still = useSystemSetting(AccessibilityInfo.isReduceMotionEnabled, 'reduceMotionChanged');
  return <SettingsContext.Provider value={{ solid, still }}>{children}</SettingsContext.Provider>;
}

/** The colours, plus whether surfaces should be solid and motion kept to a minimum. */
export function useLook() {
  return { c: useTheme(), ...useContext(SettingsContext) };
}

/** Fills its parent with the backdrop. Put it first, so everything else draws over it. */
export function Backdrop() {
  const { c, solid } = useLook();
  if (solid) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />;
  const { base, glows } = c.backdrop;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: base }]}>
      {/* A 100 x 100 box stretched to the screen, so each glow is an oval sized to the screen's shape. */}
      <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          {glows.map((g, i) => (
            <RadialGradient key={i} id={`glow${i}`} cx={g.x * 100} cy={g.y * 100} r={g.r * 100} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={g.color} stopOpacity={g.alpha} />
              <Stop offset="1" stopColor={g.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {glows.map((_, i) => (
          <Rect key={i} x={0} y={0} width={100} height={100} fill={`url(#glow${i})`} />
        ))}
      </Svg>
    </View>
  );
}

type Kind = 'card' | 'bar' | 'control';

/**
 * A frosted surface. `kind` picks the tint: cards and sheets, the tab bar, or a control such as a
 * text box. `blur` adds a real blur, for surfaces that content scrolls under.
 */
export function Glass({
  kind = 'card',
  blur = false,
  style,
  children,
}: {
  kind?: Kind;
  blur?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}) {
  const { c, solid } = useLook();
  if (solid) {
    const fill = kind === 'control' ? c.fill : c.card;
    return <View style={[{ backgroundColor: fill, overflow: 'hidden' }, style]}>{children}</View>;
  }
  // Android's blur is still experimental in expo-blur, so it gets the tint alone. The tint is opaque
  // enough on its own for text to pass contrast checks.
  const canBlur = blur && Platform.OS !== 'android';
  return (
    <View style={[{ overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: c.glass.edge }, style]}>
      {canBlur && <BlurView intensity={c.glass.blur} tint={c.glass.tint} style={StyleSheet.absoluteFill} />}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: c.glass[kind] }]} />
      {/* The bright top edge that makes glass look lit from above. */}
      <View pointerEvents="none" style={[styles.highlight, { backgroundColor: c.glass.highlight }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  highlight: { position: 'absolute', top: 0, left: 12, right: 12, height: StyleSheet.hairlineWidth },
});
