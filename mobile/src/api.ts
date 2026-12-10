import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/** ShyftPay backend. Set EXPO_PUBLIC_API_URL to point at another environment (e.g. http://192.168.1.10:3000 for local dev). */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://shyftpay.vercel.app').replace(/\/$/, '');
const KEY = 'shyftpay.session';

export type Summary = {
  organization: { name: string; status: string }; currency: string; sandbox: boolean;
  volume_30d: number; payments_30d: number; fees_30d: number; refunded_30d: number; today: number;
  protection: { status: string; count: number; amount: number }[]; held_total: number;
  disputes_open: number; disputes_amount: number; settlements_requested: number; settlements_confirmed_30d: number;
  daily: { day: string; amount: number }[];
};
export type Payment = {
  id: string; amount: number; currency: string; status: string; description: string | null; customer_email: string | null;
  fee: number; refunded: number; card_brand: string | null; card_last4: string | null; created_at: string; order_status: string | null; protection_ends_at: string | null;
};
export type PaymentDetail = Payment & {
  delivered_at: string | null; shipments: { carrier: string; tracking: string; status: string; last_event_at: string | null }[];
  disputes: { id: string; category: string; status: string; created_at: string }[]; settlement: { status: string; amount: number } | null;
};
export type Link = { id: string; slug: string; url: string; type: string; amount: number | null; description: string | null; active: boolean; uses: number; max_uses: number | null; views: number; revenue: number; expires_at: string | null; created_at: string };
export type Settlement = { id: string; amount: number; status: string; created_at: string; confirmed_at: string | null; payment_id: string };
export type Dispute = { id: string; category: string; description: string; status: string; created_at: string; payment_id: string; amount: number; customer_email: string | null };
export type Me = { user: { id: string; name: string; email: string; role: string }; organization: { id: string; name: string; status: string }; sandbox: boolean; can: { payments: boolean; links: boolean; refunds: boolean; settlements: boolean } };

export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

let token: string | null = null;
let onSignedOut: (() => void) | null = null;
export const setSignedOutHandler = (fn: () => void) => { onSignedOut = fn; };
/** Keychain on iOS/Android; sessionStorage on web (expo-secure-store has no web backend). Never throws: a storage failure just means signed out. */
const store = Platform.OS === 'web'
  ? { get: async () => globalThis.sessionStorage?.getItem(KEY) ?? null, set: async (v: string) => globalThis.sessionStorage?.setItem(KEY, v), del: async () => globalThis.sessionStorage?.removeItem(KEY) }
  : { get: () => SecureStore.getItemAsync(KEY), set: (v: string) => SecureStore.setItemAsync(KEY, v), del: () => SecureStore.deleteItemAsync(KEY) };
export async function loadToken() { try { token = await store.get(); } catch { token = null; } return token; }
async function saveToken(t: string | null) { token = t; try { if (t) await store.set(t); else await store.del(); } catch { /* keep the in-memory token */ } }

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, auth = token): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/mobile/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new ApiError(0, 'network', 'No connection to ShyftPay. Check your internet and try again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } }).error;
    if (res.status === 401 && auth && path !== '/auth/mfa') { await saveToken(null); onSignedOut?.(); }
    throw new ApiError(res.status, err?.code ?? 'error', err?.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

let pending: string | null = null;
export const api = {
  async login(email: string, password: string) { const r = await call<{ token: string; mfa_required: boolean }>('POST', '/auth/login', { email, password }, null); pending = r.token; return r; },
  async verify(code: string) { if (!pending) throw new ApiError(401, 'unauthenticated', 'Sign in again'); const r = await call<{ token: string }>('POST', '/auth/mfa', { code }, pending); pending = null; await saveToken(r.token); return r; },
  async logout() { try { await call('POST', '/auth/logout'); } catch { /* token is dropped anyway */ } await saveToken(null); },
  me: () => call<Me>('GET', '/me'),
  summary: () => call<Summary>('GET', '/summary'),
  payments: (p: { status?: string; q?: string; before?: string } = {}) => {
    const qs = Object.entries(p).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`).join('&');
    return call<{ data: Payment[]; has_more: boolean; next_before: string | null }>('GET', `/payments${qs ? `?${qs}` : ''}`);
  },
  payment: (id: string) => call<PaymentDetail>('GET', `/payments/${id}`),
  links: () => call<{ data: Link[] }>('GET', '/payment-links'),
  createLink: (b: { amount: number; description: string; single_use?: boolean }) => call<{ id: string; slug: string; url: string }>('POST', '/payment-links', b),
  settlements: () => call<{ data: Settlement[] }>('GET', '/settlements'),
  disputes: () => call<{ data: Dispute[] }>('GET', '/disputes'),
};

/** Amounts are integer minor units (centimes). 1245000 -> "12 450". */
export const da = (minor: number) => {
  const v = minor / 100; const whole = Math.trunc(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const c = Math.round(Math.abs(v - Math.trunc(v)) * 100); return c ? `${whole},${String(c).padStart(2, '0')}` : whole;
};
export const when = (iso: string) => { const d = new Date(iso); const today = new Date(); const same = d.toDateString() === today.toDateString();
  return same ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { day: '2-digit', month: 'short' }); };
