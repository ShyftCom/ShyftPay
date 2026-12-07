import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { derive } from "./crypto";

/** Pseudonymous network/device signals for risk scoring. Raw IP and user-agent never leave this function: only keyed hashes and a country code. */
export type NetContext = { ipHash: string | null; netHash: string | null; deviceHash: string | null; ipCountry: string | null };
export const ATTEMPT_RETENTION_DAYS = 90;

const h = (kind: string, v: string) => createHmac("sha256", derive("risk-net")).update(`${kind}:${v}`).digest("hex").slice(0, 32);
function groups(ip: string) { // full 8-group form of a valid IPv6 address
  const [a, b] = ip.split("::"); const l = a ? a.split(":") : [], r = b ? b.split(":") : [];
  return (b === undefined ? l : [...l, ...Array(8 - l.length - r.length).fill("0"), ...r]).map((g) => parseInt(g, 16).toString(16));
}
/** Canonical address and its network prefix (IPv4 /24, IPv6 /48). */
export function parseIp(raw: string): { ip: string; net: string } | null {
  let ip = raw.trim().toLowerCase().split("%")[0];
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (mapped) ip = mapped[1];
  if (isIP(ip) === 4) return { ip, net: ip.split(".").slice(0, 3).join(".") };
  if (isIP(ip) !== 6 || ip.includes(".")) return null;
  const g = groups(ip); return { ip: g.join(":"), net: g.slice(0, 3).join(":") };
}
/** Proxy headers are only trustworthy behind a platform that overwrites them (see docs/DEPLOYMENT.md). */
export const clientIp = (headers: Pick<Headers, "get">) => headers.get("x-real-ip")?.trim() || (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "local";
export function netContext(headers: Pick<Headers, "get">): NetContext {
  const p = parseIp(clientIp(headers)); const ua = headers.get("user-agent")?.slice(0, 400);
  const cc = process.env.VERCEL ? headers.get("x-vercel-ip-country") : null; // set by the platform; spoofable anywhere else
  return { ipHash: p ? h("ip", p.ip) : null, netHash: p ? h("net", p.net) : null,
    deviceHash: ua && p ? h("dev", `${ua}|${headers.get("accept-language")?.slice(0, 100) ?? ""}`) : null,
    ipCountry: cc && /^[A-Z]{2}$/.test(cc) ? cc : null };
}
