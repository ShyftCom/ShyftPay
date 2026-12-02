"use client";
import { useRef, useState } from "react";
import { BrandMark } from "./CardBrand";
type Scheme = "cib" | "visa" | "mastercard";
export type CardFormLabels = { email: string; method: string; cardInfo: string; number: string; expiry: string; cvc: string; name: string; country: string; postal: string; pay: string; secure: string; invalid: string; sandbox: string; testCards: string; email_ph: string };
const group = (v: string) => v.replace(/\D/g, "").slice(0, 19).replace(/(.{4})/g, "$1 ").trim();
const luhn = (p: string) => { if (!/^\d{12,19}$/.test(p)) return false; let s = 0, a = false; for (let i = p.length - 1; i >= 0; i--) { let d = +p[i]; if (a) { d *= 2; if (d > 9) d -= 9; } s += d; a = !a; } return s % 10 === 0; };
const detect = (p: string): Scheme | null => /^4/.test(p) ? "visa" : /^(5[1-5]|2(2[2-9]\d|[3-6]\d\d|7[01]\d|720))/.test(p) ? "mastercard" : null;
const TESTS: [string, string, Scheme][] = [["4242 4242 4242 4242", "Visa ✓", "visa"], ["5555 5555 5555 4444", "Mastercard ✓", "mastercard"], ["6280 0000 0000 0008", "CIB ✓", "cib"], ["4000 0000 0000 0002", "Visa ✗", "visa"], ["4000 0025 0000 3155", "3-D Secure", "visa"]];
/** Stripe-style card form. Numbers live only in the inputs (uncontrolled; React state keeps just the detected brand), are never written to storage, and are submitted once by POST to a server action. */
export default function CardForm({ action, l, amount, error, email, countries }: { action: (fd: FormData) => void | Promise<void>; l: CardFormLabels; amount: string; error?: string; email?: string; countries: [string, string][] }) {
  const [scheme, setScheme] = useState<Scheme>("cib"); const [brand, setBrand] = useState<Scheme | null>(null); const [bad, setBad] = useState(""); const form = useRef<HTMLFormElement>(null);
  const num = () => form.current!.elements.namedItem("pan") as HTMLInputElement;
  const onNum = (e: React.ChangeEvent<HTMLInputElement>) => { e.target.value = group(e.target.value); const d = detect(e.target.value.replace(/\s/g, "")); setBrand(d); if (d) setScheme(d); };
  const onExp = (e: React.ChangeEvent<HTMLInputElement>) => { let v = e.target.value.replace(/\D/g, "").slice(0, 4); if (v.length >= 3) v = `${v.slice(0, 2)} / ${v.slice(2)}`; else if (v.length === 2 && e.nativeEvent instanceof InputEvent && e.nativeEvent.inputType !== "deleteContentBackward") v += " / "; e.target.value = v; };
  const fill = (n: string, s: Scheme) => { const f = form.current!; num().value = n; setBrand(detect(n.replace(/\s/g, ""))); setScheme(s); (f.elements.namedItem("exp") as HTMLInputElement).value = "12 / 34"; (f.elements.namedItem("cvc") as HTMLInputElement).value = "123"; (f.elements.namedItem("name") as HTMLInputElement).value ||= "Test Client"; };
  const submit = (e: React.FormEvent) => { setBad(""); if (!luhn(num().value.replace(/\s/g, ""))) { e.preventDefault(); setBad(l.invalid); } };
  const shown = brand ?? (scheme === "cib" ? "cib" : null);
  return (
    <form ref={form} action={action} onSubmit={submit} autoComplete="on" className="space-y-5">
      {(error || bad) && <p role="alert" className="rounded bg-rose-50 p-3 text-sm text-rose-700">{bad || error}</p>}
      <div><label className="label" htmlFor="ck-email">{l.email}</label><input id="ck-email" className="input" name="email" type="email" required autoComplete="email" defaultValue={email} placeholder={l.email_ph} /></div>
      <fieldset><legend className="label">{l.method}</legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup">{(["cib", "visa", "mastercard"] as Scheme[]).map((s) => (
          <label key={s} className={`flex cursor-pointer items-center justify-center gap-2 rounded-md border p-2 text-sm ${scheme === s ? "border-brand-600 ring-2 ring-brand-600/30" : "border-zinc-300"}`}><input type="radio" name="scheme" value={s} checked={scheme === s} onChange={() => setScheme(s)} className="sr-only" /><BrandMark brand={s} size={20} /><span className="hidden sm:inline">{s === "cib" ? "CIB" : s === "visa" ? "Visa" : "Mastercard"}</span></label>))}</div></fieldset>
      <div><label className="label" htmlFor="ck-pan">{l.cardInfo}</label>
        <div className="overflow-hidden rounded-md border border-zinc-300 focus-within:ring-2 focus-within:ring-brand-600/40">
          <div className="relative"><input id="ck-pan" name="pan" className="w-full bg-transparent p-3 pr-14 font-mono tabular-nums outline-none" inputMode="numeric" autoComplete="cc-number" placeholder={l.number} required minLength={12} maxLength={23} onChange={onNum} aria-label={l.number} /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><BrandMark brand={shown} size={22} /></span></div>
          <div className="grid grid-cols-2 border-t border-zinc-300"><input name="exp" className="border-r border-zinc-300 bg-transparent p-3 font-mono tabular-nums outline-none" inputMode="numeric" autoComplete="cc-exp" placeholder={l.expiry} required maxLength={7} onChange={onExp} aria-label={l.expiry} /><input name="cvc" className="bg-transparent p-3 font-mono tabular-nums outline-none" inputMode="numeric" autoComplete="cc-csc" placeholder={l.cvc} required minLength={3} maxLength={3} pattern="\d{3}" aria-label={l.cvc} /></div></div></div>
      <div><label className="label" htmlFor="ck-name">{l.name}</label><input id="ck-name" className="input" name="name" required minLength={2} maxLength={80} autoComplete="cc-name" /></div>
      <div className="grid grid-cols-2 gap-3"><div><label className="label" htmlFor="ck-country">{l.country}</label><select id="ck-country" className="input" name="country" defaultValue="DZ" autoComplete="country">{countries.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div><div><label className="label" htmlFor="ck-postal">{l.postal}</label><input id="ck-postal" className="input" name="postal" maxLength={12} autoComplete="postal-code" /></div></div>
      <button className="btn w-full !py-3 text-base">{l.pay} {amount}</button>
      <p className="flex items-start gap-2 text-xs text-zinc-500"><span aria-hidden>🔒</span><span>{l.secure}</span></p>
      <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-900"><b>Sandbox.</b> {l.sandbox}<div className="mt-2 flex flex-wrap gap-1">{TESTS.map(([n, t, s]) => <button type="button" key={n} onClick={() => fill(n, s)} className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[11px] hover:bg-amber-100" aria-label={`${l.testCards} ${t}`}>{t}</button>)}</div></div>
    </form>);
}
