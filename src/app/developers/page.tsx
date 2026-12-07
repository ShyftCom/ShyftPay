import Link from "next/link";
import SiteLayout from "@/components/SiteLayout";
import { EVENT_TYPES, BACKOFF_SECONDS, MAX_ATTEMPTS } from "@/lib/webhooks";
const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-lg bg-zinc-900 p-4 text-xs text-zinc-100">{children}</pre>;
export default function Docs() {
  return (
    <SiteLayout><div className="mx-auto max-w-3xl space-y-8 p-6 text-sm leading-relaxed">
      <header className="flex items-center justify-between"><h1 className="text-2xl font-bold">ShyftPay API</h1><Link className="btn-ghost" href="/dashboard/developers">Console développeur</Link></header>
      <p className="rounded bg-amber-50 p-3 text-amber-800">Sandbox uniquement : aucune opération bancaire réelle. Montants en unités mineures (centimes DZD). Spécification : <a className="underline" href="/api/v1/openapi.json">openapi.json</a>.</p>
      <section><h2 className="mb-2 text-lg font-semibold">Authentification</h2><p>Envoyez <code>Authorization: Bearer sk_test_…</code>. Les clés sont affichées une seule fois ; seul leur hash est stocké. Clés restreintes : scopes <code>payments:read</code>, <code>payments:write</code>, <code>refunds:write</code>. Limite : 120 requêtes/min/clé.</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">Créer un paiement</h2>
        <Code>{`curl -X POST $HOST/api/v1/payments \\
  -H "Authorization: Bearer $SK" -H "Idempotency-Key: order-1042" \\
  -H "Content-Type: application/json" \\
  -d '{"amount": 250000, "description": "Commande #1042", "category": "physical"}'`}</Code>
        <p className="mt-2">La réponse contient <code>checkout_url</code> vers lequel rediriger le client. Rejouer la même <code>Idempotency-Key</code> renvoie le même paiement (409 si les paramètres diffèrent). Le statut final n’est jamais déduit de la redirection navigateur : utilisez les webhooks ou <code>GET /payments/:id</code>.</p></section>
      <p className="rounded bg-sky-50 p-3 text-sky-900">Intégration plus rapide : <Link className="underline" href="/developers/sdk">SDK Node + champs carte hébergés (iframe)</Link>.</p>
      <section><h2 className="mb-2 text-lg font-semibold">Rembourser</h2><Code>{`curl -X POST $HOST/api/v1/payments/$ID/refunds \\
  -H "Authorization: Bearer $SK" -H "Idempotency-Key: refund-1042-a" \\
  -d '{"amount": 50000, "reason": "retour partiel"}'`}</Code><p className="mt-2"><code>Idempotency-Key</code> obligatoire. Le total remboursé ne peut pas dépasser le montant capturé.</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">Webhooks</h2>
        <p>Événements : {EVENT_TYPES.map((e) => <code key={e} className="mr-1">{e}</code>)}</p>
        <p className="mt-2">Chaque requête porte <code>ShyftPay-Signature: t=&lt;unix&gt;,v1=&lt;hmac&gt;</code> (HMAC-SHA256 de <code>{"`${t}.${corps brut}`"}</code> avec votre secret <code>whsec_…</code>). Pendant 24 h après une rotation, deux signatures <code>v1</code> sont envoyées. Rejetez si |now − t| &gt; 300 s et dédupliquez par <code>id</code> d’événement (livraison « au moins une fois »).</p>
        <Code>{`import { createHmac, timingSafeEqual } from "node:crypto";
export function verify(header, rawBody, secret, tol = 300) {
  const p = header.split(",").map((x) => x.split("="));
  const t = Number(p.find(([k]) => k === "t")?.[1]);
  if (!Number.isFinite(t) || Math.abs(Date.now() / 1000 - t) > tol) return false;
  const exp = Buffer.from(createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex"));
  return p.filter(([k]) => k === "v1").some(([, v]) => { const g = Buffer.from(v); return g.length === exp.length && timingSafeEqual(g, exp); });
}`}</Code>
        <p className="mt-2">Répondez 2xx rapidement. Sinon : nouvelles tentatives avec backoff exponentiel ({BACKOFF_SECONDS.map((s) => (s >= 3600 ? `${s / 3600} h` : s >= 60 ? `${s / 60} min` : `${s} s`)).join(" → ")}), puis dead-letter après {MAX_ATTEMPTS} tentatives (rejouable depuis la console). Les redirections ne sont pas suivies ; les URL doivent être HTTPS et ne pas viser d’adresses privées.</p></section>
    </div></SiteLayout>);
}
