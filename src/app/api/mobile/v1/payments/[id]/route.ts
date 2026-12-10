import { withMobile, getPayment } from "@/lib/mobile";
export const GET = withMobile("payments:read", ({ user, params }) => getPayment(user.org_id!, params.id));
