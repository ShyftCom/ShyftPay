"use client";
import { useActionState } from "react";
import Link from "next/link";
import { confirmEnroll, type MfaState } from "@/app/actions";
export default function SetupForm({ L }: { L: Record<string, string> }) {
  const [s, act, pending] = useActionState<MfaState, FormData>(confirmEnroll, null);
  if (s?.codes) return (
    <div className="card space-y-3"><h2 className="font-medium">{L.codes}</h2><p className="text-sm text-amber-700">{L.warn}</p>
      <div className="grid grid-cols-2 gap-2 font-mono text-sm">{s.codes.map((c) => <div key={c} className="rounded bg-zinc-50 p-2">{c}</div>)}</div>
      <Link className="btn" href="/security">{L.done}</Link></div>);
  return (
    <form action={act} className="card space-y-3">{s?.error && <p className="rounded bg-rose-50 p-2 text-sm text-rose-700">{s.error}</p>}
      <input className="input tracking-widest" name="code" required inputMode="numeric" pattern="\d{6}" maxLength={6} autoComplete="one-time-code" placeholder="123456" />
      <button className="btn" disabled={pending}>{L.confirm}</button></form>);
}
