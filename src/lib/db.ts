import { PGlite, type Transaction } from "@electric-sql/pglite";
import { SCHEMA } from "./schema";
import { seed } from "./seed";

const g = globalThis as unknown as { __pg?: Promise<PGlite>; __inst?: PGlite };
export type Tx = Pick<Transaction, "query"> | PGlite;

async function init() {
  const pg = new PGlite(process.env.PG_PATH ?? "./.data/pg");
  await pg.exec(SCHEMA);
  g.__inst = pg; // lets seed() reuse the instance while init is pending
  if (process.env.NODE_ENV !== "production" && !process.env.PG_PATH) await seed(pg);
  import("./webhooks").then((m) => m.startDispatcher()).catch(() => undefined);
  import("./billing").then((m) => m.startBillingLoop()).catch(() => undefined);
  import("./mail").then((m) => m.startMailLoop()).catch(() => undefined);
  import("./transfers").then((m) => m.startBankingLoop()).catch(() => undefined);
  return pg;
}
export function pg(): Promise<PGlite> { return g.__inst ? Promise.resolve(g.__inst) : (g.__pg ??= init()); }
export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = [], tx?: Tx): Promise<T[]> {
  const c = tx ?? (await pg());
  return (await c.query<T>(sql, params)).rows;
}
export async function withTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return (await pg()).transaction(fn);
}
export const num = (v: unknown) => Number(v ?? 0);
