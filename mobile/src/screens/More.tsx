import { Linking, ScrollView, View } from 'react-native';
import { API_URL, type Me } from '../api';
import { useTheme } from '../theme';
import Logo from '../Logo';
import { Button, Card, Row, T } from '../ui';

export default function More({ me, signOut }: { me: Me | null; signOut: () => void }) {
  const { t, toggle } = useTheme();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}>
      <T size={24} w="b" style={{ letterSpacing: -0.6 }}>Account</T>
      <Card ticks style={{ gap: 0 }}>
        <Row k="Name" v={me?.user.name ?? '—'} />
        <Row k="Email" v={me?.user.email ?? '—'} />
        <Row k="Role" v={me?.user.role.replace(/_/g, ' ') ?? '—'} />
        <Row k="Business" v={me?.organization.name ?? '—'} />
        <Row k="Verification" v={me?.organization.status ?? '—'} />
        <Row k="Mode" v="Sandbox" />
      </Card>
      <Button kind="secondary" label={t.dark ? 'Light mode' : 'Dark mode'} icon={t.dark ? 'sun' : 'moon'} onPress={toggle} />
      <Button kind="secondary" label="Open the web dashboard" icon="home" onPress={() => Linking.openURL(`${API_URL}/dashboard`)} />
      <Button kind="secondary" label="Security & sessions" icon="shield" onPress={() => Linking.openURL(`${API_URL}/security`)} />
      <Button kind="danger" label="Sign out" icon="out" onPress={signOut} />
      <View style={{ alignItems: 'center', gap: 8, paddingTop: 16 }}><Logo width={110} ink={t.logo} /><T mono size={11} c={t.mu}>{API_URL.replace(/^https?:\/\//, '')}</T></View>
    </ScrollView>);
}
