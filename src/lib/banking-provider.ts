import { randomBytes, randomInt } from "node:crypto";
import { q } from "./db";

export type PartnerTx = { externalId: string; amountMinor: number; description: string; bookedAt: Date };
export type TransferStatus = "completed" | "processing" | "failed" | "not_found";
export interface BankingProvider {
  name: string; sandbox: boolean;
  /** Starts an authorized account-link flow with the partner. No bank credentials are ever collected or stored by ShyftPay. */
  startLink(i: { institution: string; holder: string; accountNumber: string }): Promise<{ ref: string; sandboxCode?: string }>;
  confirmLink(ref: string, code: string): Promise<boolean>;
  getBalance(ref: string): Promise<{ balanceMinor: number; asOf: Date }>;
  getTransactions(ref: string): Promise<PartnerTx[]>;
  verifyBeneficiary(i: { name: string; institution: string; accountNumber: string }): Promise<"full" | "partial" | "none" | "unavailable">;
  submitTransfer(i: { idemKey: string; fromRef: string; toAccountNumber: string; amountMinor: number; reference: string }): Promise<{ providerRef: string; status: "completed" | "processing" }>;
  getTransfer(idemKey: string): Promise<{ status: TransferStatus; providerRef?: string; reason?: string }>;
}
export class ProviderTimeout extends Error { constructor() { super("timeout waiting for partner"); } }
export class ProviderRejected extends Error { constructor(public reason: string) { super(reason); } }

/**
 * SANDBOX partner. Simulates an authoritative bank-side state in sandbox_* tables; no real bank is contacted and no money exists.
 * Outcomes are driven by the last two digits of the amount (in minor units) so every path can be exercised:
 *   ..13 rejected by partner · ..99 timeout but partner EXECUTED · ..98 timeout and partner never received · ..77 stays "processing" 20 s · otherwise completed.
 */
export const sandboxBanking: BankingProvider = {
  name: "sandbox-bank", sandbox: true,
  async startLink(i) { const ref = `sbxacct_${randomBytes(8).toString("hex")}`; const code = String(randomInt(100000, 999999)); await q("insert into sandbox_partner_accounts(ref,balance_minor,challenge) values($1,$2,$3)", [ref, 1_000_000_000, code]); return { ref, sandboxCode: code }; },
  async confirmLink(ref, code) { const r = await q("select 1 from sandbox_partner_accounts where ref=$1 and challenge=$2", [ref, code.trim()]); if (r.length) await q("update sandbox_partner_accounts set challenge=null where ref=$1", [ref]); return r.length > 0; },
  async getBalance(ref) { const r = (await q<{ balance_minor: string }>("select balance_minor from sandbox_partner_accounts where ref=$1", [ref]))[0]; if (!r) throw new Error("compte partenaire introuvable"); return { balanceMinor: Number(r.balance_minor), asOf: new Date() }; },
  async getTransactions(ref) {
    const ops = await q<{ idem_key: string; amount_minor: string; outcome: string; created_at: string }>("select idem_key,amount_minor,outcome,created_at from sandbox_bank_ops where from_ref=$1 and outcome='completed' order by created_at desc limit 50", [ref]);
    const base: PartnerTx[] = [{ externalId: "sbx-open", amountMinor: 1_000_000_000, description: "Solde d’ouverture (sandbox)", bookedAt: new Date(Date.now() - 30 * 864e5) }];
    return [...base, ...ops.map((o) => ({ externalId: `op-${o.idem_key}`, amountMinor: -Number(o.amount_minor), description: "Virement sortant (sandbox)", bookedAt: new Date(o.created_at) }))];
  },
  async verifyBeneficiary(i) { const d = Number(i.accountNumber.slice(-1)); return d === 0 ? "none" : d === 5 ? "partial" : d === 9 ? "unavailable" : "full"; },
  async submitTransfer(i) {
    const existing = (await q<{ provider_ref: string; outcome: string }>("select provider_ref,outcome from sandbox_bank_ops where idem_key=$1", [i.idemKey]))[0];
    if (existing) { if (existing.outcome === "failed") throw new ProviderRejected("beneficiary_account_closed"); return { providerRef: existing.provider_ref, status: existing.outcome === "processing" ? "processing" : "completed" }; } // partner-side idempotency
    const tail = i.amountMinor % 100; const ref = `sbxtr_${randomBytes(8).toString("hex")}`;
    if (tail === 98) throw new ProviderTimeout(); // never reached the partner
    if (tail === 13) { await q("insert into sandbox_bank_ops(idem_key,provider_ref,outcome,reason,amount_minor,from_ref) values($1,$2,'failed','beneficiary_account_closed',$3,$4)", [i.idemKey, ref, i.amountMinor, i.fromRef]); throw new ProviderRejected("beneficiary_account_closed"); }
    const processing = tail === 77;
    await q("insert into sandbox_bank_ops(idem_key,provider_ref,outcome,complete_at,amount_minor,from_ref) values($1,$2,$3, case when $3='processing' then now()+interval '20 seconds' end,$4,$5)", [i.idemKey, ref, processing ? "processing" : "completed", i.amountMinor, i.fromRef]);
    if (!processing) await q("update sandbox_partner_accounts set balance_minor=balance_minor-$2 where ref=$1", [i.fromRef, i.amountMinor]);
    if (tail === 99) throw new ProviderTimeout(); // partner executed, but the answer never came back: the dangerous ambiguity
    return { providerRef: ref, status: processing ? "processing" : "completed" };
  },
  async getTransfer(idemKey) {
    const o = (await q<{ provider_ref: string; outcome: string; reason: string | null; complete_at: string | null; amount_minor: string; from_ref: string }>("select * from sandbox_bank_ops where idem_key=$1", [idemKey]))[0];
    if (!o) return { status: "not_found" };
    if (o.outcome === "processing" && o.complete_at && new Date(o.complete_at) <= new Date()) { await q("update sandbox_bank_ops set outcome='completed' where idem_key=$1", [idemKey]); await q("update sandbox_partner_accounts set balance_minor=balance_minor-$2 where ref=$1", [o.from_ref, o.amount_minor]); return { status: "completed", providerRef: o.provider_ref }; }
    return { status: o.outcome as TransferStatus, providerRef: o.provider_ref, reason: o.reason ?? undefined };
  },
};
/** Production needs an authorized partner integration; until then banking operations are disabled (never faked). */
export function getBankingProvider(): BankingProvider | null {
  const p = process.env.BANKING_PROVIDER ?? (process.env.NODE_ENV === "production" ? "" : "sandbox");
  return p === "sandbox" && process.env.NODE_ENV !== "production" ? sandboxBanking : null;
}
