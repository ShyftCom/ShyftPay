import Link from "next/link";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { dt } from "@/lib/format";
import { getT } from "@/lib/i18n";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import SecretForm from "@/components/SecretForm";
import { SCOPES } from "@/lib/apikeys";
import { EVENT_TYPES } from "@/lib/webhooks";
import { createKey, rollKey, revokeKey, addEndpoint, rotateSecret, toggleEndpoint, testEndpoint, retryDelivery } from "../../dev-actions";

export default async function Developers() {
  const u = await requireUser("merchant", "developers:manage"); const { t, lang } = await getT();
  const keys = await q<{ id: string; name: string; kind: string; scopes: string[]; prefix: string; expires_at: string | null; revoked_at: string | null; last_used_at: string | null; created_at: string }>("select id,name,kind,scopes,prefix,expires_at,revoked_at,last_used_at,created_at from api_keys where org_id=$1 order by created_at desc limit 50", [u.org_id]);
  const eps = await q<{ id: string; url: string; events: string[]; enabled: boolean; prev_expires_at: string | null }>("select id,url,events,enabled,prev_expires_at from webhook_endpoints where org_id=$1 order by created_at desc", [u.org_id]);
  const dels = await q<{ id: string; type: string; url: string; status: string; attempts: number; response_code: number | null; error: string | null; next_attempt_at: string; created_at: string }>(
    "select d.id,e.type,w.url,d.status,d.attempts,d.response_code,d.error,d.next_attempt_at,d.created_at from webhook_deliveries d join webhook_events e on e.id=d.event_id join webhook_endpoints w on w.id=d.endpoint_id where e.org_id=$1 order by d.created_at desc limit 25", [u.org_id]);
  const reqs = await q<{ method: string; path: string; status: number; created_at: string }>("select method,path,status,created_at from api_requests where org_id=$1 order by id desc limit 15", [u.org_id]);
  const live = (k: { revoked_at: string | null; expires_at: string | null }) => !k.revoked_at && (!k.expires_at || new Date(k.expires_at) > new Date());
  return (
    <Shell title={t("nav.developers")} nav={merchantNav} user={u}>
      <p className="mb-4 text-sm text-zinc-600">Clés <b>sandbox</b> uniquement (<code>sk_test_</code>) — les clés live restent verrouillées. <Link className="text-brand-600" href="/developers">Documentation →</Link> · <a className="text-brand-600" href="/api/v1/openapi.json">OpenAPI</a></p>

      <section className="card mb-6 space-y-4"><h2 className="font-medium">Clés API</h2>
        <SecretForm action={createKey} className="grid items-end gap-3 md:grid-cols-6">
          <div className="md:col-span-2"><label className="label">Nom</label><input className="input" name="name" required minLength={2} maxLength={60} /></div>
          <div><label className="label">Type</label><select className="input" name="kind"><option value="secret">Secrète (tous scopes)</option><option value="restricted">Restreinte</option></select></div>
          <div><label className="label">Expire (jours)</label><input className="input" name="days" type="number" min="1" max="365" placeholder="jamais" /></div>
          <div className="md:col-span-2 flex flex-wrap gap-3 text-xs">{SCOPES.map((s) => <label key={s} className="flex items-center gap-1"><input type="checkbox" name="scopes" value={s} />{s}</label>)}</div>
          <button className="btn md:col-span-6 md:w-fit">Créer la clé</button>
        </SecretForm>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-zinc-500"><tr><th className="py-2">Nom</th><th>Clé</th><th>Scopes</th><th>Dernier usage</th><th>État</th><th></th></tr></thead>
          <tbody>{keys.map((k) => <tr key={k.id} className="border-t align-top"><td className="py-2">{k.name}</td><td className="font-mono text-xs">{k.prefix}</td><td className="text-xs">{k.scopes.join(", ")}</td><td className="text-xs">{k.last_used_at ? dt(k.last_used_at, lang) : "—"}</td>
            <td className="text-xs">{k.revoked_at ? "révoquée" : live(k) ? "active" : "expirée"}{k.expires_at && live(k) && <div className="text-zinc-500">expire {dt(k.expires_at, lang)}</div>}</td>
            <td className="space-y-1 py-2">{live(k) && <><SecretForm action={rollKey.bind(null, k.id)}><button className="btn-ghost !px-2 !py-1 text-xs">Roller</button></SecretForm><form action={revokeKey.bind(null, k.id)}><button className="text-xs text-rose-600 underline">Révoquer</button></form></>}</td></tr>)}</tbody></table>
          {!keys.length && <p className="py-3 text-sm text-zinc-500">Aucune clé.</p>}</div></section>

      <section className="card mb-6 space-y-4"><h2 className="font-medium">Endpoints webhook</h2>
        <SecretForm action={addEndpoint} className="space-y-3">
          <div><label className="label">URL (HTTPS ; adresses privées bloquées)</label><input className="input" name="url" required placeholder="https://example.com/webhooks/shyftpay" /><p className="mt-1 text-xs text-zinc-500">Test local : <code>http://localhost:3000/api/sandbox/webhook-sink</code> (dev uniquement)</p></div>
          <div className="flex flex-wrap gap-3 text-xs">{EVENT_TYPES.map((e) => <label key={e} className="flex items-center gap-1"><input type="checkbox" name="events" value={e} />{e}</label>)}<span className="text-zinc-500">(aucun coché = tous)</span></div>
          <button className="btn">Ajouter</button></SecretForm>
        {eps.map((e) => <div key={e.id} className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm"><span className="font-mono text-xs break-all">{e.url}</span><span className={e.enabled ? "text-emerald-700" : "text-zinc-500"}>{e.enabled ? "actif" : "désactivé"}</span><span className="text-xs text-zinc-500">{e.events.join(", ")}</span>
          <span className="ml-auto flex gap-2"><form action={testEndpoint.bind(null, e.id)}><button className="btn-ghost !px-2 !py-1 text-xs">Envoyer un test</button></form><SecretForm action={rotateSecret.bind(null, e.id)}><button className="btn-ghost !px-2 !py-1 text-xs">Rotation du secret</button></SecretForm><form action={toggleEndpoint.bind(null, e.id)}><button className="btn-ghost !px-2 !py-1 text-xs">{e.enabled ? "Désactiver" : "Activer"}</button></form></span></div>)}
      </section>

      <section className="card mb-6"><h2 className="mb-3 font-medium">Livraisons webhook</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-zinc-500"><tr><th className="py-2">Date</th><th>Événement</th><th>Statut</th><th>Tentatives</th><th>Réponse</th><th></th></tr></thead>
          <tbody>{dels.map((d) => <tr key={d.id} className="border-t"><td className="py-2 text-xs">{dt(d.created_at, lang)}</td><td>{d.type}</td>
            <td className={d.status === "succeeded" ? "text-emerald-700" : d.status === "dead" ? "text-rose-700" : "text-amber-700"}>{d.status === "dead" ? "dead-letter" : d.status}{d.status === "pending" && d.attempts > 0 && <div className="text-xs text-zinc-500">retry {dt(d.next_attempt_at, lang)}</div>}</td>
            <td>{d.attempts}</td><td className="text-xs">{d.response_code ?? d.error ?? "—"}</td><td>{d.status !== "succeeded" && <form action={retryDelivery.bind(null, d.id)}><button className="text-xs text-brand-600 underline">Rejouer</button></form>}</td></tr>)}</tbody></table>
          {!dels.length && <p className="py-3 text-sm text-zinc-500">Aucune livraison.</p>}</div></section>

      <section className="card"><h2 className="mb-3 font-medium">Requêtes API récentes</h2>
        <table className="w-full text-sm"><tbody>{reqs.map((r, i) => <tr key={i} className="border-t"><td className="py-1 text-xs">{dt(r.created_at, lang)}</td><td className="font-mono text-xs">{r.method} {r.path}</td><td className={r.status < 400 ? "text-emerald-700" : "text-rose-700"}>{r.status}</td></tr>)}</tbody></table>
        {!reqs.length && <p className="text-sm text-zinc-500">Aucune requête.</p>}</section>
    </Shell>);
}
