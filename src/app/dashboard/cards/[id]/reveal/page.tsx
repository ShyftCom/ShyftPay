import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
/** Shows the issuer-hosted component in a frame: ShyftPay's page never receives the card number or CVV. */
export default async function Reveal({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const u = await requireUser("merchant", "cards:manage"); const { id } = await params; const { t } = await searchParams; if (!t || !/^[0-9a-f]{48}$/.test(t)) notFound();
  return <Shell title="Détails de la carte" nav={merchantNav} user={u}><div className="max-w-md space-y-3"><iframe title="Détails de carte (émetteur)" sandbox="allow-same-origin" src={`/api/sandbox-issuer/reveal/${t}`} className="h-72 w-full rounded-xl border bg-white" /><p className="text-xs text-zinc-500">Ce lien fonctionne une seule fois et expire après 60 secondes. Rechargez la page : les détails ne seront plus affichés.</p><Link className="text-sm text-brand-600" href={`/dashboard/cards/${id}`}>← Retour</Link></div></Shell>;
}
