"use server";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createSchedule, deleteSchedule, type Format, type Freq, type Period } from "@/lib/reports";
const enc = encodeURIComponent; const g = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export async function newSchedule(fd: FormData) {
  const u = await requireUser("merchant", "reports:schedule"); let m = "Rapport programmé";
  try { await createSchedule(u.org_id!, u, { name: g(fd, "name"), key: g(fd, "key"), period: g(fd, "period") as Period, frequency: g(fd, "frequency") as Freq, format: g(fd, "format") as Format }); } catch (e) { m = (e as Error).message; }
  redirect(`/dashboard/reports?m=${enc(m)}`);
}
export async function removeSchedule(id: string) { const u = await requireUser("merchant", "reports:schedule"); let m = "Programmation supprimée"; try { await deleteSchedule(u.org_id!, u, id); } catch (e) { m = (e as Error).message; } redirect(`/dashboard/reports?m=${enc(m)}`); }
