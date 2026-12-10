import { createContext, useContext } from 'react';

/** Same tokens as the ShyftPay 2027 web design (and the ShyftCom 2027 redesign). */
export const light = { bg: '#F6F5FA', sf: '#FFFFFF', sf2: '#F1EFF7', bd: '#E5E2EE', tx: '#16141F', mu: '#5C586E', pr: '#7A40DB', prs: '#EFE6FD', bl: '#2361E0', bls: '#E6EDFF', gr: '#13794B', grs: '#DFF3E8', or: '#A2520A', ors: '#FCEEDD', rd: '#BF2D2D', rds: '#FCE6E6', dot: 'rgba(22,20,31,.075)', ink: '#16141F', inkt: '#FFFFFF', logo: '#051225', dark: false };
export const dark: typeof light = { bg: '#0C0B12', sf: '#15131D', sf2: '#1D1A27', bd: '#292536', tx: '#EFEDF7', mu: '#A49FBA', pr: '#C69BFB', prs: '#271D3D', bl: '#8BB1FF', bls: '#17213B', gr: '#61D6A0', grs: '#12281E', or: '#F4A261', ors: '#2C2014', rd: '#F78C8C', rds: '#311819', dot: 'rgba(255,255,255,.055)', ink: '#EFEDF7', inkt: '#0C0B12', logo: '#EFEDF7', dark: true };
export type Theme = typeof light;
export const GRAD = ['#9059E6', '#6358EE'] as const;
export const F = { r: 'Saira_400Regular', m: 'Saira_500Medium', s: 'Saira_600SemiBold', b: 'Saira_700Bold', mono: 'JetBrainsMono_500Medium', monoB: 'JetBrainsMono_600SemiBold' };
export const ThemeCtx = createContext<{ t: Theme; toggle: () => void }>({ t: light, toggle: () => undefined });
export const useTheme = () => useContext(ThemeCtx);

/** Payment / order status -> label + tone (same vocabulary as the web app). */
const TONE: Record<string, [string, keyof Theme]> = {
  succeeded: ['Paid', 'gr'], partially_refunded: ['Partly refunded', 'mu'], refunded: ['Refunded', 'mu'], failed: ['Failed', 'or'], cancelled: ['Cancelled', 'mu'], expired: ['Expired', 'mu'],
  requires_authentication: ['3-D Secure', 'bl'], requires_payment_method: ['Awaiting payment', 'mu'], processing: ['Processing', 'bl'],
  awaiting_shipment: ['Held · to ship', 'pr'], shipped: ['In transit', 'bl'], delivered: ['Delivered', 'bl'], returned: ['Returned', 'rd'],
  open: ['Open', 'rd'], under_review: ['Under review', 'or'], resolved_refund: ['Refunded', 'mu'], resolved_partial: ['Partial refund', 'mu'], rejected: ['Rejected', 'gr'],
  requested: ['Requested', 'or'], confirmed: ['Settled', 'gr'],
};
export const tone = (s: string | null | undefined): [string, keyof Theme] => (s && TONE[s]) || [String(s ?? '—').replace(/_/g, ' '), 'mu'];
