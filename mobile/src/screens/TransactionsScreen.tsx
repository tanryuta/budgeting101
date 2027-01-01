import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { cachedGet } from '../data/api';
import { useSettings } from '../data/useSettings';
import { dayName, money } from '../logic/format';
import { useLook } from '../ui/glass';
import { CategoryIcon, Chips, Field, IconButton, Message, Row, Screen, useBottomSpace } from '../ui/kit';
import TransactionSheet, { type Tx } from './TransactionSheet';

type Page = { items: Tx[]; next: string | null };
const ALL = 'All';

export default function TransactionsScreen() {
  const { c, solid } = useLook();
  const bottom = useBottomSpace();
  // Rows are drawn one by one, so the list's glass is a tint on each row rather than one panel.
  const rowFill = solid ? c.card : c.glass.card;
  const { categories } = useSettings();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState(ALL);
  const [items, setItems] = useState<Tx[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<{ busy?: boolean; error?: string; offline?: boolean }>({ busy: true });
  const [editing, setEditing] = useState<Tx | 'new'>();
  // Numbers each fresh load, so pages from an older filter are thrown away.
  const run = useRef(0);
  const loadingMore = useRef(false);

  // Search waits for a pause in typing, and needs 3 characters so the index can be used.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim().length >= 3 ? search.trim() : ''), 300);
    return () => clearTimeout(t);
  }, [search]);

  const path = useCallback(
    (cursor?: string) => {
      const p = new URLSearchParams({ limit: '30' });
      if (q) p.set('q', q);
      if (category !== ALL) p.set('category', category);
      if (cursor) p.set('cursor', cursor);
      return `/v1/transactions?${p.toString()}`;
    },
    [q, category],
  );

  const reload = useCallback(async () => {
    const mine = ++run.current;
    loadingMore.current = false;
    try {
      const out = await cachedGet<Page>(path());
      if (mine !== run.current) return;
      setItems(out.data.items);
      setNext(out.data.next);
      setState({ offline: out.offline });
    } catch (e) {
      if (mine !== run.current) return;
      setItems([]);
      setNext(null);
      setState({ error: (e as Error).message });
    }
  }, [path]);
  useFocusEffect(useCallback(() => void reload(), [reload]));

  async function more() {
    if (!next || loadingMore.current) return;
    loadingMore.current = true;
    const mine = run.current;
    try {
      const out = await cachedGet<Page>(path(next));
      if (mine !== run.current) return;
      setItems((old) => [...old, ...out.data.items]);
      setNext(out.data.next);
    } catch (e) {
      if (mine === run.current) setState({ error: (e as Error).message });
    } finally {
      if (mine === run.current) loadingMore.current = false;
    }
  }

  return (
    <Screen title="Transactions" scroll={false} action={<IconButton icon="add-circle" label="Add transaction" onPress={() => setEditing('new')} />}>
      <View style={{ paddingHorizontal: 16, paddingVertical: 8, gap: 10 }}>
        <Field label="Search" value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" />
        <Chips options={[ALL, ...categories, 'Income']} value={category} onChange={setCategory} />
      </View>
      <Message text={state.error} tone="red" />
      <Message text={state.offline ? 'Offline: showing what was last loaded' : undefined} tone="orange" />
      <FlatList
        data={items}
        keyExtractor={(t) => t.id}
        onEndReached={more}
        onEndReachedThreshold={0.5}
        keyboardDismissMode="on-drag"
        refreshing={false}
        onRefresh={reload}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottom }}
        ListEmptyComponent={state.busy ? <ActivityIndicator /> : <Message text="No transactions to show" />}
        ListFooterComponent={next ? <ActivityIndicator style={{ padding: 12 }} /> : undefined}
        renderItem={({ item, index }) => (
          <View style={{ backgroundColor: rowFill, overflow: 'hidden', borderTopLeftRadius: index ? 0 : 20, borderTopRightRadius: index ? 0 : 20,
            borderBottomLeftRadius: index === items.length - 1 ? 20 : 0, borderBottomRightRadius: index === items.length - 1 ? 20 : 0 }}>
            <Row first={index === 0} icon={<CategoryIcon name={item.category} />} title={item.description} detail={`${dayName(item.date)} · ${item.transfer ? 'Transfer, not counted' : item.category}`}
              value={(item.kind === 'income' ? '+' : '') + money(item.cents)} onPress={() => setEditing(item)} />
          </View>
        )}
      />
      {editing && (
        <TransactionSheet tx={editing === 'new' ? undefined : editing} onClose={(changed) => { setEditing(undefined); if (changed) reload(); }} />
      )}
    </Screen>
  );
}
