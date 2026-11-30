"use client";
import { useState } from "react";
import { startAuthentication, startRegistration, browserSupportsWebAuthn } from "@simplewebauthn/browser";
const post = (url: string, body?: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : "{}", credentials: "same-origin" });
type L = { login: string; add: string; unsupported: string; failed: string; stepup: string; defaultName: string };
export function PasskeyLogin({ l }: { l: L }) {
  const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  async function go() {
    setMsg(""); if (!browserSupportsWebAuthn()) return setMsg(l.unsupported); setBusy(true);
    try {
      const o = await post("/api/webauthn/login/options"); if (!o.ok) throw new Error();
      const response = await startAuthentication({ optionsJSON: await o.json() });
      const v = await post("/api/webauthn/login/verify", { response }); const j = await v.json(); if (!v.ok || !j.ok) throw new Error();
      window.location.assign(j.redirect);
    } catch { setMsg(l.failed); setBusy(false); }
  }
  return <div className="space-y-1"><button type="button" onClick={go} disabled={busy} className="btn-ghost w-full">{l.login}</button>{msg && <p role="alert" className="text-xs text-rose-600">{msg}</p>}</div>;
}
export function PasskeyAdd({ l }: { l: L }) {
  const [msg, setMsg] = useState(""), [busy, setBusy] = useState(false);
  async function go() {
    setMsg(""); if (!browserSupportsWebAuthn()) return setMsg(l.unsupported); setBusy(true);
    try {
      const o = await post("/api/webauthn/register/options"); if (o.status === 403) { setMsg(l.stepup); window.location.assign("/security/stepup?next=/security"); return; } if (!o.ok) throw new Error();
      const response = await startRegistration({ optionsJSON: await o.json() });
      const v = await post("/api/webauthn/register/verify", { response, name: l.defaultName }); if (!v.ok) throw new Error();
      window.location.reload();
    } catch { setMsg(l.failed); setBusy(false); }
  }
  return <div className="space-y-1"><button type="button" onClick={go} disabled={busy} className="btn">{l.add}</button>{msg && <p role="alert" className="text-xs text-rose-600">{msg}</p>}</div>;
}
