/**
 * Pick list (QA-169): every pack needed across the selected orders, added up per SKU and batch, so the
 * warehouse walks the shelves once and then packs order by order with the packing slips.
 */
export type PickItem = {
  sku: string; productName: string; variantLabel: string; qty: number; orderNumber: string;
  allocations: { qty: number; batchNo: string; expiryDate: Date }[];
};
export type PickLine = { sku: string; name: string; label: string; qty: number; orders: string[]; batches: { batchNo: string; expiryDate: Date; qty: number }[] };

export function pickLines(items: PickItem[]): PickLine[] {
  const by = new Map<string, PickLine>();
  for (const i of items) {
    const l = by.get(i.sku) ?? { sku: i.sku, name: i.productName, label: i.variantLabel, qty: 0, orders: [], batches: [] };
    l.qty += i.qty;
    if (!l.orders.includes(i.orderNumber)) l.orders.push(i.orderNumber);
    for (const a of i.allocations) {
      const b = l.batches.find((x) => x.batchNo === a.batchNo);
      if (b) b.qty += a.qty;
      else l.batches.push({ batchNo: a.batchNo, expiryDate: a.expiryDate, qty: a.qty });
    }
    by.set(i.sku, l);
  }
  for (const l of by.values()) l.batches.sort((a, b) => +a.expiryDate - +b.expiryDate);
  return [...by.values()].sort((a, b) => a.sku.localeCompare(b.sku));
}
