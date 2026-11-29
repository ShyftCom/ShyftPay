"use client";
import { useActionState, type ReactNode } from "react";
import type { SecretState } from "@/app/dev-actions";
/** Wraps a server action; shows the returned secret once (it is never stored in plaintext or readable again). */
export default function SecretForm({ action, children, className }: { action: (p: SecretState, fd: FormData) => Promise<SecretState>; children: ReactNode; className?: string }) {
  const [s, act, pending] = useActionState<SecretState, FormData>(action, null);
  return (
    <form action={act} className={className}>
      {s?.error && <p className="mb-2 rounded bg-rose-50 p-2 text-sm text-rose-700">{s.error}</p>}
      {s?.secret && <div className="mb-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm"><div className="font-medium">{s.label} — copiez-la maintenant, elle ne sera plus affichée.</div><code className="mt-1 block break-all rounded bg-white p-2 font-mono text-xs select-all">{s.secret}</code></div>}
      <fieldset disabled={pending} className="contents">{children}</fieldset>
    </form>);
}
