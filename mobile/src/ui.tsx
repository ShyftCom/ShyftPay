import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { F, GRAD, useTheme, tone, type Theme } from './theme';
import { da } from './api';

export const T = ({ children, size = 14, w = 'r', c, style, mono, lines }: { children: ReactNode; size?: number; w?: 'r' | 'm' | 's' | 'b'; c?: string; style?: object; mono?: boolean; lines?: number }) => {
  const { t } = useTheme();
  return <Text numberOfLines={lines} style={[{ fontFamily: mono ? (w === 'b' || w === 's' ? F.monoB : F.mono) : F[w], fontSize: size, color: c ?? t.tx, letterSpacing: mono ? -0.2 : 0 }, style]}>{children}</Text>;
};
export const Eyebrow = ({ children, c }: { children: ReactNode; c?: string }) => { const { t } = useTheme(); return <Text style={{ fontFamily: F.mono, fontSize: 10.5, letterSpacing: 1.3, textTransform: 'uppercase', color: c ?? t.mu }}>{children}</Text>; };

/** Amount in DA, mono, with a lighter currency suffix. */
export const Money = ({ minor, size = 22, c }: { minor: number; size?: number; c?: string }) => {
  const { t } = useTheme();
  return <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.monoB, fontSize: size, letterSpacing: -size * 0.04, color: c ?? t.tx }}>{da(minor)}<Text style={{ fontFamily: F.mono, fontSize: Math.max(11, size * 0.42), color: c ? c : t.mu, letterSpacing: 0 }}> DA</Text></Text>;
};

/** Purple → indigo gradient fill (absolute). */
export const Grad = ({ radius = 12 }: { radius?: number }) => (
  <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} preserveAspectRatio="none">
    <Defs><LinearGradient id="g" x1="0" y1="0" x2="1" y2="0"><Stop offset="0" stopColor={GRAD[0]} /><Stop offset="1" stopColor={GRAD[1]} /></LinearGradient></Defs>
    <Rect x="0" y="0" width="100%" height="100%" rx={radius} ry={radius} fill="url(#g)" />
  </Svg>);

export function Button({ label, onPress, kind = 'primary', icon, loading, disabled, small }: { label: string; onPress?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'good'; icon?: string; loading?: boolean; disabled?: boolean; small?: boolean }) {
  const { t } = useTheme();
  const fg = kind === 'primary' || kind === 'good' ? '#fff' : kind === 'danger' ? t.rd : kind === 'ghost' ? t.mu : t.tx;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled || loading}
      style={({ pressed }) => [{ minHeight: small ? 40 : 48, borderRadius: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden', opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        kind === 'secondary' || kind === 'danger' ? { backgroundColor: t.sf, borderWidth: 1, borderColor: t.bd } : kind === 'good' ? { backgroundColor: '#13794B' } : {}]}>
      {kind === 'primary' && <Grad />}
      {loading ? <ActivityIndicator color={fg} /> : <>{icon && <Icon name={icon} size={17} color={fg} />}<T w="s" size={small ? 13.5 : 15} c={fg}>{label}</T></>}
    </Pressable>);
}

export const Card = ({ children, style, ticks }: { children: ReactNode; style?: ViewStyle; ticks?: boolean }) => {
  const { t } = useTheme();
  return <View style={[{ backgroundColor: t.sf, borderWidth: 1, borderColor: t.bd, borderRadius: 18, padding: 16, gap: 12 }, t.dark ? null : sh, style]}>{ticks && <Ticks />}{children}</View>;
};
const sh = { shadowColor: '#16141F', shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 };
/** The corner tick marks of the 2027 design. */
const Ticks = () => { const { t } = useTheme(); const c = t.dark ? '#6E4FB0' : '#B48CF4'; const s = { position: 'absolute' as const, width: 12, height: 12, borderColor: c };
  return <><View style={[s, { top: 8, left: 8, borderTopWidth: 1.5, borderLeftWidth: 1.5 }]} /><View style={[s, { top: 8, right: 8, borderTopWidth: 1.5, borderRightWidth: 1.5 }]} /><View style={[s, { bottom: 8, left: 8, borderBottomWidth: 1.5, borderLeftWidth: 1.5 }]} /><View style={[s, { bottom: 8, right: 8, borderBottomWidth: 1.5, borderRightWidth: 1.5 }]} /></>; };

export const Badge = ({ status, label }: { status?: string | null; label?: string }) => {
  const { t } = useTheme(); const [l, k] = tone(status); const fg = t[k] as string; const bg = k === 'mu' ? t.sf2 : (t[(k + 's') as keyof Theme] as string);
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: bg, alignSelf: 'flex-start' }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: fg }} /><T size={11.5} w="s" c={fg}>{label ?? l}</T></View>;
};

