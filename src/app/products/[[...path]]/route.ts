import { oldStoreRedirect } from "@/lib/content/redirects";

// The old store's product URLs (/products/<handle>): 301 to the matching product (src/lib/content/redirects.ts).
export const GET = (req: Request) => oldStoreRedirect(req, "/c/all");
export const HEAD = GET;
