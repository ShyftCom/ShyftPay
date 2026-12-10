import { mobileMfa } from "@/lib/mobile";
export const POST = (req: Request) => mobileMfa(req);
