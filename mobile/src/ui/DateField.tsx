import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, View, useColorScheme } from 'react-native';
import { dayDate, isoDay, longDay } from '../logic/format';
import type { DateFieldProps } from './DateField.types';
import { Button, Row } from './kit';
import { useTheme } from './theme';

/** A row that opens the system calendar: inline on iPhone, a dialog on Android. */
export default function DateField({ label, value, onChange, min, first }: DateFieldProps) {
  const c = useTheme();
  const dark = useColorScheme() === 'dark';
  const [open, setOpen] = useState(false);
  const start = value || (min && min > isoDay(new Date()) ? min : isoDay(new Date()));

  function toggle() {
    // The day the iPhone calendar highlights is chosen straight away; tapping it again would do nothing.
    if (!open && !value && Platform.OS === 'ios') onChange(start);
    setOpen(!open);
  }

  return (
    <View>
      <Row first={first} title={label} value={value ? longDay(value) : 'Choose'} onPress={toggle} />
      {open && (
        <View style={{ paddingHorizontal: 8 }}>
          <DateTimePicker
            mode="date"
            display={Platform.OS === 'ios' ? 'inline' : 'default'}
            value={dayDate(start)}
            minimumDate={min ? dayDate(min) : undefined}
            accentColor={c.blue}
            themeVariant={dark ? 'dark' : 'light'}
            onValueChange={(_event, date) => {
              if (Platform.OS !== 'ios') setOpen(false);
              onChange(isoDay(date));
            }}
            onDismiss={() => setOpen(false)}
          />
          {Platform.OS === 'ios' && value !== '' && (
            <Button title="Clear date" kind="plain" onPress={() => { onChange(''); setOpen(false); }} />
          )}
        </View>
      )}
    </View>
  );
}