export function Field({ label, ...p }: { label: string } & TextInputProps) {
  const { t } = useTheme();
  return <View style={{ gap: 6 }}><T size={13} w="s">{label}</T><TextInput placeholderTextColor={t.mu} accessibilityLabel={label} {...p}
    style={[{ height: 48, borderRadius: 12, borderWidth: 1, borderColor: t.bd, backgroundColor: t.sf, color: t.tx, paddingHorizontal: 14, fontFamily: p.keyboardType === 'number-pad' || p.keyboardType === 'decimal-pad' ? F.mono : F.r, fontSize: 15 }, p.style]} /></View>;
}

export const Avatar = ({ name, size = 34 }: { name: string; size?: number }) => {
  const { t } = useTheme(); const ini = name.trim().split(/[\s@._-]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '—';
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.prs, alignItems: 'center', justifyContent: 'center' }}><T w="b" size={size * 0.36} c={t.pr}>{ini}</T></View>;
};

export const ErrorNote = ({ msg }: { msg: string | null }) => { const { t } = useTheme(); return msg ? <View style={{ backgroundColor: t.rds, borderRadius: 12, padding: 12 }}><T size={13.5} w="m" c={t.rd}>{msg}</T></View> : null; };
export const Loading = () => { const { t } = useTheme(); return <View style={{ padding: 40, alignItems: 'center' }}><ActivityIndicator color={t.pr} /></View>; };
export const Empty = ({ text }: { text: string }) => { const { t } = useTheme(); return <View style={{ padding: 28, alignItems: 'center' }}><T c={t.mu} size={13.5}>{text}</T></View>; };

/** Small stroke icon set (same shapes as the web design). */
const IC: Record<string, string> = {
  home: 'M3 11l9-7l9 7M5 10v10h14V10', tx: 'M7 7h13l-3-3M17 17H4l3 3', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  bank: 'M3 10l9-6l9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18', more: 'M5 12h.01M12 12h.01M19 12h.01', back: 'M15 6l-6 6l6 6', chev: 'M9 6l6 6l-6 6', plus: 'M12 5v14M5 12h14',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3', mail: 'M3 6h18v12H3zM3 7l9 6l9-6', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5l4.5-5',
  dispute: 'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6zM12 8v5M12 16v.5', truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4a2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4a2 2 0 0 0 0 4',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4', search: 'M11 18a7 7 0 1 0 0-14a7 7 0 0 0 0 14M21 21l-4.3-4.3', sun: 'M12 3v2M12 19v2M5 5l1.5 1.5M17.5 17.5L19 19M3 12h2M19 12h2M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z', out: 'M15 4h4v16h-4M10 8l-4 4l4 4M6 12h10', check: 'M5 12l5 5l9-10', refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6', share: 'M12 3v12M7 8l5-5l5 5M5 14v6h14v-6',
};
export const Icon = ({ name, size = 20, color, sw = 1.9 }: { name: string; size?: number; color?: string; sw?: number }) => {
  const { t } = useTheme();
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color ?? t.tx} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round"><Path d={IC[name] ?? IC.more} /></Svg>;
};
export const IconButton = ({ name, label, onPress }: { name: string; label: string; onPress: () => void }) => {
  const { t } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={{ width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: t.bd, backgroundColor: t.sf, alignItems: 'center', justifyContent: 'center' }}><Icon name={name} size={18} /></Pressable>;
};
export const Row = ({ k, v }: { k: string; v: ReactNode }) => { const { t } = useTheme();
  return <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: 1, borderStyle: 'dashed', borderColor: t.bd }}><T c={t.mu} size={13.5}>{k}</T>{typeof v === 'string' ? <T size={13.5} w="m" style={{ flexShrink: 1, textAlign: 'right' }}>{v}</T> : v}</View>; };
