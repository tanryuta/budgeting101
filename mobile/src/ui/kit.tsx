import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { useContext, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView,
  StyleSheet, Text, TextInput, View, type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Backdrop, Glass, useLook } from './glass';
import { categoryLook, useTheme } from './theme';

/**
 * Room to leave at the bottom of scrolling content. The tab bar floats over the screen so content can
 * be seen through it, which means the last row would otherwise end up hidden behind it.
 */
export function useBottomSpace(extra = 24) {
  return (useContext(BottomTabBarHeightContext) ?? 0) + extra;
}

export function Screen(props: {
  title: string; action?: ReactNode; above?: ReactNode; children: ReactNode; onRefresh?: () => void; scroll?: boolean;
}) {
  const c = useTheme();
  const bottom = useBottomSpace(32);
  const header = (
    <>
      {props.above}
      <View style={s.header}>
        <Text style={[s.title, { color: c.text }]} accessibilityRole="header">{props.title}</Text>
        {props.action}
      </View>
    </>
  );
  return (
    // The backdrop is drawn once behind the navigator (see App.tsx), so the screen itself is see-through.
    <SafeAreaView edges={['top']} style={{ flex: 1 }}>
      {props.scroll === false ? (
        <>{header}{props.children}</>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: bottom }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={props.onRefresh && <RefreshControl refreshing={false} onRefresh={props.onRefresh} />}
        >
          {header}
          {props.children}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

/** An inset grouped list section, as in iOS Settings, on a frosted glass panel. */
export function Card({ title, note, children, padded }: { title?: string; note?: string; children: ReactNode; padded?: boolean }) {
  const c = useTheme();
  return (
    <View style={{ marginHorizontal: 16, marginTop: 20 }}>
      {title && <Text style={[s.caption, { color: c.sub }]}>{title.toUpperCase()}</Text>}
      <Glass style={[s.card, padded && { padding: 16 }]}>{children}</Glass>
      {note && <Text style={[s.note, { color: c.sub }]}>{note}</Text>}
    </View>
  );
}

export function CategoryIcon({ name }: { name: string }) {
  const look = categoryLook[name] ?? { icon: 'pricetag', color: '#30B0C7' }; // a category you added
  return (
    <View style={[s.icon, { backgroundColor: look.color }]}>
      <Ionicons name={look.icon as keyof typeof Ionicons.glyphMap} size={17} color="#fff" />
    </View>
  );
}

export function Row(props: {
  icon?: ReactNode; title: string; detail?: string; value?: ReactNode; onPress?: () => void;
  first?: boolean; color?: string; children?: ReactNode;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      disabled={!props.onPress}
      accessibilityRole={props.onPress ? 'button' : undefined}
      style={({ pressed }) => [pressed && { backgroundColor: c.fill }]}
    >
      <View style={s.row}>
        {props.icon}
        <View style={[s.rowBody, !props.first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
          <View style={s.rowTop}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[s.body, { color: props.color ?? c.text }]}>{props.title}</Text>
              {props.detail && <Text style={[s.small, { color: c.sub }]}>{props.detail}</Text>}
            </View>
            {typeof props.value === 'string' ? <Text style={[s.body, { color: c.sub }]}>{props.value}</Text> : props.value}
          </View>
          {props.children}
        </View>
      </View>
    </Pressable>
  );
}

/** The light tick iOS gives when a picker changes. Phones without it (and the web build) skip it. */
const tick = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

export function Segmented<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  const c = useTheme();
  return (
    <Glass kind="control" style={s.segment}>
      {options.map((o) => (
        <Pressable key={o.id} onPress={() => { if (o.id !== value) tick(); onChange(o.id); }} accessibilityRole="button" accessibilityState={{ selected: o.id === value }}
          style={[s.segmentItem, o.id === value && [s.lifted, { backgroundColor: c.segment }]]}>
          <Text style={[s.small, { color: c.text, fontWeight: o.id === value ? '600' : '400' }]}>{o.label}</Text>
        </Pressable>
      ))}
    </Glass>
  );
}

export function Chips({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  const c = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }} style={{ flexGrow: 0 }}>
      {options.map((o) => (
        <Pressable key={o} onPress={() => { if (o !== value) tick(); onChange(o); }} accessibilityRole="button" accessibilityState={{ selected: o === value }}>
          {o === value ? (
            <View style={[s.chip, { backgroundColor: c.accent }]}>
              <Text style={[s.small, { color: '#fff', fontWeight: '600' }]}>{o}</Text>
            </View>
          ) : (
            <Glass kind="control" style={s.chip}>
              <Text style={[s.small, { color: c.text }]}>{o}</Text>
            </Glass>
          )}
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Colours for a text box, so screens with their own inputs match `Field`. */
export function useFieldLook() {
  const { c, solid } = useLook();
  return solid
    ? { color: c.text, backgroundColor: c.fill }
    : { color: c.text, backgroundColor: c.glass.control, borderWidth: StyleSheet.hairlineWidth, borderColor: c.glass.edge };
}

export function Field(props: TextInputProps & { label: string }) {
  const c = useTheme();
  const look = useFieldLook();
  return (
    <TextInput
      placeholder={props.label}
      placeholderTextColor={c.sub}
      accessibilityLabel={props.label}
      {...props}
      style={[s.field, look, props.style]}
    />
  );
}

export function Button({ title, onPress, kind = 'filled', busy }: { title: string; onPress: () => void; kind?: 'filled' | 'plain' | 'destructive'; busy?: boolean }) {
  const { c, still } = useLook();
  const filled = kind === 'filled';
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityState={{ busy }}
      style={({ pressed }) => [
        s.button,
        filled && [s.lifted, { backgroundColor: c.accent }],
        (pressed || busy) && { opacity: 0.7 },
        pressed && !still && { transform: [{ scale: 0.98 }] },
      ]}>
      {busy ? <ActivityIndicator color={filled ? '#fff' : c.blue} /> : (
        <Text style={[s.body, { fontWeight: '600', color: filled ? '#fff' : kind === 'destructive' ? c.red : c.blue }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={28} color={c.blue} />
    </Pressable>
  );
}

/** A card that slides up, like an iOS page sheet. With Reduce Motion on, it fades in instead. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { c, still } = useLook();
  return (
    <Modal visible animationType={still ? 'fade' : 'slide'} presentationStyle="pageSheet" onRequestClose={onClose}>
      {/* A modal is a separate window, so it needs its own backdrop. */}
      <Backdrop />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={s.sheetBar}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" style={{ width: 70 }}>
            <Text style={[s.body, { color: c.blue }]}>Cancel</Text>
          </Pressable>
          <Text style={[s.body, { color: c.text, fontWeight: '600', flex: 1, textAlign: 'center' }]}>{title}</Text>
          <View style={{ width: 70 }} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>{children}</ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Message({ text, tone = 'sub' }: { text?: string; tone?: 'sub' | 'red' | 'orange' }) {
  const c = useTheme();
  if (!text) return null;
  // On a small glass pill, so coloured text never sits straight on the backdrop's glows.
  return (
    <Glass style={s.message}>
      <Text accessibilityLiveRegion="polite" style={[s.small, { color: c[tone], textAlign: 'center' }]}>{text}</Text>
    </Glass>
  );
}

export const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  title: { fontSize: 34, fontWeight: '700', letterSpacing: 0.4 },
  caption: { fontSize: 13, marginLeft: 16, marginBottom: 6 },
  note: { fontSize: 13, marginHorizontal: 16, marginTop: 6, lineHeight: 18 },
  card: { borderRadius: 20 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 16, gap: 12 },
  rowBody: { flex: 1, paddingVertical: 11, paddingRight: 16, minHeight: 44, justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  icon: { width: 30, height: 30, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  body: { fontSize: 17 },
  small: { fontSize: 13 },
  segment: { flexDirection: 'row', borderRadius: 12, padding: 3 },
  segmentItem: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 32, borderRadius: 9 },
  chip: { paddingHorizontal: 14, minHeight: 34, justifyContent: 'center', borderRadius: 17 },
  field: { fontSize: 17, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 44 },
  button: { borderRadius: 14, minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  // A soft shadow under raised controls (the selected segment, filled buttons).
  lifted: { shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  message: { alignSelf: 'center', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, marginHorizontal: 16, marginTop: 12 },
  sheetBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16 },
});
