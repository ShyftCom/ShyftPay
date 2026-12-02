import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { listIntegrations } from "@/lib/integrations";
import { connectShopifyAction, connectWooAction, disconnectAction } from "@/lib/integration-actions";
import { dt } from "@/lib/format";
import { getLang } from "@/lib/i18n";
export default async function Integrations({ searchParams }: { searchParams: Promise<{ m?: string; e?: string }> }) {
  const u = await requireUser("merchant", "developers:manage"); const { m, e } = await searchParams; const lang = await getLang(); const rows = await listIntegrations(u.org_id!);
  return (<Shell title="Intégrations" nav={merchantNav} user={u}><div className="space-y-4">
    {m && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{m}</p>}{e && <p role="alert" className="rounded bg-rose-50 p-3 text-sm text-rose-700">{e}</p>}
    <div className="card space-y-2 text-sm"><h2 className="font-semibold">Shopify — suivi d’expédition</h2><p className="text-zinc-600">Quand Shopify crée une expédition (webhook <code>fulfillments/create</code>), le numéro de suivi est rattaché à la commande ShyftPay correspondante. Créez vos paiements avec <code>external_ref</code> = identifiant de commande Shopify. <b>Non testé sur une boutique réelle</b> (vérification de signature et scénarios testés).</p>
      <p>URL du webhook : <code className="break-all">/api/integrations/shopify/webhook</code> (ajoutez le domaine de votre application). Le secret est celui affiché par Shopify pour vos webhooks.</p>
      <form action={connectShopifyAction} className="grid gap-2 md:grid-cols-3"><input className="input" name="shop" placeholder="ma-boutique.myshopify.com" required /><input className="input" name="secret" type="password" placeholder="Secret de webhook" required minLength={16} autoComplete="off" /><button className="btn">Connecter</button></form></div>
    <div className="card space-y-2 text-sm"><h2 className="font-semibold">WooCommerce — suivi d’expédition</h2><p className="text-zinc-600">Créez un webhook WooCommerce (<i>Réglages → Avancé → Webhooks</i>), sujet « Commande mise à jour », URL de livraison <code className="break-all">/api/integrations/woocommerce/webhook</code> (avec le domaine de votre application) et un secret. Ajoutez aux commandes les champs personnalisés <code>shyftpay_carrier</code> (ex. Yalidine) et <code>shyftpay_tracking_number</code> ; l’identifiant de commande WooCommerce doit être l’<code>external_ref</code> du paiement. L’extension « Shipment Tracking » est lue en secours. <b>Non testé sur un site réel.</b></p>
      <form action={connectWooAction} className="grid gap-2 md:grid-cols-3"><input className="input" name="site" placeholder="https://boutique.example.dz" required /><input className="input" name="secret" type="password" placeholder="Secret du webhook" required minLength={16} autoComplete="off" /><button className="btn">Connecter</button></form></div>
    <div className="card text-sm"><h3 className="mb-2 font-semibold">Connexions</h3>{rows.length === 0 ? <p className="text-zinc-500">Aucune connexion.</p> : rows.map((r) => <form key={r.id} action={disconnectAction} className="flex items-center justify-between border-t py-2 first:border-0"><input type="hidden" name="id" value={r.id} /><span>{r.external_id} <span className="text-xs text-zinc-500">· {r.kind} · {r.active ? "active" : "désactivée"}{r.last_event_at ? ` · dernier événement ${dt(r.last_event_at, lang)}` : ""}</span></span>{r.active && <button className="text-rose-600 underline">Déconnecter</button>}</form>)}</div>
  </div></Shell>);
}
