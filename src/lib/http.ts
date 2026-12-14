/**
 * "See other" redirect to a path on this site. The Location is relative, so the browser
 * stays on whatever address it used (custom domain, proxy, 127.0.0.1…) and keeps its cookies.
 */
export function redirectTo(path: string) {
  return new Response(null, { status: 303, headers: { Location: path } });
}
