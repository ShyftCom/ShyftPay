import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, ScrollView, View } from 'react-native';
import { api, ApiError, da, when, type Payment, type PaymentDetail } from '../api';
import { useTheme, tone } from '../theme';
import { Avatar, Badge, Card, Empty, ErrorNote, Field, IconButton, Loading, Money, Row, T } from '../ui';

const FILTERS: [string, string | undefined][] = [['All', undefined], ['Paid', 'succeeded'], ['3-D Secure', 'requires_authentication'], ['Refunded', 'refunded'], ['Failed', 'failed']];

export function Payments({ open }: { open: (id: string) => void }) {
  const { t } = useTheme();
  const [items, setItems] = useState<Payment[]>([]); const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<string | undefined>(); const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (before?: string) => {
    try { const r = await api.payments({ status, q: q.trim() || undefined, before }); setItems((x) => (before ? [...x, ...r.data] : r.data)); setNext(r.next_before); setErr(null); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not load'); } finally { setLoading(false); }
  }, [status, q]);
  useEffect(() => { setLoading(true); const h = setTimeout(() => load(), 250); return () => clearTimeout(h); }, [load]);
  return (
    <FlatList data={items} keyExtractor={(p) => p.id} contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 28 }}
      onRefresh={() => load()} refreshing={false} onEndReached={() => next && load(next)} onEndReachedThreshold={0.4}
      ListHeaderComponent={<View style={{ gap: 10, paddingBottom: 4 }}>
        <T size={24} w="b" style={{ letterSpacing: -0.6 }}>Payments</T>
        <Field label="Search" value={q} onChangeText={setQ} placeholder="Email, description or ID" autoCapitalize="none" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {FILTERS.map(([l, v]) => { const on = v === status; return (
            <Pressable key={l} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setStatus(v)} style={{ paddingHorizontal: 13, height: 36, justifyContent: 'center', borderRadius: 999, backgroundColor: on ? t.ink : t.sf, borderWidth: on ? 0 : 1, borderColor: t.bd }}><T w="s" size={12.5} c={on ? t.inkt : t.mu}>{l}</T></Pressable>); })}
        </ScrollView>
        <ErrorNote msg={err} />
      </View>}
      ListEmptyComponent={loading ? <Loading /> : <Empty text="No payments match." />}
      renderItem={({ item: p }) => (
        <Pressable onPress={() => open(p.id)} accessibilityRole="button" style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: 14, backgroundColor: t.sf, borderWidth: 1, borderColor: t.bd }}>
          <Avatar name={p.customer_email ?? p.description ?? '?'} />
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}><T w="s" size={14} lines={1}>{p.customer_email ?? p.description ?? 'Payment'}</T><T mono size={11} c={t.mu} lines={1}>{p.id.slice(0, 8)} · {when(p.created_at)}</T></View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}><Money minor={p.amount} size={14} /><Badge status={p.order_status ?? p.status} /></View>
        </Pressable>)} />);
}

export function PaymentView({ id, back }: { id: string; back: () => void }) {
  const { t } = useTheme();
  const [p, setP] = useState<PaymentDetail | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.payment(id).then(setP, (e) => setErr(e instanceof ApiError ? e.message : 'Could not load')); }, [id]);
  const steps: [string, boolean][] = p ? [
    ['Paid', ['succeeded', 'partially_refunded', 'refunded'].includes(p.status)],
    ['Shipped', !!p.shipments.length || ['shipped', 'delivered'].includes(p.order_status ?? '')],
    ['Delivered', !!p.delivered_at],
    ['Protection ended', !!p.protection_ends_at && new Date(p.protection_ends_at) < new Date()],
    ['Settled', p.settlement?.status === 'confirmed'],
  ] : [];
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><IconButton name="back" label="Back" onPress={back} /><T w="b" size={17} style={{ flex: 1 }}>Payment</T></View>
      <ErrorNote msg={err} />
      {!p ? (!err && <Loading />) : (<>
        <Card ticks>
          <T mono size={11.5} c={t.mu}>{p.id}</T>
          <Money minor={p.amount} size={32} />
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}><Badge status={p.status} />{p.order_status && <Badge status={p.order_status} />}</View>
        </Card>
        <Card>
          <T w="b" size={15}>Protection</T>
          {steps.map(([l, done], i) => (
            <View key={l} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: done ? t.grs : 'transparent', borderWidth: done ? 0 : 1.5, borderStyle: 'dashed', borderColor: t.bd, alignItems: 'center', justifyContent: 'center' }}>{done && <T size={11} w="b" c={t.gr}>✓</T>}</View>
              <T size={14} w={done ? 's' : 'r'} c={done ? t.tx : t.mu}>{l}</T>
              {i === 3 && p.protection_ends_at && <T mono size={11} c={t.mu} style={{ marginLeft: 'auto' }}>{when(p.protection_ends_at)}</T>}
            </View>))}
        </Card>
        <Card style={{ gap: 0 }}>
          <Row k="Paid by buyer" v={`${da(p.amount)} DA`} />
          <Row k="ShyftPay fee" v={`− ${da(p.fee)} DA`} />
          {p.refunded > 0 && <Row k="Refunded" v={`− ${da(p.refunded)} DA`} />}
          <Row k="Net" v={<T mono w="b" c={t.gr}>{da(p.amount - p.fee - p.refunded)} DA</T>} />
          <Row k="Buyer" v={p.customer_email ?? '—'} />
          <Row k="Card" v={p.card_last4 ? `${p.card_brand && p.card_brand !== 'unknown' ? p.card_brand.toUpperCase() : 'Card'} •••• ${p.card_last4}` : '—'} />
          <Row k="Description" v={p.description ?? '—'} />
          <Row k="Date" v={new Date(p.created_at).toLocaleString()} />
        </Card>
        {p.shipments.map((s, i) => <Card key={i} style={{ gap: 4 }}><T w="b" size={15}>{s.carrier}</T><T mono size={12.5} c={t.mu}>{s.tracking}</T><Badge status={s.status} label={s.status.replace(/_/g, ' ')} /></Card>)}
        {p.disputes.map((d) => <Card key={d.id} style={{ gap: 6, borderColor: t.rd }}><T w="b" size={15} c={t.rd}>Dispute · {d.category.replace(/_/g, ' ')}</T><Badge status={d.status} label={tone(d.status)[0]} /><T size={12.5} c={t.mu}>Answer this case from the web dashboard (evidence uploads).</T></Card>)}
        {p.settlement && <Card style={{ gap: 4 }}><T w="b" size={15}>Settlement</T><Money minor={p.settlement.amount} size={18} /><Badge status={p.settlement.status} /></Card>}
      </>)}
    </ScrollView>);
}
