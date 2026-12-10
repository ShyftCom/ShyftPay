import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, ApiError, when, type Dispute, type Settlement, type Summary } from '../api';
import { useTheme, tone } from '../theme';
import { Badge, Card, Empty, ErrorNote, Loading, Money as Amount, T } from '../ui';

/** Where the money is: protected orders by stage, settlements, disputes. Read-only — settlement requests and dispute answers stay on the web (step-up MFA). */
export default function Money({ open }: { open: (id: string) => void }) {
  const { t } = useTheme();
  const [s, setS] = useState<Summary | null>(null); const [st, setSt] = useState<Settlement[]>([]); const [ds, setDs] = useState<Dispute[]>([]);
  const [err, setErr] = useState<string | null>(null); const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try { const [a, b, c] = await Promise.all([api.summary(), api.settlements(), api.disputes()]); setS(a); setSt(b.data); setDs(c.data); setErr(null); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not load'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.pr} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <T size={24} w="b" style={{ letterSpacing: -0.6 }}>Money</T>
      <ErrorNote msg={err} />
      {!s ? <Loading /> : (<>
        <Card ticks>
          <T mono size={10.5} c={t.mu} style={{ letterSpacing: 1.3 }}>PROTECTED · NOT YET SETTLED</T>
          <Amount minor={s.held_total} size={30} />
          {s.protection.length === 0 ? <T c={t.mu} size={13}>Nothing in protection right now.</T> : s.protection.map((p) => (
            <View key={p.status} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="s" size={13.5}>{tone(p.status)[0]}</T><Amount minor={p.amount} size={13} /></View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: t.sf2, overflow: 'hidden' }}><View style={{ height: 6, width: `${Math.round((p.amount / Math.max(1, s.held_total)) * 100)}%`, backgroundColor: t.pr }} /></View>
              <T size={11.5} c={t.mu}>{p.count} order{p.count > 1 ? 's' : ''}</T>
            </View>))}
        </Card>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Card style={{ flex: 1, gap: 4, padding: 14 }}><T size={12} c={t.mu}>Requested</T><Amount minor={s.settlements_requested} size={16} /></Card>
          <Card style={{ flex: 1, gap: 4, padding: 14 }}><T size={12} c={t.mu}>Settled · 30d</T><Amount minor={s.settlements_confirmed_30d} size={16} c={t.gr} /></Card>
        </View>
        <View style={{ padding: 12, borderRadius: 14, backgroundColor: t.ors }}><T size={12.5} w="m" c={t.or}>Sandbox: no real funds. Request settlements and answer disputes from the web dashboard.</T></View>
      </>)}
      <T w="b" size={15} style={{ paddingTop: 4 }}>Disputes</T>
      {ds.length === 0 ? <Empty text="No disputes." /> : ds.map((d) => (
        <Pressable key={d.id} onPress={() => open(d.payment_id)} accessibilityRole="button">
          <Card style={{ gap: 6 }}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="s" size={14}>{d.category.replace(/_/g, ' ')}</T><Amount minor={d.amount} size={14} /></View>
            <T size={12.5} c={t.mu} lines={2}>{d.description}</T><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Badge status={d.status} /><T mono size={11} c={t.mu}>{when(d.created_at)}</T></View></Card>
        </Pressable>))}
      <T w="b" size={15} style={{ paddingTop: 4 }}>Settlements</T>
      {st.length === 0 ? <Empty text="No settlements yet." /> : st.map((x) => (
        <Pressable key={x.id} onPress={() => open(x.payment_id)} accessibilityRole="button">
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ flex: 1, gap: 4 }}><Amount minor={x.amount} size={15} /><T mono size={11} c={t.mu}>{when(x.created_at)}</T></View><Badge status={x.status} /></Card>
        </Pressable>))}
    </ScrollView>);
}
