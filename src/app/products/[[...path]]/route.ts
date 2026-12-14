import { oldStoreRedirect } from "@/lib/redirects";

// The old store's product URLs (/products/<handle>): 301 to the matching product (src/lib/redirects.ts).
export const GET = (req: Request) => oldStoreRedirect(req, "/c/all");
export const HEAD = GET;
