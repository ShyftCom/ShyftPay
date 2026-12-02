"use server";
import { redirect } from "next/navigation";
import { requireUser, requireStepUp } from "./auth";
import { connectShopify, connectWooCommerce, disconnectIntegration, IntegrationError } from "./integrations";
import { connectPrestaShop } from "./prestashop";
import { connectMagento } from "./magento";
const go = (m: string, k = "m") => redirect(`/dashboard/integrations?${k}=${encodeURIComponent(m)}`);
export async function connectShopifyAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  try { await connectShopify(u, String(fd.get("shop") ?? ""), String(fd.get("secret") ?? "")); } catch (e) { if (e instanceof IntegrationError) go(e.message, "e"); throw e; }
  go("Boutique connectée");
}
export async function disconnectAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  try { await disconnectIntegration(u, String(fd.get("id") ?? "")); } catch (e) { if (e instanceof IntegrationError) go(e.message, "e"); throw e; }
  go("Connexion supprimée");
}
export async function connectWooAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  try { await connectWooCommerce(u, String(fd.get("site") ?? ""), String(fd.get("secret") ?? "")); } catch (e) { if (e instanceof IntegrationError) go(e.message, "e"); throw e; }
  go("Site WooCommerce connecté");
}
export async function connectPrestaAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  try { await connectPrestaShop(u, String(fd.get("site") ?? ""), String(fd.get("key") ?? "")); } catch (e) { if (e instanceof IntegrationError) go(e.message, "e"); throw e; }
  go("Boutique PrestaShop connectée");
}
export async function connectMagentoAction(fd: FormData) {
  const u = await requireUser("merchant", "developers:manage"); await requireStepUp(u);
  try { await connectMagento(u, String(fd.get("site") ?? ""), String(fd.get("token") ?? "")); } catch (e) { if (e instanceof IntegrationError) go(e.message, "e"); throw e; }
  go("Boutique Magento connectée");
}
