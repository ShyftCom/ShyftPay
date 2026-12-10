import { withMobile, listSettlements } from "@/lib/mobile";
export const GET = withMobile("payments:read", ({ user }) => listSettlements(user.org_id!));
