import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { BrandMark, CardLabel } from "@/components/CardBrand";
import { money, dt } from "@/lib/format";
import { num } from "@/lib/db";
import { SCHEME_LABEL } from "@/lib/cardmeta";
import type { loadPaymentDetail } from "@/lib/paymentview";
type D = NonNullable<Awaited<ReturnType<typeof loadPaymentDetail>>>;
const Row = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex justify-between gap-4 border-t py-2 text-sm first:border-0"><span className="text-zinc-500">{k}</span><span className="text-right">{children}</span></div>;
/** Stripe-style payment page: amount + status header, details, payment method (brand/last 4/expiry only), amounts, refunds. `staff` adds internal fields. */
export default function PaymentDetailView({ d, lang, staff }: { d: D; lang: string; staff?: boolean }) {
  const { p, refunds, order, sameCard } = d; const net = num(p.amount_minor) - num(p.fee_minor) - num(p.refunded_minor);
  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center justify-between gap-3"><div><div className="text-3xl font-semibold tabular-nums">{money(p.amount_minor, p.currency, lang)} <span className="text-base font-normal text-zinc-500">{p.currency}</span></div><div className="mt-1 text-sm text-zinc-500">{p.description ?? "—"}</div></div><Badge s={p.status} /></div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card"><h3 className="mb-2 font-semibold">Détails</h3>
          <Row k="ID"><span className="font-mono text-xs">{p.id}</span></Row><Row k="Date">{dt(p.created_at, lang)}</Row>{staff && <Row k="Entreprise">{p.org}</Row>}
          <Row k="Client">{p.customer_email ?? "—"}</Row><Row k="Catégorie">{p.category ?? "—"}</Row>{p.invoice_id && <Row k="Facture"><span className="font-mono text-xs">{p.invoice_id.slice(0, 8)}</span></Row>}{p.link_id && <Row k="Lien de paiement"><span className="font-mono text-xs">{p.link_id.slice(0, 8)}</span></Row>}
          {staff && <Row k="Fournisseur">{p.provider ?? "sandbox"}{p.provider_ref ? ` · ${p.provider_ref}` : ""}</Row>}</div>
        <div className="card"><h3 className="mb-2 font-semibold">Moyen de paiement</h3>
          {p.card_last4 ? <><div className="mb-2 flex items-center gap-3"><BrandMark brand={p.card_brand} size={30} /><div><div className="font-medium">{SCHEME_LABEL[p.card_brand ?? "unknown"]} <span className="font-mono">•••• {p.card_last4}</span></div><div className="text-xs text-zinc-500">Carte · expire {String(p.card_exp_month ?? "").padStart(2, "0")}/{String(p.card_exp_year ?? "").slice(-2)}</div></div></div>
            <Row k="Marque">{SCHEME_LABEL[p.card_brand ?? "unknown"]}</Row><Row k="4 derniers chiffres"><span className="font-mono">{p.card_last4}</span></Row><Row k="Pays de facturation">{p.billing_country ?? "—"}{p.billing_postal ? ` · ${p.billing_postal}` : ""}</Row>
            {staff && <><Row k="Empreinte">{p.card_fingerprint ? <span className="font-mono text-xs">{p.card_fingerprint.slice(0, 10)}…</span> : "—"}</Row><Row k="Autres paiements, même carte">{sameCard ?? 0}</Row></>}
            <p className="mt-2 text-xs text-zinc-500">Le numéro complet et le CVC ne sont jamais enregistrés.</p></> : <p className="text-sm text-zinc-500">Aucune carte utilisée pour l’instant.</p>}</div>
        <div className="card"><h3 className="mb-2 font-semibold">Montants</h3>
          <Row k="Montant">{money(p.amount_minor, p.currency, lang)}</Row><Row k={`Frais (${(p.fee_bps / 100).toFixed(2)} %)`}>− {money(p.fee_minor, p.currency, lang)}</Row><Row k="Remboursé">− {money(p.refunded_minor, p.currency, lang)}</Row><Row k="Net"><b>{money(Math.max(net, 0), p.currency, lang)}</b></Row></div>
        <div className="card"><h3 className="mb-2 font-semibold">Remboursements</h3>{refunds.length ? refunds.map((r) => <Row key={r.id} k={dt(r.created_at, lang)}>{money(r.amount_minor, p.currency, lang)}{r.reason ? <span className="block text-xs text-zinc-500">{r.reason}</span> : null}</Row>) : <p className="text-sm text-zinc-500">Aucun remboursement.</p>}
          {order && <p className="mt-3 text-xs text-zinc-500">Commande : {order.status}{order.protection_ends_at ? ` · protection jusqu’au ${dt(order.protection_ends_at, lang)}` : ""}</p>}</div>
      </div>
    </div>);
}
export { CardLabel };
