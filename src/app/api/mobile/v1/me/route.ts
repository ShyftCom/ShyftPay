import { q } from "@/lib/db";
import { withMobile } from "@/lib/mobile";
import { can } from "@/lib/rbac";
export const GET = withMobile(null, async ({ user }) => {
  const org = (await q<{ name: string; status: string }>("select name,status from organizations where id=$1", [user.org_id]))[0];
  return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, organization: { id: user.org_id, name: org?.name ?? "", status: org?.status ?? "draft" }, sandbox: true,
    can: { payments: can(user.role, "payments:read"), links: can(user.role, "commerce:manage"), refunds: can(user.role, "payments:refund"), settlements: can(user.role, "settlements:request") } };
});
