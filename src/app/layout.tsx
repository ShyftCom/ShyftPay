import "material-symbols/outlined.css";
import "./globals.css";
import type { ReactNode } from "react";
import { Inter, Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import { getLang } from "@/lib/i18n";
export const metadata = { title: "ShyftPay — Pay securely. Buy confidently.", description: "Plateforme d’orchestration de paiement avec protection acheteur (sandbox)." };
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const jbmono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jbmono", display: "swap" });
// Runs before paint: saved choice ("light"|"dark"), else system preference. Avoids theme flash.
const themeInit = `try{var t=localStorage.getItem("shyftpay-theme");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="light"}`;
export default async function Root({ children }: { children: ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className={`${inter.variable} ${jakarta.variable} ${jbmono.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeInit }} /></head>
      <body>{children}</body>
    </html>);
}
