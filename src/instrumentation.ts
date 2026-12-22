import type { Instrumentation } from "next";

/** Next.js calls this for every uncaught server error (pages, server actions, route handlers). */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const { reportError } = await import("@/lib/core/monitor");
  await reportError(err, {
    where: `${context.routerKind} ${context.routeType}`,
    route: context.routePath,
    method: request.method,
    path: request.path.split("?")[0],
    digest: (err as { digest?: string })?.digest,
  });
};
