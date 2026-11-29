import { getUser } from "@/lib/auth";
import { consumeReveal } from "@/lib/cards";
import { sandboxCardDetails } from "@/lib/card-provider";
import { audit } from "@/lib/audit";
export const dynamic = "force-dynamic";
/**
 * SANDBOX "issuer-hosted" card details. In production this would be the issuer's own component: the full number and CVV are
 * generated here on demand and are never stored, logged, put in a token or sent to ShyftPay's front-end state.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { token } = await ctx.params; const u = await getUser(); if (!u || !/^[0-9a-f]{48}$/.test(token)) return new Response("Not found", { status: 404 });
  const r = await consumeReveal(token); if (!r || r.user_id !== u.id) return new Response("Lien expiré ou déjà utilisé", { status: 410, headers: { "cache-control": "no-store" } });
  const d = sandboxCardDetails(r.provider_card_id); await audit({ actorId: u.id, role: u.role, action: "card.revealed", resource: "card", resourceId: r.card_id });
  const html = `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;margin:0;padding:16px;background:#fff"><div style="border:2px dashed #d97706;border-radius:12px;padding:16px;max-width:380px;background:linear-gradient(135deg,#4c1d95,#7c3aed);color:#fff"><div style="font-size:11px;letter-spacing:.1em;background:#f59e0b;color:#000;display:inline-block;padding:2px 6px;border-radius:4px;font-weight:700">CARTE DE TEST — SANDBOX</div><div style="font-size:22px;letter-spacing:.12em;margin:18px 0;font-variant-numeric:tabular-nums">${d.pan.replace(/(\d{4})(?=\d)/g, "$1 ")}</div><div style="display:flex;justify-content:space-between;font-size:14px"><span>${String(r.exp_month).padStart(2, "0")}/${String(r.exp_year).slice(-2)}</span><span>CVV ${d.cvv}</span></div><div style="margin-top:10px;font-size:13px;opacity:.9">${r.cardholder_name.replace(/[<>&"]/g, "")}</div></div><p style="font-size:12px;color:#71717a">Affichage unique, valable 60 s. Ne communiquez jamais ces informations. Cette carte ne fonctionne nulle part.</p>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
}
