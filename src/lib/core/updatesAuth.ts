import { requireStaff } from "@/lib/auth/auth";

/** Software updates are for the store owner: the Admin role, with a password already set. */
export async function requireOwner() {
  const u = await requireStaff("users");
  if (!u || u.mustChangePassword || u.role !== "ADMIN") return null;
  return u;
}

/** Blocks requests sent from another site (a fetch POST always carries Origin). */
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}
