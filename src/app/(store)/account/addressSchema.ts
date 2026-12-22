import { z } from "zod";
import { INDIAN_STATES } from "@/lib/shipping/shipping";
import type { getT } from "@/i18n/server";

type T = Awaited<ReturnType<typeof getT>>;

/** Address book / delivery address checks, shared by the address book and the order's "change delivery address". */
export const addressSchema = (t: T) => z.object({
  name: z.string().trim().min(2, t("account.errors.receiverName")).max(80),
  phone: z.string(),
  line1: z.string().trim().min(5, t("account.errors.line1")).max(160),
  line2: z.string().trim().max(160).optional(),
  city: z.string().trim().min(2, t("account.errors.city")).max(60),
  state: z.string().refine((v) => INDIAN_STATES.includes(v), t("account.errors.state")),
  pincode: z.string().regex(/^[1-9]\d{5}$/, t("account.errors.pincode")),
});
