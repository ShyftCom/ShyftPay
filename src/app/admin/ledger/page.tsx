import { requireUser } from "@/lib/auth";
import { trialBalance } from "@/lib/ledger";
import { money } from "@/lib/format";
import { Shell } from "@/components/ui";
import { adminNav } from "@/lib/nav";
export default async function Ledger() {
  const u = await requireUser("staff", "ledger:read");
  const tb = await trialBalance();
  return (
    <Shell title="Grand livre (balance)" nav={adminNav} user={u}>
      <div className="card overflow-x-auto p-0"><table className="w-full text-sm"><thead className="bg-zinc-50 text-left text-xs text-zinc-500"><tr><th className="p-3">Compte</th><th>Type</th><th>Débit</th><th>Crédit</th></tr></thead>
        <tbody>{tb.map((a) => <tr key={a.code} className="border-t"><td className="p-3 font-mono text-xs">{a.code}</td><td>{a.type}</td><td>{money(a.debit)}</td><td>{money(a.credit)}</td></tr>)}</tbody></table></div>
      <p className="mt-3 text-xs text-zinc-500">Écritures immuables, équilibrées par contrainte base de données. Comptabilité de rapprochement uniquement — pas de fonds détenus.</p>
    </Shell>);
}
