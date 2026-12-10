import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { api, ApiError, API_URL } from '../api';
import Logo from '../Logo';
import { useTheme } from '../theme';
import { Button, ErrorNote, Field, IconButton, T } from '../ui';

/** Password, then the 6-digit code from the authenticator app (two-step login is mandatory on ShyftPay). */
export default function Login({ onDone }: { onDone: () => void }) {
  const { t, toggle } = useTheme();
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(null); try { await fn(); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Something went wrong'); } finally { setBusy(false); } };
  const submitPassword = () => run(async () => { await api.login(email.trim(), password); setPassword(''); setStep('code'); });
  const submitCode = () => run(async () => { await api.verify(code.trim()); onDone(); });
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 40, gap: 22, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Logo width={150} ink={t.logo} /><IconButton name={t.dark ? 'sun' : 'moon'} label="Switch theme" onPress={toggle} /></View>
        {step === 'password' ? (<>
          <View style={{ gap: 6 }}><T size={28} w="b" style={{ letterSpacing: -0.8 }}>Welcome back</T><T c={t.mu} size={14.5}>Your payments, settlements and disputes in your pocket.</T></View>
          <ErrorNote msg={err} />
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" placeholder="you@company.dz" textContentType="username" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" placeholder="••••••••" onSubmitEditing={submitPassword} />
          <Button label="Log in" onPress={submitPassword} loading={busy} disabled={!email || !password} />
        </>) : (<>
          <View style={{ gap: 6 }}><T size={28} w="b" style={{ letterSpacing: -0.8 }}>Two-step login</T><T c={t.mu} size={14.5}>Enter the 6-digit code from your authenticator app, or one of your recovery codes.</T></View>
          <ErrorNote msg={err} />
          <Field label="Code" value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={12} placeholder="123 456" onSubmitEditing={submitCode} style={{ fontSize: 22, letterSpacing: 6, textAlign: 'center' }} />
          <Button label="Verify" icon="check" onPress={submitCode} loading={busy} disabled={code.trim().length < 6} />
          <Button label="Use another account" kind="ghost" onPress={() => { setStep('password'); setCode(''); setErr(null); }} small />
        </>)}
        <View style={{ flex: 1 }} />
        <View style={{ gap: 6, alignItems: 'center' }}>
          <T size={12.5} c={t.mu} style={{ textAlign: 'center' }}>New merchant? Open an account and turn on two-step login on the web dashboard first.</T>
          <T size={11} c={t.mu} mono>{API_URL.replace(/^https?:\/\//, '')} · sandbox</T>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>);
}
