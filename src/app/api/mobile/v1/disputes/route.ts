import { withMobile, listDisputes } from "@/lib/mobile";
export const GET = withMobile("payments:read", ({ user }) => listDisputes(user.org_id!));
