import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { forget, outbox, request } from '../data/api';
import { clearCache } from '../data/storage';
import { useSettings } from '../data/useSettings';
import { share } from '../ui/share';
import { money, monthName } from '../logic/format';
import { confirm } from '../ui/confirm';
import { Button, Card, CategoryIcon, Chips, Field, Message, Row, Screen, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';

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
  const [managing, setManaging] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  // The category opened in the Categories sheet, and the name typed for it.
  const [picked, setPicked] = useState<{ name: string; draft: string }>();
  const { categories, reload } = useSettings();
  const c = useTheme();
  const [passwords, setPasswords] = useState<{ current: string; next: string }>();
  // The password typed to confirm deleting the account, while that sheet is open.
  const [deleting, setDeleting] = useState<string>();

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
      const out = await request<{ added: number; latestMonth?: string; matched: number; unmatched: number }>('POST', '/v1/import', { csv, categories: changes });
      setPreview(undefined);
      setMessage([
        out.added ? `Added ${out.added} transactions, up to ${monthName(out.latestMonth!)}.` : 'Everything in that file was already imported.',
        out.matched ? `${out.matched} card payment(s) matched to your card statement and not counted twice.` : '',
        out.unmatched ? `${out.unmatched} card payment(s) have no matching card statement, so they still count as spending. Import that statement to fix this.` : '',
      ].filter(Boolean).join(' '));
    });

  const addCategory = () =>
    attempt(async () => {
      if (!newCategory.trim()) return;
      await request('POST', '/v1/categories', { name: newCategory.trim() });
      setNewCategory('');
      await reload();
    });
  const renameCategory = () =>
    attempt(async () => {
      if (!picked || !picked.draft.trim() || picked.draft.trim() === picked.name) return setPicked(undefined);
      // Queued edits still name the old category, so they go first. If any can't be sent, the rename waits too.
      if (await outbox.flush()) throw new Error('Some changes have not been sent yet. Try again when you are online.');
      await request('PATCH', `/v1/categories/${encodeURIComponent(picked.name)}`, { name: picked.draft.trim() });
      setPicked(undefined);
      await clearCache(); // saved screens still show the old name
      await reload();
    });
  const removeCategory = (name: string) =>
    confirm(`Remove ${name}?`, 'Its transactions move to Other and its budget is deleted.', 'Remove', () =>
      attempt(async () => {
        await request('DELETE', `/v1/categories/${encodeURIComponent(name)}`);
        setPicked(undefined);
        await reload();
      }));

  const backUp = () =>
    attempt(async () => {
      const data = await request<object>('GET', '/v1/backup', undefined, 60_000);
      await share('budgeting101-backup.json', JSON.stringify(data), 'application/json');
    });
  const exportSql = () =>
    attempt(async () => share('budgeting101_sql.csv', await request<string>('GET', '/v1/export.csv', undefined, 60_000), 'text/csv'));
  const restore = () =>
    attempt(async () => {
      setMessage('');
      const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain'] });
      if (res.canceled) return;
      const asset = res.assets[0];
      const text = Platform.OS === 'web' ? await asset.file!.text() : await new File(asset.uri).text();
      let data: { transactions?: unknown[] };
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('That is not a backup file');
      }
      confirm('Replace everything?', `The backup holds ${data.transactions?.length ?? 0} transactions. Everything in your account now is replaced.`, 'Restore', () =>
        attempt(async () => {
          await request('POST', '/v1/restore', data, 60_000);
          await clearCache();
          await reload();
          setMessage('Backup restored.');
        }));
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

  const changePassword = () =>
    attempt(async () => {
      await request('PUT', '/v1/me/password', passwords);
      setPasswords(undefined);
      setMessage('Password changed. Other devices have been signed out.');
    });
  const signOutOthers = () =>
    confirm('Sign out other devices?', 'Any other phone or browser signed in to this account will need to sign in again.', 'Sign Out', () =>
      attempt(async () => {
        const { signedOut } = await request<{ signedOut: number }>('POST', '/v1/auth/logout-others');
        setMessage(signedOut ? `Signed out of ${signedOut} other device(s).` : 'No other devices were signed in.');
      }));

  const remove = () =>
    confirm('Delete account?', 'This permanently deletes your transactions and budgets from the server.', 'Delete', () =>
      attempt(async () => {
        await request('DELETE', '/v1/me', { password: deleting });
        await clearCache();
        await forget();
      }));

  return (
    <Screen title="Settings">
      <Card title="Bank statement" note="You can review the categories before anything is saved.">
        <Row first title="Import CSV…" onPress={pick} value={busy && !preview ? 'Reading…' : undefined} />
      </Card>
      <Card title="Categories">
        <Row first title="Edit Categories" value={String(categories.length)} onPress={() => { setError(''); setManaging(true); }} />
      </Card>
      <Card title="Your data" note="The SQL export uses the columns the budgeting101-sql project loads.">
        <Row first title="Back Up…" onPress={backUp} />
        <Row title="Restore from Backup…" onPress={restore} />
        <Row title="Export for SQL…" onPress={exportSql} />
      </Card>
      <Message text={message} />
      <Message text={preview || managing || passwords || deleting !== undefined ? undefined : error} tone="red" />
      <Card title="Account">
        <Row first title="Signed in as" detail={email} />
        <Row title="Change Password…" onPress={() => { setError(''); setPasswords({ current: '', next: '' }); }} />
        <Row title="Sign Out Other Devices" onPress={signOutOthers} />
        <Row title="Sign Out" onPress={signOut} />
      </Card>
      <Card>
        <Row first title="Delete Account…" color={c.red} onPress={() => { setError(''); setDeleting(''); }} />
      </Card>
      {deleting !== undefined && (
        <Sheet title="Delete Account" onClose={() => setDeleting(undefined)}>
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            <Field label="Password" value={deleting} onChangeText={setDeleting} secureTextEntry autoComplete="current-password"
              textContentType="password" autoFocus onSubmitEditing={remove} />
            <Button title="Delete Account" kind="destructive" onPress={remove} busy={busy} />
            <Message text={error || 'Your password is needed, so nobody else can delete your data from an unlocked phone.'} tone={error ? 'red' : 'sub'} />
          </View>
        </Sheet>
      )}
      {passwords && (
        <Sheet title="Change Password" onClose={() => setPasswords(undefined)}>
          <View style={{ paddingHorizontal: 16, gap: 12 }}>
            <Field label="Current password" value={passwords.current} onChangeText={(current) => setPasswords({ ...passwords, current })}
              secureTextEntry autoComplete="current-password" textContentType="password" autoFocus />
            <Field label="New password (10 or more characters)" value={passwords.next} onChangeText={(next) => setPasswords({ ...passwords, next })}
              secureTextEntry autoComplete="new-password" textContentType="newPassword" onSubmitEditing={changePassword} />
            <Button title="Change Password" onPress={changePassword} busy={busy} />
            <Message text={error} tone="red" />
          </View>
        </Sheet>
      )}
      {managing && (
        <Sheet title="Categories" onClose={() => { setManaging(false); setPicked(undefined); }}>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <Field label="New category, e.g. Pets" value={newCategory} onChangeText={setNewCategory} maxLength={24} onSubmitEditing={addCategory} />
            <Button title="Add Category" onPress={addCategory} busy={busy} />
            <Message text={error} tone="red" />
          </View>
          <Card note="Tap a category to rename or remove it. Renaming moves its transactions and budget with it. Other always stays.">
            {categories.map((name, i) => (
              <Row key={name} first={i === 0} icon={<CategoryIcon name={name} />} title={name}
                onPress={name === 'Other' ? undefined : () => { setError(''); setPicked(picked?.name === name ? undefined : { name, draft: name }); }}>
                {picked?.name === name && (
                  <View style={{ gap: 8, paddingTop: 10 }}>
                    <Field label={`New name for ${name}`} value={picked.draft} onChangeText={(draft) => setPicked({ name, draft })}
                      maxLength={24} autoFocus onSubmitEditing={renameCategory} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}><Button title="Rename" onPress={renameCategory} busy={busy} /></View>
                      <View style={{ flex: 1 }}><Button title="Remove" kind="destructive" onPress={() => removeCategory(name)} /></View>
                    </View>
                  </View>
                )}
              </Row>
            ))}
          </Card>
        </Sheet>
      )}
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
                      <Chips options={categories} value={category} onChange={(v) => { setChanges({ ...changes, [m.merchant]: v }); setOpen(undefined); }} />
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
