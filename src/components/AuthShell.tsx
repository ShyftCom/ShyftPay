import Link from "next/link";
import type { ReactNode } from "react";
import Logo from "@/components/Logo";
import { LangSwitch } from "@/components/ui";
import ThemeToggle from "@/components/ThemeToggle";
import { getT } from "@/lib/i18n";

/** Stripe-style auth page: pale backdrop, logo on top, centred 400px column, Google button, divider, footer link. */
export default async function AuthShell({ title, error, children, footer, social = true, notice }: { title: string; error?: string; children: ReactNode; footer: ReactNode; social?: boolean; notice?: string }) {
  const { t } = await getT();
  return (
    <div className="auth-page min-h-screen flex flex-col">
      <header className="flex items-center justify-between px-6 py-5"><Link href="/" aria-label="ShyftPay"><Logo className="h-7 w-auto" /></Link><div className="flex items-center gap-3"><LangSwitch /><ThemeToggle /></div></header>
      <main className="flex-1 flex items-start justify-center px-4 pt-8 pb-16">
        <div className="auth-card w-full max-w-[400px]">
          <h1 className="auth-title">{title}</h1>
          {error && <p role="alert" className="auth-error">{error}</p>}
          {notice && <p role="status" className="auth-notice">{notice}</p>}
          {social && (<>
          <button type="button" disabled title={t("auth.google_soon")} className="auth-google"><svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>{t("auth.google")}</button>
          <div className="auth-or"><span>{t("auth.or")}</span></div>
          </>)}

          {children}
          <div className="auth-foot">{footer}</div>
          {social && <p className="auth-terms">{t("auth.terms")}</p>}
        </div>
      </main>
    </div>);
}
