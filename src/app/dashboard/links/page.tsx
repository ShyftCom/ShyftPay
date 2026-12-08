import QRCode from "qrcode";
import { headers } from "next/headers";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { money, dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { linkStats, linkState } from "@/lib/commerce";
import { newLink, archiveItem } from "../../commerce-actions";

export default async function Links({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { t, lang } = await getT(); const { m } = await searchParams;
  const h = await headers(); const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  const links = await q<{ id: string; slug: string; type: string; amount_minor: string | null; unit: string | null; product: string | null; quantity: number; description: string | null; reusable: boolean; max_uses: number | null; uses: number; views: number; expires_at: string | null; active: boolean; theme: string; created_at: string }>(
    "select l.*,p.amount_minor unit,pr.name product from payment_links l left join prices p on p.id=l.price_id left join products pr on pr.id=p.product_id where l.org_id=$1 order by l.created_at desc", [u.org_id]);
  const stats = new Map((await linkStats(u.org_id!)).map((s) => [s.id, s]));
  const prices = await q<{ id: string; label: string }>("select p.id, pr.name || coalesce(' — ' || p.nickname,'') || ' (' || (p.amount_minor/100) || ' DZD)' label from prices p join products pr on pr.id=p.product_id where p.org_id=$1 and p.active and p.type='one_time' and pr.active", [u.org_id]);
  const qrs = await Promise.all(links.slice(0, 20).map(async (l) => [l.id, await QRCode.toString(`${origin}/l/${l.slug}`, { type: "svg", margin: 1, width: 96 })] as const));
  const qr = new Map(qrs);
  return (
    <Shell title={t("nav.links")} nav={merchantNav} user={u}>
      {m && <p className="mb-4 rounded bg-brand-50 p-3 text-sm">{m}</p>}
      <form action={newLink} className="card mb-6 grid items-end gap-3 md:grid-cols-4"><h2 className="font-medium md:col-span-4">Nouveau lien de paiement</h2>
        <div><label className="label">Produit / prix (optionnel)</label><select className="input" name="price"><option value="">— Montant libre fixe —</option>{prices.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
        <div><label className="label">Montant fixe (DZD)</label><input className="input" name="amount" type="number" step="0.01" min="1" /></div>
        <div><label className="label">Quantité</label><input className="input" name="quantity" type="number" min="1" max="1000" defaultValue={1} /></div>
        <div><label className="label">Description</label><input className="input" name="description" maxLength={200} /></div>
        <div><label className="label">Catégorie</label><select className="input" name="category"><option value="physical">Physique</option><option value="electronics">Électronique</option><option value="digital">Numérique</option><option value="service">Service</option></select></div>
        <div><label className="label">Usage</label><select className="input" name="mode"><option value="reusable">Réutilisable</option><option value="single">Usage unique</option></select></div>
        <div><label className="label">Limite d’usages</label><input className="input" name="max_uses" type="number" min="1" /></div>
        <div><label className="label">Expire (jours)</label><input className="input" name="days" type="number" min="1" /></div>
        <div><label className="label">Thème à l’ouverture</label><select className="input" name="theme"><option value="auto">Auto (appareil du client)</option><option value="light">Clair</option><option value="dark">Sombre</option></select></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="require_email" defaultChecked /> Email client requis</label><button className="btn md:col-span-2 md:w-fit">Créer le lien</button></form>
      <div className="space-y-3">{links.map((l) => { const s = stats.get(l.id); const st = linkState(l); return (
        <div key={l.id} className="card flex flex-wrap items-center gap-4 text-sm">
          <div className="h-24 w-24 shrink-0 rounded bg-white" dangerouslySetInnerHTML={{ __html: qr.get(l.id) ?? "" }} />
          <div className="min-w-0 flex-1 space-y-1"><div className="flex flex-wrap items-center gap-2"><b>{l.product ?? l.description ?? "Paiement"}</b><span className="font-mono tabular-nums">{money(l.type === "fixed" ? l.amount_minor! : Number(l.unit) * l.quantity, "DZD", lang)}</span>
            <span className={`rounded px-1.5 text-xs ${st === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-zinc-100 text-zinc-600"}`}>{st === "ok" ? "actif" : st}</span></div>
            <a className="block truncate font-mono text-xs text-brand-600" href={`/l/${l.slug}`} target="_blank">{origin}/l/{l.slug}</a>
            <div className="text-xs text-zinc-500">{l.reusable ? "réutilisable" : "usage unique"}{l.max_uses ? ` · max ${l.max_uses}` : ""}{l.expires_at ? ` · expire ${dt(l.expires_at, lang)}` : ""}{l.theme !== "auto" ? ` · thème ${l.theme === "dark" ? "sombre" : "clair"}` : ""}</div></div>
          <div className="grid grid-cols-4 gap-4 text-center text-xs"><div><div className="text-lg font-semibold tabular-nums">{l.views}</div>vues</div><div><div className="text-lg font-semibold tabular-nums">{s?.created ?? 0}</div>checkouts</div><div><div className="text-lg font-semibold tabular-nums">{s?.paid ?? 0}</div>payés</div><div><div className="text-lg font-semibold font-mono tabular-nums">{money(s?.revenue ?? 0, "DZD", lang)}</div>revenu</div></div>
          {l.active && <form action={archiveItem.bind(null, "payment_links", "/dashboard/links", l.id)}><button className="text-xs text-rose-600 underline">Désactiver</button></form>}</div>); })}
        {!links.length && <p className="text-sm text-zinc-500">Aucun lien.</p>}</div>
    </Shell>);
}
