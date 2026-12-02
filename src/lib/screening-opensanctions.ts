import type { Match, ScreeningProvider } from "./screening";
/**
 * OpenSanctions "match" API adapter (https://api.opensanctions.org, yente-compatible POST /match/{dataset}).
 * UNVERIFIED AGAINST THE LIVE SERVICE: written from the public API contract and covered by fixture tests only.
 * PRIVACY: this sends the screened person/business NAMES to a third party — enable only with a data-processing basis and update the privacy policy.
 * Commercial use of OpenSanctions data requires a licence; a screening result is decision SUPPORT: a human still resolves every potential match (existing KYB workflow).
 */
type Fetch = typeof fetch;
export function makeOpenSanctions(o: { apiKey: string; baseUrl?: string; dataset?: string; threshold?: number; timeoutMs?: number; fetch?: Fetch }): ScreeningProvider {
  const base = (o.baseUrl ?? "https://api.opensanctions.org").replace(/\/$/, ""), dataset = (o.dataset ?? "default").replace(/[^a-z0-9_-]/gi, ""), threshold = o.threshold ?? 0.7, f = o.fetch ?? fetch;
  return {
    name: "opensanctions", sandbox: false,
    async screen(name: string) {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), o.timeoutMs ?? 10_000);
      try {
        const res = await f(`${base}/match/${dataset}?algorithm=best&threshold=${threshold}&limit=5`, { method: "POST", signal: ctl.signal, headers: { "content-type": "application/json", authorization: `ApiKey ${o.apiKey}` }, body: JSON.stringify({ queries: { q1: { schema: "LegalEntity", properties: { name: [name.slice(0, 200)] } } } }) });
        if (!res.ok) throw new Error(`opensanctions http ${res.status}`);
        const j = (await res.json()) as { responses?: { q1?: { results?: { caption?: string; score?: number; match?: boolean; datasets?: string[] }[] } } };
        const results = j.responses?.q1?.results; if (!Array.isArray(results)) throw new Error("opensanctions: unexpected response shape");
        const matches: Match[] = results.filter((r) => typeof r.score === "number" && (r.match === true || r.score >= threshold)).slice(0, 5).map((r) => ({ list: (r.datasets ?? []).slice(0, 3).join(",") || "opensanctions", name: String(r.caption ?? "").slice(0, 120), score: Math.round((r.score as number) * 100) / 100 }));
        return { status: matches.length ? "potential_match" as const : "clear" as const, matches };
      } finally { clearTimeout(t); }
    },
  };
}
