"use server";
import { pay } from "../actions";
/** Card submit from the framed card fields: same server-side flow as the hosted page, but returns to /embed/pay/[id] (never saves cards: no third-party cookies in iframes). */
export async function payEmbed(id: string, fd: FormData) {
  fd.set("embed", "1"); fd.delete("save"); fd.delete("pm");
  await pay(id, fd);
}
