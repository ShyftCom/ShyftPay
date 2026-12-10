import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, Switch, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { api, ApiError, type Link } from '../api';
import { useTheme } from '../theme';
import { Badge, Button, Card, Empty, ErrorNote, Field, Icon, Loading, Money, T } from '../ui';

/** Payment links: sell on Instagram, Facebook and WhatsApp without a website. */
export default function Links({ allowed }: { allowed: boolean }) {
  const { t } = useTheme();
  const [items, setItems] = useState<Link[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState(''); const [price, setPrice] = useState(''); const [single, setSingle] = useState(false);
  const [busy, setBusy] = useState(false); const [made, setMade] = useState<string | null>(null);
  const load = useCallback(() => api.links().then((r) => { setItems(r.data); setErr(null); }, (e) => setErr(e instanceof ApiError ? e.message : 'Could not load')), []);
  useEffect(() => { if (allowed) load(); }, [allowed, load]);
  const amount = Math.round(parseFloat(price.replace(/\s/g, '').replace(',', '.')) * 100);
  const create = async () => {
    setBusy(true); setErr(null);
    try { const r = await api.createLink({ amount, description: title.trim(), single_use: single }); setMade(r.url); setTitle(''); setPrice(''); load(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not create the link'); } finally { setBusy(false); }
  };
  const share = (url: string) => Share.share({ message: url, url });
  if (!allowed) return <ScrollView contentContainerStyle={{ padding: 16 }}><Empty text="Your role can't manage payment links. Ask the account owner." /></ScrollView>;
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }} keyboardShouldPersistTaps="handled">
      <T size={24} w="b" style={{ letterSpacing: -0.6 }}>Payment links</T>
      <Card ticks>
        <T w="b" size={15}>New link</T>
        <Field label="Title" value={title} onChangeText={setTitle} placeholder="Musk Blanc — 50 ml" maxLength={200} />
        <Field label="Price (DA)" value={price} onChangeText={setPrice} placeholder="6 900" keyboardType="decimal-pad" />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><View style={{ flex: 1 }}><T w="s" size={14}>Single use</T><T size={12} c={t.mu}>Closes after one payment</T></View><Switch value={single} onValueChange={setSingle} trackColor={{ true: '#7A40DB', false: t.sf2 }} accessibilityLabel="Single use" /></View>
        <ErrorNote msg={err} />
        <Button label="Create link" icon="link" onPress={create} loading={busy} disabled={!title.trim() || !(amount >= 100)} />
        {made && (
          <View style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: t.prs }}>
            <T mono size={12.5} c={t.pr} lines={1}>{made.replace(/^https?:\/\//, '')}</T>
            <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Button small kind="secondary" label="Copy" icon="copy" onPress={() => Clipboard.setStringAsync(made)} /></View><View style={{ flex: 1 }}><Button small label="Share" icon="share" onPress={() => share(made)} /></View></View>
          </View>)}
      </Card>
      <T w="b" size={15} style={{ paddingTop: 4 }}>Your links</T>
      {!items ? <Loading /> : items.length === 0 ? <Empty text="No links yet." /> : items.map((l) => (
        <Card key={l.id} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><T w="s" size={14} lines={1} style={{ flex: 1 }}>{l.description ?? l.slug}</T>{l.amount != null && <Money minor={l.amount} size={14} />}</View>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}><Badge status={l.active ? 'confirmed' : 'cancelled'} label={l.active ? 'Active' : 'Inactive'} /><T mono size={11.5} c={t.mu}>{l.uses} sales · {l.views} views</T></View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T size={12.5} c={t.mu}>Collected</T><Money minor={l.revenue} size={13} /></View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Copy link" onPress={() => Clipboard.setStringAsync(l.url)} style={{ flex: 1, height: 40, borderRadius: 10, borderWidth: 1, borderColor: t.bd, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}><Icon name="copy" size={15} /><T w="s" size={13}>Copy</T></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Share link" onPress={() => share(l.url)} style={{ flex: 1, height: 40, borderRadius: 10, backgroundColor: t.prs, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' }}><Icon name="share" size={15} color={t.pr} /><T w="s" size={13} c={t.pr}>Share</T></Pressable>
          </View>
        </Card>))}
    </ScrollView>);
}
