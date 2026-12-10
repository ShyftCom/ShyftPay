import { useCallback, useEffect, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { api, ApiError, when, type Me, type Payment, type Summary } from '../api';
import { useTheme } from '../theme';
import { Avatar, Badge, Card, ErrorNote, Grad, Icon, IconButton, Loading, Money, T } from '../ui';

export default function Home({ me, open, go }: { me: Me | null; open: (id: string) => void; go: (tab: 'Payments' | 'Links' | 'Money') => void }) {
  const { t, toggle } = useTheme();
  const [s, setS] = useState<Summary | null>(null); const [recent, setRecent] = useState<Payment[]>([]);
  const [err, setErr] = useState<string | null>(null); const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => {
    try { const [a, b] = await Promise.all([api.summary(), api.payments()]); setS(a); setRecent(b.data.slice(0, 5)); setErr(null); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not load'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const max = Math.max(1, ...(s?.daily.map((d) => d.amount) ?? [1]));
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }} refreshControl={<RefreshControl refreshing={refreshing} tintColor={t.pr} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 4 }}>
        <Avatar name={me?.organization.name ?? 'SP'} size={40} />
        <View style={{ flex: 1 }}><T size={12} c={t.mu}>{me?.organization.name ?? '…'} · Sandbox</T><T size={17} w="b">Hi {me?.user.name.split(' ')[0] ?? ''}</T></View>
        <IconButton name={t.dark ? 'sun' : 'moon'} label="Switch theme" onPress={toggle} />
      </View>
      <ErrorNote msg={err} />
      {!s ? <Loading /> : (<>
        <View style={{ borderRadius: 22, padding: 18, gap: 12, overflow: 'hidden' }}>
          <Grad radius={22} />
          <T mono size={11} c="rgba(255,255,255,.85)" style={{ letterSpacing: 1.3, textTransform: 'uppercase' }}>Gross volume · 30 days</T>
          <Money minor={s.volume_30d} size={34} c="#fff" />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[['Protected', s.held_total], ['Today', s.today], ['Fees', s.fees_30d]].map(([k, v]) => (
              <View key={k as string} style={{ flex: 1, minWidth: 0, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,.14)', gap: 2 }}><T size={11} c="rgba(255,255,255,.8)">{k}</T><Money minor={v as number} size={12.5} c="#fff" /></View>))}
          </View>
          <Pressable accessibilityRole="button" onPress={() => go('Money')} style={{ height: 44, borderRadius: 12, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Icon name="bank" size={16} color="#4A2BAF" /><T w="b" c="#4A2BAF">Settlements</T></Pressable>
        </View>
        {s.disputes_open > 0 && (
          <Pressable accessibilityRole="button" onPress={() => go('Money')} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: t.rds }}>
            <Icon name="dispute" size={18} color={t.rd} /><T w="s" size={13} c={t.rd} style={{ flex: 1 }}>{s.disputes_open} open dispute{s.disputes_open > 1 ? 's' : ''} need your answer</T><Icon name="chev" size={16} color={t.rd} /></Pressable>)}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['link', 'New link', () => go('Links')], ['tx', 'Payments', () => go('Payments')], ['bank', 'Money', () => go('Money')]] as const).map(([i, l, fn]) => (
            <Pressable key={l} accessibilityRole="button" onPress={fn} style={{ flex: 1, alignItems: 'center', gap: 6, paddingVertical: 12, borderRadius: 14, backgroundColor: t.sf, borderWidth: 1, borderColor: t.bd }}><Icon name={i} color={t.pr} /><T size={12} w="s">{l}</T></Pressable>))}
        </View>
        <Card ticks>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T w="b" size={15}>Last 14 days</T><T size={12} c={t.mu}>{s.payments_30d} payments · 30d</T></View>
          <View accessibilityLabel="Daily volume chart" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 90 }}>
            {s.daily.length === 0 ? <T c={t.mu} size={13}>No payments yet.</T> : s.daily.map((d, i) => <View key={d.day} style={{ flex: 1, height: `${Math.max(4, (d.amount / max) * 100)}%`, borderRadius: 4, backgroundColor: i === s.daily.length - 1 ? '#7A40DB' : t.dark ? '#2A2240' : '#E2D3FA' }} />)}
          </View>
        </Card>
        <Card style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 4 }}><T w="b" size={15}>Latest payments</T><Pressable onPress={() => go('Payments')} accessibilityRole="link"><T w="s" size={13} c={t.pr}>See all</T></Pressable></View>
          {recent.length === 0 ? <T c={t.mu} size={13}>No payments yet. Create a payment link to get started.</T> : recent.map((p) => (
            <Pressable key={p.id} onPress={() => open(p.id)} accessibilityRole="button" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderStyle: 'dashed', borderColor: t.bd }}>
              <Avatar name={p.customer_email ?? p.description ?? '?'} size={32} />
              <View style={{ flex: 1, minWidth: 0 }}><T w="s" size={13.5} lines={1}>{p.customer_email ?? p.description ?? 'Payment'}</T><T mono size={11} c={t.mu}>{when(p.created_at)} · {p.card_brand && p.card_brand !== 'unknown' ? p.card_brand.toUpperCase() : 'CARD'}</T></View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}><Money minor={p.amount} size={13.5} /><Badge status={p.order_status ?? p.status} /></View>
            </Pressable>))}
        </Card>
      </>)}
    </ScrollView>);
}
