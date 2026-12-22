/** Format paise as ₹ with Indian digit grouping. */
export function rupees(paise: number, opts: { decimals?: boolean } = {}) {
  const r = paise / 100;
  const decimals = opts.decimals ?? !Number.isInteger(r);
  return "₹" + r.toLocaleString("en-IN", { minimumFractionDigits: decimals ? 2 : 0, maximumFractionDigits: 2 });
}

export function pricePerKg(pricePaise: number, netGrams: number) {
  if (!netGrams) return null;
  return rupees(Math.round((pricePaise * 1000) / netGrams), { decimals: true }) + "/kg";
}

export function discountPct(mrp: number, price: number) {
  return mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
}
