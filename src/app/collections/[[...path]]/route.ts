import { oldStoreRedirect } from "@/lib/content/redirects";

// The old store's collection URLs (/collections/<handle>, /collections/<c>/products/<p>): 301 to the match.
export const GET = (req: Request) => oldStoreRedirect(req, "/c/all");
export const HEAD = GET;
