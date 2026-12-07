export class ShyftPayError extends Error { status?: number; type?: string; requestId?: string }
export interface Payment { id: string; object: "payment"; amount: number; currency: "DZD"; status: string; description: string | null; customer_email: string | null; amount_refunded: number; checkout_url?: string; external_ref: string | null; livemode: false; payment_method: { type: "card"; brand: string; last4: string; exp_month: number | null; exp_year: number | null } | null }
export interface CreatePayment { amount: number; currency?: "DZD"; description?: string; customer_email?: string; external_ref?: string; category?: string }
export interface ClientOptions { baseUrl?: string; timeoutMs?: number; maxRetries?: number; fetch?: typeof fetch }
export default class ShyftPay {
  constructor(secretKey: string, opts?: ClientOptions);
  payments: {
    create(p: CreatePayment, o?: { idempotencyKey?: string }): Promise<Payment>;
    retrieve(id: string): Promise<Payment>;
    list(q?: { limit?: number }): Promise<{ object: "list"; data: Payment[] }>;
    refund(id: string, p?: { amount?: number; reason?: string }, o?: { idempotencyKey?: string }): Promise<Payment>;
  };
  static constructEvent(rawBody: string | Uint8Array, header: string, secret: string, toleranceSec?: number, now?: number): { id: string; type: string; data: unknown; [k: string]: unknown };
}
