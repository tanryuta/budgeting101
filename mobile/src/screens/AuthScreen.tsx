import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { signIn } from '../data/api';
import { Glass } from '../ui/glass';
import { Button, Field, Message, Segmented } from '../ui/kit';
import { useTheme } from '../ui/theme';

export default function AuthScreen({ onDone }: { onDone: (email: string) => void }) {
  const c = useTheme();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError('');
    try {
      onDone(await signIn(mode, email, password));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'center' }}>
      <View style={{ padding: 16 }}>
        <Glass style={{ padding: 20, gap: 12, borderRadius: 28, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
          <Text style={{ fontSize: 34, fontWeight: '700', color: c.text, textAlign: 'center', marginBottom: 12 }}>Budgeting 101</Text>
          <Segmented value={mode} onChange={setMode} options={[{ id: 'login', label: 'Sign In' }, { id: 'register', label: 'Create Account' }]} />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
          <Field label={mode === 'register' ? 'Password (10 or more characters)' : 'Password'} value={password} onChangeText={setPassword}
            secureTextEntry autoComplete={mode === 'register' ? 'new-password' : 'current-password'} onSubmitEditing={submit} />
          <Button title={mode === 'login' ? 'Sign In' : 'Create Account'} onPress={submit} busy={busy} />
          <Message text={error} tone="red" />
        </Glass>
      </View>
    </KeyboardAvoidingView>
  );
}
