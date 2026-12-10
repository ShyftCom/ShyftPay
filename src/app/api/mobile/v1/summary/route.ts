import { withMobile, summary } from "@/lib/mobile";
export const GET = withMobile("payments:read", ({ user }) => summary(user.org_id!));
