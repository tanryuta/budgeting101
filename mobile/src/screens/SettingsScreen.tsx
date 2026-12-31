import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { forget, outbox, request } from '../data/api';
import { clearCache } from '../data/storage';
import { CATS } from '../logic/categories';
import { money, monthName } from '../logic/format';
import { confirm } from '../ui/confirm';
import { Button, Card, CategoryIcon, Chips, Message, Row, Screen, Sheet } from '../ui/kit';

type Merchant = { merchant: string; category: string; kind: string; count: number; cents: number };
type Preview = { found: number; skipped: number; duplicates: number; transfers: number; merchants: Merchant[] };

export default function SettingsScreen({ email }: { email: string }) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [changes, setChanges] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function attempt(job: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  const pick = () =>
    attempt(async () => {
      setMessage('');
      const res = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', 'text/tab-separated-values', 'text/plain'] });
      if (res.canceled) return;
      const asset = res.assets[0];
      if ((asset.size ?? 0) > 1_500_000) throw new Error('That file is over 1.5 MB. Export a shorter date range.');
      const text = Platform.OS === 'web' ? await asset.file!.text() : await new File(asset.uri).text();
      setPreview(await request<Preview>('POST', '/v1/import', { csv: text, preview: true }));
      setCsv(text);
      setChanges({});
    });

  const save = () =>
    attempt(async () => {
      const out = await request<{ added: number; latestMonth: string }>('POST', '/v1/import', { csv, categories: changes });
      setPreview(undefined);
      setMessage(out.added ? `Added ${out.added} transactions, up to ${monthName(out.latestMonth)}.` : 'Everything in that file was already imported.');
    });

  const signOut = async () => {
    const waiting = await outbox.flush();
    const leave = async () => {
      await request('POST', '/v1/auth/logout').catch(() => {});
      await clearCache();
      await forget();
    };
    if (waiting) confirm('Unsent changes', `${waiting} change(s) will be sent the next time you sign in on this phone.`, 'Sign Out', leave);
    else leave();
  };

  const remove = () =>
    confirm('Delete account?', 'This permanently deletes your transactions and budgets from the server.', 'Delete', () =>
      attempt(async () => {
        await request('DELETE', '/v1/me');
        await clearCache();
        await forget();
      }));

  return (
    <Screen title="Settings">
      <Card title="Bank statement" note="You can review the categories before anything is saved.">
        <Row first title="Import CSV…" onPress={pick} value={busy && !preview ? 'Reading…' : undefined} />
      </Card>
      <Message text={message} />
      <Message text={preview ? undefined : error} tone="red" />
      <Card title="Account">
        <Row first title="Signed in as" detail={email} />
        <Row title="Sign Out" onPress={signOut} />
      </Card>
      <Card>
        <Row first title="Delete Account" color="#D70015" onPress={remove} />
      </Card>
      {preview && (
        <Sheet title="Review Import" onClose={() => setPreview(undefined)}>
          <Message text={`${preview.found} transactions · ${preview.duplicates} duplicates, ${preview.transfers} card payments and ${preview.skipped} other rows left out`} />
          <Card title="Tap a merchant to change its category">
            {preview.merchants.map((m, i) => {
              const category = changes[m.merchant] ?? m.category;
              return (
                <Row key={m.merchant} first={i === 0} icon={<CategoryIcon name={category} />} title={m.merchant} detail={`${category} · ${m.count}×`}
                  value={money(m.cents)} onPress={m.kind === 'expense' ? () => setOpen(open === m.merchant ? undefined : m.merchant) : undefined}>
                  {open === m.merchant && (
                    <View style={{ paddingTop: 8 }}>
                      <Chips options={CATS} value={category} onChange={(v) => { setChanges({ ...changes, [m.merchant]: v }); setOpen(undefined); }} />
                    </View>
                  )}
                </Row>
              );
            })}
          </Card>
          <View style={{ padding: 16 }}>
            <Button title={`Import ${preview.found} Transactions`} onPress={save} busy={busy} />
            <Message text={error} tone="red" />
          </View>
        </Sheet>
      )}
    </Screen>
  );
}
