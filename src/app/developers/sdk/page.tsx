import Link from "next/link";
import SiteLayout from "@/components/SiteLayout";
const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-lg bg-zinc-900 p-4 text-xs text-zinc-100">{children}</pre>;
export default function SdkDocs() {
  return (
    <SiteLayout><div className="mx-auto max-w-3xl space-y-8 p-6 text-sm leading-relaxed">
      <header className="flex items-center justify-between"><h1 className="text-2xl font-bold">SDK ShyftPay</h1><Link className="btn-ghost" href="/developers">API REST</Link></header>
      <p className="rounded bg-amber-50 p-3 text-amber-800">Sandbox uniquement : cartes de test, aucun argent réel. Les champs carte sont affichés dans une iframe hébergée par ShyftPay : votre page ne voit jamais le numéro de carte.</p>
      <section><h2 className="mb-2 text-lg font-semibold">1. Créer le paiement (serveur)</h2>
        <Code>{`import ShyftPay from "shyftpay-node";            // sdk/node dans le dépôt
const shyftpay = new ShyftPay(process.env.SHYFTPAY_SECRET_KEY, { baseUrl: "https://VOTRE-HOTE" });

const payment = await shyftpay.payments.create({
  amount: 250000,                // centimes DZD
  description: "Commande #1042",
  customer_email: "client@example.com",
});
// envoyez payment.id à votre page`}</Code>
        <p className="mt-2">La clé secrète reste côté serveur. Une <code>Idempotency-Key</code> est générée automatiquement (ou passez la vôtre : <code>{"payments.create(p, { idempotencyKey })"}</code>). Les requêtes sûres sont rejouées en cas d&apos;erreur réseau, 429 ou 5xx.</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">2. Afficher les champs carte (navigateur)</h2>
        <p className="mb-2 rounded bg-amber-50 p-3 text-amber-900">Prérequis : enregistrez le domaine de votre site dans <Link className="underline" href="/dashboard/embed">Tableau de bord → Champs carte intégrés</Link> (MFA requis). Seuls les domaines enregistrés peuvent encadrer le formulaire ; sinon le navigateur le bloque.</p>
        <Code>{`<script src="https://VOTRE-HOTE/sdk/shyftpay.js"></script>
<div id="pay"></div>
<script>
  const sp = ShyftPay();                       // origine = hôte du script
  sp.mountCheckout({
    paymentId: "PAYMENT_ID", container: "#pay", theme: "auto",
    onSuccess: () => { location.href = "/merci"; },
    onFailure: () => { /* afficher un message, le client peut réessayer */ },
  });
</script>

<!-- ou, sans JavaScript : -->
<div data-shyftpay-payment="PAYMENT_ID" data-theme="auto"></div>`}</Code>
        <ul className="mt-2 list-disc space-y-1 pl-5"><li><code>onSuccess</code> / <code>onFailure</code> / <code>onReady</code> / <code>onRequiresAction</code> (3-D Secure : par défaut, redirection vers la page de paiement hébergée).</li>
          <li><code>sp.redirectToCheckout(id)</code> : alternative sans iframe.</li><li>L&apos;iframe se redimensionne seule ; <code>destroy()</code> la retire.</li></ul>
        <p className="mt-2 rounded bg-sky-50 p-3 text-sky-900"><b>Confirmez toujours côté serveur.</b> Le navigateur peut être falsifié : vérifiez <code>payments.retrieve(id).status === &quot;succeeded&quot;</code> ou attendez le webhook <code>payment.succeeded</code> avant de livrer.</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">3. Vérifier les webhooks</h2>
        <Code>{`import ShyftPay from "shyftpay-node";
// corps BRUT (pas de JSON.parse avant)
const event = ShyftPay.constructEvent(rawBody, req.headers["shyftpay-signature"], process.env.WEBHOOK_SECRET);
if (event.type === "payment.succeeded") { /* … */ }`}</Code>
        <p className="mt-2">Lève une erreur si la signature ne correspond pas ou si l&apos;horodatage dépasse 5 minutes. Fonctionne pendant la rotation des secrets (plusieurs <code>v1=</code>).</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">Sécurité de l&apos;intégration</h2>
        <ul className="list-disc space-y-1 pl-5"><li>Le script ne lit ni n&apos;envoie de données de carte ; il reçoit uniquement des statuts via <code>postMessage</code>, filtrés par origine et par iframe.</li>
          <li>Les cartes ne sont jamais enregistrées depuis l&apos;iframe (pas de cookies tiers).</li><li>Le paiement doit être créé avec votre clé secrète : un identifiant de paiement seul ne permet rien d&apos;autre que de le payer.</li></ul></section>
    </div></SiteLayout>);
}
