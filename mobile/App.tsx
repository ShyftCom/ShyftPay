import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, useColorScheme, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Saira_400Regular } from '@expo-google-fonts/saira/400Regular';
import { Saira_500Medium } from '@expo-google-fonts/saira/500Medium';
import { Saira_600SemiBold } from '@expo-google-fonts/saira/600SemiBold';
import { Saira_700Bold } from '@expo-google-fonts/saira/700Bold';
import { JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono/500Medium';
import { JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono/600SemiBold';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';
import { api, loadToken, setSignedOutHandler, type Me } from './src/api';
import { dark, light, ThemeCtx, useTheme } from './src/theme';
import { Icon, T } from './src/ui';
import Login from './src/screens/Login';
import Home from './src/screens/Home';
import { Payments, PaymentView } from './src/screens/Payments';
import Links from './src/screens/Links';
import Money from './src/screens/Money';
import More from './src/screens/More';

type Tab = 'Home' | 'Payments' | 'Links' | 'Money' | 'More';
const TABS: [Tab, string][] = [['Home', 'home'], ['Payments', 'tx'], ['Links', 'link'], ['Money', 'bank'], ['More', 'more']];

export default function App() {
  const scheme = useColorScheme();
  const [mode, setMode] = useState<'light' | 'dark' | null>(null);
  const t = (mode ?? scheme) === 'dark' ? dark : light;
  const theme = useMemo(() => ({ t, toggle: () => setMode(t.dark ? 'light' : 'dark') }), [t]);
  const [fonts] = useFonts({ Saira_400Regular, Saira_500Medium, Saira_600SemiBold, Saira_700Bold, JetBrainsMono_500Medium, JetBrainsMono_600SemiBold });
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => { loadToken().then((tk) => setAuthed(!!tk)); setSignedOutHandler(() => setAuthed(false)); }, []);
  return (
    <SafeAreaProvider>
      <ThemeCtx.Provider value={theme}>
        <StatusBar style={t.dark ? 'light' : 'dark'} />
        <View style={{ flex: 1, backgroundColor: t.bg }}>
          <Dots color={t.dot} />
          <SafeAreaView style={{ flex: 1 }} edges={['top', 'left', 'right']}>
            {!fonts || authed === null ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.pr} /></View>
              : authed ? <Main onSignOut={() => setAuthed(false)} /> : <Login onDone={() => setAuthed(true)} />}
          </SafeAreaView>
        </View>
      </ThemeCtx.Provider>
    </SafeAreaProvider>);
}

/** The dot-grid ground of the 2027 design. */
const Dots = ({ color }: { color: string }) => (
  <Svg style={{ position: 'absolute', width: '100%', height: '100%' }} pointerEvents="none">
    <Defs><Pattern id="d" width="22" height="22" patternUnits="userSpaceOnUse"><Circle cx="11" cy="11" r="1" fill={color} /></Pattern></Defs>
    <Rect width="100%" height="100%" fill="url(#d)" />
  </Svg>);

function Main({ onSignOut }: { onSignOut: () => void }) {
  const { t } = useTheme();
  const [tab, setTab] = useState<Tab>('Home'); const [detail, setDetail] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => { api.me().then(setMe).catch(() => undefined); }, []);
  const open = useCallback((id: string) => setDetail(id), []);
  const signOut = async () => { await api.logout(); onSignOut(); };
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {detail ? <PaymentView id={detail} back={() => setDetail(null)} />
          : tab === 'Home' ? <Home me={me} open={open} go={setTab} />
          : tab === 'Payments' ? <Payments open={open} />
          : tab === 'Links' ? <Links allowed={me ? me.can.links : true} />
          : tab === 'Money' ? <Money open={open} />
          : <More me={me} signOut={signOut} />}
      </View>
      <SafeAreaView edges={['bottom']} style={{ backgroundColor: t.sf, borderTopWidth: 1, borderColor: t.bd }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', paddingTop: 6, paddingBottom: 4 }}>
          {TABS.map(([name, icon]) => { const on = tab === name && !detail; return (
            <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={name} onPress={() => { setDetail(null); setTab(name); }} style={{ flex: 1, alignItems: 'center', gap: 3, minHeight: 48 }}>
              <View style={{ width: 48, height: 28, borderRadius: 999, backgroundColor: on ? t.prs : 'transparent', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={20} color={on ? t.pr : t.mu} /></View>
              <T size={11} w={on ? 'b' : 's'} c={on ? t.pr : t.mu}>{name}</T>
            </Pressable>); })}
        </View>
      </SafeAreaView>
    </View>);
}
