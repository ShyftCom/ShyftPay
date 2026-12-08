import { headers } from "next/headers";
import { getT } from "@/lib/i18n";
import { pick } from "@/lib/site";
import PayThemeSwitch from "./PayThemeSwitch";
/** Light/dark switch for buyer-facing checkout pages. Order: buyer's own choice, else the link's theme, else the app/device preference.
 *  /pay-theme.js applies it before paint on a full load (CSP nonce); the client component covers in-app navigation. */
export default async function PayTheme({ initial }: { initial?: string | null }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined; const { lang } = await getT();
  const def = initial === "light" || initial === "dark" ? initial : null;
  return (<>
    <script src="/pay-theme.js" nonce={nonce} data-default={def ?? ""} suppressHydrationWarning />
    <PayThemeSwitch initial={def} light={pick({ fr: "Mode clair", en: "Light mode", ar: "الوضع الفاتح" }, lang)} dark={pick({ fr: "Mode sombre", en: "Dark mode", ar: "الوضع الداكن" }, lang)} />
  </>);
}
