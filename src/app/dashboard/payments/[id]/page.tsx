import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { merchantNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import { loadPaymentDetail } from "@/lib/paymentview";
import PaymentDetailView from "@/components/PaymentDetailView";
export default async function PaymentPage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("merchant", "payments:read"); const { id } = await params; const { t, lang } = await getT();
  const d = await loadPaymentDetail(id, u.org_id); if (!d) notFound();
  return <Shell title={t("nav.payments")} nav={merchantNav} user={u}><Link className="mb-3 inline-block text-sm text-brand-600" href="/dashboard/payments">← {t("nav.payments")}</Link><PaymentDetailView d={d} lang={lang} /></Shell>;
}
