import { oldStoreRedirect } from "@/lib/content/redirects";

// The old store's blog URLs (/blogs/<blog>/<article>): 301 to the matching recipe or article.
export const GET = (req: Request) => oldStoreRedirect(req, "/recipes");
export const HEAD = GET;
