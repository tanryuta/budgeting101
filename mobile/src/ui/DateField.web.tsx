// The native calendar does not exist in a browser, so the development build uses the browser's own.
// Not built on Row: Row is a button, and a button disables the input inside it.
import { createElement } from 'react';
import { Text, View } from 'react-native';
import type { DateFieldProps } from './DateField.types';
import { useTheme } from './theme';

export default function DateField({ label, value, onChange, min, first }: DateFieldProps) {
  const c = useTheme();
  const input = createElement('input', {
    type: 'date',
    value,
    min,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    style: { font: '17px system-ui, sans-serif', color: c.text, background: c.fill, border: 0, borderRadius: 8, padding: '4px 8px' },
  });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginLeft: 16, paddingRight: 16,
      minHeight: 44, borderTopWidth: first ? 0 : 0.5, borderTopColor: c.line }}>
      <Text style={{ color: c.text, fontSize: 17 }}>{label}</Text>
      {input}
    </View>
  );
}
