import { notFound } from "next/navigation";
import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
import { getT } from "@/lib/i18n";
import { loadPaymentDetail } from "@/lib/paymentview";
import PaymentDetailView from "@/components/PaymentDetailView";
export default async function AdminPayment({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser("staff", "payments:read"); const { id } = await params; const { t, lang } = await getT();
  const d = await loadPaymentDetail(id, null); if (!d) notFound();
  return <Shell title={t("nav.payments")} nav={adminNav} user={u}><Link className="mb-3 inline-block text-sm text-brand-600" href="/admin/payments">← {t("nav.payments")}</Link><PaymentDetailView d={d} lang={lang} staff /></Shell>;
}
