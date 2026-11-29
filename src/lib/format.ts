const loc = (l?: string) => (l === "ar" ? "ar-DZ" : l === "en" ? "en-GB" : "fr-DZ");
export const money = (minor: number | string, cur = "DZD", lang?: string) =>
  new Intl.NumberFormat(loc(lang), { style: "currency", currency: cur }).format(Number(minor) / 100);
export const dt = (d: string | Date, lang?: string) => new Intl.DateTimeFormat(loc(lang), { dateStyle: "medium", timeStyle: "short" }).format(new Date(d));
