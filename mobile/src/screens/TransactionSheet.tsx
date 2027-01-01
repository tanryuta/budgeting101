import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Switch, Text, View } from 'react-native';
import { outbox } from '../data/api';
import { suggest, useSettings } from '../data/useSettings';
import { addDays, dayName, isoDay, toCents } from '../logic/format';
import { confirm } from '../ui/confirm';
import { Button, Chips, Field, IconButton, Message, Segmented, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';

export type Tx = { id: string; date: string; kind: 'income' | 'expense'; cents: number; description: string; category: string; transfer?: boolean };

export default function TransactionSheet({ tx, onClose }: { tx?: Tx; onClose: (changed: boolean) => void }) {
  const c = useTheme();
  const [kind, setKind] = useState(tx?.kind ?? 'expense');
  const [amount, setAmount] = useState(tx ? String(tx.cents / 100) : '');
  const [description, setDescription] = useState(tx?.description ?? '');
  const [picked, setPicked] = useState(tx?.category);
  const [date, setDate] = useState(tx?.date ?? isoDay(new Date()));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [transfer, setTransfer] = useState(tx?.transfer ?? false);
  const { categories, aliases } = useSettings();
  // Until the user picks one, the category follows the description, using the web app's rules.
  const category = kind === 'income' ? 'Income' : picked && picked !== 'Income' ? picked : suggest(description, categories, aliases);

  async function save() {
    const cents = toCents(amount);
    if (!cents) return setError('Enter an amount such as 12.50');
    if (!description.trim()) return setError('Add a short description');
    setBusy(true);
    const id = tx?.id ?? Crypto.randomUUID();
    await outbox.add({ method: 'PUT', path: `/v1/transactions/${id}`, body: { date, kind, cents, description: description.trim(), category, transfer: kind === 'expense' && transfer } });
    await outbox.flush();
    if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onClose(true);
  }
  const remove = () =>
    confirm('Delete transaction?', tx!.description, 'Delete', async () => {
      await outbox.add({ method: 'DELETE', path: `/v1/transactions/${tx!.id}` });
      await outbox.flush();
      onClose(true);
    });

  return (
    <Sheet title={tx ? 'Edit Transaction' : 'New Transaction'} onClose={() => onClose(false)}>
      <View style={{ paddingHorizontal: 16, gap: 14 }}>
        <Segmented value={kind} onChange={setKind} options={[{ id: 'expense', label: 'Expense' }, { id: 'income', label: 'Income' }]} />
        <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" style={{ fontSize: 34, textAlign: 'center' }} autoFocus={!tx} />
        <Field label="Description" value={description} onChangeText={setDescription} maxLength={200} />
        {kind === 'expense' && <Chips options={[category, ...categories.filter((x) => x !== category)]} value={category} onChange={setPicked} />}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <IconButton icon="chevron-back" label="Previous day" onPress={() => setDate(addDays(date, -1))} />
          <Text style={{ color: c.text, fontSize: 17 }}>{dayName(date)}</Text>
          <IconButton icon="chevron-forward" label="Next day" onPress={() => setDate(addDays(date, 1))} />
        </View>
        {kind === 'expense' && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 17 }}>Card payment or transfer</Text>
              <Text style={{ color: c.sub, fontSize: 13 }}>Listed, but not counted as spending</Text>
            </View>
            <Switch value={transfer} onValueChange={setTransfer} accessibilityLabel="Card payment or transfer" />
          </View>
        )}
        <Button title="Save" onPress={save} busy={busy} />
        {tx && <Button title="Delete Transaction" kind="destructive" onPress={remove} />}
        <Message text={error} tone="red" />
      </View>
    </Sheet>
  );
}
