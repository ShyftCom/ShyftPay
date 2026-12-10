import { withMobile, listPayments } from "@/lib/mobile";
export const GET = withMobile("payments:read", ({ user, req }) => listPayments(user.org_id!, new URL(req.url)));
