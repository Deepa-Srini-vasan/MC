/** Pickup (warehouse) address and parcel defaults, from SHIP_FROM_* / SHIP_PARCEL_CM env vars. */
export function pickupAddress() {
  return {
    name: process.env.SHIP_FROM_NAME || "MM Nutri Foodzee Pvt Ltd",
    phone: process.env.SHIP_FROM_PHONE || "9000000000",
    email: process.env.SHIP_FROM_EMAIL || "orders@example.com",
    line1: process.env.SHIP_FROM_ADDRESS || "Warehouse address line 1",
    city: process.env.SHIP_FROM_CITY || "Tiruchengode",
    state: process.env.SHIP_FROM_STATE || "Tamil Nadu",
    pincode: process.env.SHIP_FROM_PINCODE || "637211",
  };
}

/** Default box size in cm, "LxBxH". */
export function parcelDimensionsCm() {
  const [l, b, h] = (process.env.SHIP_PARCEL_CM || "20x15x10").split("x").map((n) => Math.max(1, Number(n) || 10));
  return { length: l, breadth: b ?? 15, height: h ?? 10 };
}

export const shiprocketConfigured = () => !!(process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD);
