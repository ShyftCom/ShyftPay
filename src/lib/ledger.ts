import { q, type Tx } from "./db";

export const ACCOUNTS = {
  clearing: ["provider_clearing", "Provider clearing (partner-held)", "asset"],
  fees: ["platform_fee_revenue", "ShyftPay fee revenue", "revenue"],
} as const;

export async function account(code: string, name: string, type: string, tx: Tx): Promise<string> {
  const r = await q<{ id: string }>("insert into ledger_accounts(code,name,type) values($1,$2,$3) on conflict (code) do update set code=excluded.code returning id", [code, name, type], tx);
  return r[0].id;
}
export const merchantPayable = (orgId: string, tx: Tx) => account(`merchant_payable:${orgId}`, `Merchant payable ${orgId.slice(0, 8)}`, "liability", tx);

export type Line = { account: string; debit?: number; credit?: number };
/** Posts a balanced, idempotent (by ref) journal entry. Returns false if ref already posted. */
export async function post(ref: string, memo: string, lines: Line[], tx: Tx): Promise<boolean> {
  const L = lines.filter((l) => (l.debit ?? 0) + (l.credit ?? 0) > 0);
  const d = L.reduce((s, l) => s + (l.debit ?? 0), 0), c = L.reduce((s, l) => s + (l.credit ?? 0), 0);
  if (d !== c || d === 0) throw new Error(`Unbalanced journal ${ref}: ${d} != ${c}`);
  const e = await q<{ id: string }>("insert into journal_entries(ref,memo) values($1,$2) on conflict (ref) do nothing returning id", [ref, memo], tx);
  if (!e[0]) return false;
  for (const l of L) await q("insert into journal_lines(entry_id,account_id,debit,credit) values($1,$2,$3,$4)", [e[0].id, l.account, l.debit ?? 0, l.credit ?? 0], tx);
  return true;
}
export async function trialBalance() {
  return q<{ code: string; name: string; type: string; debit: string; credit: string }>(
    `select a.code,a.name,a.type, coalesce(sum(l.debit),0) debit, coalesce(sum(l.credit),0) credit from ledger_accounts a left join journal_lines l on l.account_id=a.id group by a.id order by a.code`);
}
