import { withMobile, listLinks, LinkBody, MobileError } from "@/lib/mobile";
import { createLink } from "@/lib/commerce";
export const GET = withMobile("commerce:manage", ({ user, req }) => listLinks(user.org_id!, new URL(req.url).origin));
export const POST = withMobile("commerce:manage", async ({ user, req, body }) => {
  const b = LinkBody.parse(body ?? {});
  try {
    const r = await createLink(user.org_id!, user, { type: "fixed", amountMinor: b.amount, description: b.description, category: b.category, reusable: !b.single_use, expiresInDays: b.expires_in_days });
    return { id: r.id, slug: r.slug, url: `${new URL(req.url).origin}/l/${r.slug}` };
  } catch (e) { throw new MobileError(400, "invalid_request", (e as Error).message); }
});
