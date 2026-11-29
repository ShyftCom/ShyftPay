import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { newProduct, newPrice, archiveItem, newCoupon } from "../../commerce-actions";

const PriceFields = () => (<>
  <div><label className="label">Prix (DZD)</label><input className="input" name="amount" type="number" step="0.01" min="1" /></div>
  <div><label className="label">Type</label><select className="input" name="type"><option value="one_time">Ponctuel</option><option value="recurring">Récurrent</option></select></div>
  <div><label className="label">Intervalle</label><select className="input" name="interval"><option value="month">Mensuel</option><option value="year">Annuel</option><option value="week">Hebdo</option></select></div>
  <div><label className="label">Essai (jours)</label><input className="input" name="trial" type="number" min="0" max="365" /></div>
  <div><label className="label">Variante / libellé</label><input className="input" name="nickname" maxLength={60} placeholder="ex: Taille M" /></div></>);

export default async function Products({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { m } = await searchParams;
  const products = await q<{ id: string; name: string; description: string | null; category: string; active: boolean }>("select id,name,description,category,active from products where org_id=$1 order by created_at desc", [u.org_id]);
  const prices = await q<{ id: string; product_id: string; nickname: string | null; amount_minor: string; type: string; interval: string | null; interval_count: number; trial_days: number; active: boolean }>("select * from prices where org_id=$1 order by created_at", [u.org_id]);
  const coupons = await q<{ id: string; code: string; percent_off: number | null; amount_off_minor: string | null; redeemed: number; max_redemptions: number | null; expires_at: string | null; active: boolean }>("select * from coupons where org_id=$1 order by created_at desc", [u.org_id]);
  return (
    <Shell title={t("nav.products")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <form action={newProduct} className="card mb-6 grid items-end gap-3 md:grid-cols-4"><h2 className="font-medium md:col-span-4">Nouveau produit</h2>
        <div><label className="label">Nom</label><input className="input" name="name" required minLength={2} maxLength={120} /></div>
        <div><label className="label">Description</label><input className="input" name="description" maxLength={500} /></div>
        <div><label className="label">Catégorie (protection acheteur)</label><select className="input" name="category"><option value="physical">Physique (7 j)</option><option value="electronics">Électronique (14 j)</option><option value="digital">Numérique (5 j)</option><option value="service">Service (7 j)</option></select></div><div />
        <PriceFields /><button className="btn">Créer</button></form>
      <div className="space-y-4">{products.map((p) => (
        <div key={p.id} className={`card text-sm ${p.active ? "" : "opacity-60"}`}><div className="flex items-center gap-2"><b>{p.name}</b><span className="rounded bg-zinc-100 px-1.5 text-xs">{p.category}</span>{!p.active && <span className="text-xs">archivé</span>}<span className="text-zinc-500">{p.description}</span>
          {p.active && <form className="ml-auto" action={archiveItem.bind(null, "products", "/dashboard/products", p.id)}><button className="text-xs text-rose-600 underline">Archiver</button></form>}</div>
          {prices.filter((x) => x.product_id === p.id).map((x) => <div key={x.id} className={`mt-2 flex flex-wrap items-center gap-2 border-t pt-2 ${x.active ? "" : "opacity-50"}`}><span className="font-mono tabular-nums">{money(x.amount_minor, "DZD", lang)}</span>
            <span className="text-xs text-zinc-500">{x.type === "recurring" ? `tous les ${x.interval_count > 1 ? x.interval_count + " " : ""}${x.interval}${x.trial_days ? ` · essai ${x.trial_days} j` : ""}` : "ponctuel"}{x.nickname ? ` · ${x.nickname}` : ""}</span>
            {x.active && <form className="ml-auto" action={archiveItem.bind(null, "prices", "/dashboard/products", x.id)}><button className="text-xs text-rose-600 underline">Archiver</button></form>}</div>)}
          {p.active && <details className="mt-2"><summary className="cursor-pointer text-xs text-brand-600">Ajouter un prix / une variante</summary><form action={newPrice.bind(null, p.id)} className="mt-2 grid items-end gap-3 md:grid-cols-6"><PriceFields /><button className="btn">Ajouter</button></form></details>}</div>))}
        {!products.length && <p className="text-sm text-zinc-500">Aucun produit.</p>}</div>
      <section className="card mt-6 space-y-3 text-sm"><h2 className="font-medium">Codes promo</h2>
        <form action={newCoupon} className="grid items-end gap-3 md:grid-cols-6"><div><label className="label">Code</label><input className="input" name="code" required minLength={3} maxLength={30} /></div><div><label className="label">% de réduction</label><input className="input" name="percent" type="number" min="1" max="100" /></div><div><label className="label">…ou montant (DZD)</label><input className="input" name="amount" type="number" step="0.01" min="1" /></div><div><label className="label">Utilisations max</label><input className="input" name="max" type="number" min="1" /></div><div><label className="label">Expire (jours)</label><input className="input" name="days" type="number" min="1" /></div><button className="btn">Créer</button></form>
        {coupons.map((c) => <div key={c.id} className="flex items-center gap-3 border-t pt-2"><code>{c.code}</code><span>{c.percent_off ? `-${c.percent_off}%` : `-${money(c.amount_off_minor!, "DZD", lang)}`}</span><span className="text-xs text-zinc-500">{c.redeemed}{c.max_redemptions ? `/${c.max_redemptions}` : ""} utilisé(s){c.expires_at ? ` · expire ${dt(c.expires_at, lang)}` : ""}</span>{c.active ? <form className="ml-auto" action={archiveItem.bind(null, "coupons", "/dashboard/products", c.id)}><button className="text-xs text-rose-600 underline">Désactiver</button></form> : <span className="ml-auto text-xs">inactif</span>}</div>)}</section>
    </Shell>);
}
