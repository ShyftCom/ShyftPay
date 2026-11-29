"use server";
import { redirect } from "next/navigation";
import { q } from "./db";
import { hit } from "./ratelimit";
import { emailTo, absolute } from "./notify";
import { getLang } from "./i18n";
import { requireUser } from "./auth";
import { audit } from "./audit";
import { createHash } from "node:crypto";

/** Always answers the same way (no account/order enumeration); at most 3 requests/hour per email and 20/hour per IP-less global bucket. */
export async function requestOrderLinks(fd: FormData) {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  if (String(fd.get("website") ?? "")) redirect("/customer-login?sent=1"); // honeypot
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const h = createHash("sha256").update(email).digest("hex").slice(0, 32);
    if (await hit(`orderlinks:${h}`, 3, 3600_000) && await hit("orderlinks:all", 200, 3600_000)) {
      const lang = await getLang();
      const rows = await q<{ token: string; org: string; id: string }>("select o.access_token token, g.name org, o.id from payments p join orders o on o.payment_id=p.id join organizations g on g.id=o.org_id where lower(p.customer_email)=$1 order by o.created_at desc limit 5", [email]);
      for (const r of rows) await emailTo({ to: email, template: "order_link", lang, data: { merchant: r.org }, url: absolute(`/track/${r.token}`), dedupeKey: `orderlink:${r.id}:${Math.floor(Date.now() / 3600_000)}` });
    }
  }
  redirect("/customer-login?sent=1");
}

const SEV = ["info", "minor", "major"], ST = ["investigating", "identified", "monitoring", "resolved"];
export async function postIncident(fd: FormData) {
  const u = await requireUser("staff", "site:manage");
  const title = String(fd.get("title") ?? "").trim().slice(0, 140), body = String(fd.get("body") ?? "").trim().slice(0, 2000), sev = String(fd.get("severity"));
  if (title.length < 3 || !SEV.includes(sev)) redirect("/admin/status?m=Titre%20ou%20s%C3%A9v%C3%A9rit%C3%A9%20invalide");
  const r = await q<{ id: string }>("insert into status_incidents(title,body,severity,created_by) values($1,$2,$3,$4) returning id", [title, body || null, sev, u.id]);
  await q("insert into status_updates(incident_id,status,body) values($1,'investigating',$2)", [r[0].id, body || title]);
  await audit({ actorId: u.id, role: u.role, action: "status.incident_opened", resource: "status_incident", resourceId: r[0].id, meta: { severity: sev } });
  redirect("/admin/status");
}
export async function updateIncident(fd: FormData) {
  const u = await requireUser("staff", "site:manage");
  const id = String(fd.get("id")), status = String(fd.get("status")), body = String(fd.get("body") ?? "").trim().slice(0, 2000);
  if (!ST.includes(status) || body.length < 3 || !/^[0-9a-f-]{36}$/.test(id)) redirect("/admin/status?m=Mise%20%C3%A0%20jour%20invalide");
  await q("insert into status_updates(incident_id,status,body) values($1,$2,$3)", [id, status, body]);
  await q("update status_incidents set status=$2, resolved_at=case when $2='resolved' then now() else null end where id=$1", [id, status]);
  await audit({ actorId: u.id, role: u.role, action: "status.incident_updated", resource: "status_incident", resourceId: id, meta: { status } });
  redirect("/admin/status");
}
