/**
 * What can be printed about an order (Admin → Orders → Print orders…), and the choices staff make there.
 * Browser-safe: the page builds the values on the server, the options panel picks from these lists.
 */
export type PrintItem = {
  name: string; pack: string; sku: string; hsn: string; batch: string; expiry: string; mrp: string; price: string;
  qty: number; gst: string; weight: string; amount: string; free: boolean; box: string; imageUrl: string | null; imageColor: string;
};
export type PrintOrder = {
  id: string; number: string; gift: boolean; priority: number; express: boolean;
  /** Text for each FIELDS key. "" when the order has none. */
  values: Record<string, string>;
  /** Amounts in paise for the fields marked `sum`, so a table can show totals. */
  paise: Record<string, number>;
  items: PrintItem[];
  amounts: { label: string; value: string; strong?: boolean }[];
  history: { at: string; status: string; note: string; by: string }[];
};

type Field = { label: string; group: string; sum?: true };
export const FIELDS = {
  number: { label: "Order number", group: "Order" },
  date: { label: "Order date and time", group: "Order" },
  status: { label: "Order status", group: "Order" },
  channel: { label: "Channel", group: "Order" },
  source: { label: "Source", group: "Order" },
  enteredBy: { label: "Entered by", group: "Order" },
  priority: { label: "Priority", group: "Order" },
  tags: { label: "Tags", group: "Order" },
  products: { label: "Products", group: "Order" },
  units: { label: "Units", group: "Order" },
  weight: { label: "Net weight", group: "Order" },
  campaign: { label: "Came from", group: "Order" },
  customer: { label: "Customer name", group: "Customer" },
  phone: { label: "Phone", group: "Customer" },
  email: { label: "Email", group: "Customer" },
  business: { label: "Business name", group: "Customer" },
  gstin: { label: "Customer GSTIN", group: "Customer" },
  poNumber: { label: "PO number", group: "Customer" },
  address: { label: "Address", group: "Delivery" },
  city: { label: "City", group: "Delivery" },
  state: { label: "State", group: "Delivery" },
  pincode: { label: "Pincode", group: "Delivery" },
  delivery: { label: "Delivery type", group: "Delivery" },
  slot: { label: "Delivery slot", group: "Delivery" },
  rider: { label: "Rider", group: "Delivery" },
  courier: { label: "Courier", group: "Delivery" },
  awb: { label: "AWB / tracking number", group: "Delivery" },
  shippedAt: { label: "Shipped on", group: "Delivery" },
  deliveredAt: { label: "Delivered on", group: "Delivery" },
  deliveryProblem: { label: "Delivery problem", group: "Delivery" },
  payMethod: { label: "Payment method", group: "Payment" },
  payStatus: { label: "Payment status", group: "Payment" },
  payRef: { label: "Payment reference", group: "Payment" },
  coupon: { label: "Coupon / referral", group: "Payment" },
  dueDate: { label: "Due date", group: "Payment" },
  subtotal: { label: "Goods total", group: "Payment", sum: true },
  discount: { label: "Discount", group: "Payment", sum: true },
  shipping: { label: "Shipping", group: "Payment", sum: true },
  codFee: { label: "COD fee", group: "Payment", sum: true },
  gst: { label: "GST included", group: "Payment", sum: true },
  total: { label: "Order total", group: "Payment", sum: true },
  received: { label: "Money received", group: "Payment", sum: true },
  toCollect: { label: "Still to collect", group: "Payment", sum: true },
  refunded: { label: "Refunded", group: "Payment", sum: true },
  giftWrap: { label: "Gift wrap", group: "Notes and documents" },
  giftMessage: { label: "Gift message", group: "Notes and documents" },
  giftFrom: { label: "Gift from", group: "Notes and documents" },
  notes: { label: "Order note", group: "Notes and documents" },
  cancel: { label: "Cancellation", group: "Notes and documents" },
  irn: { label: "E-invoice number (IRN)", group: "Notes and documents" },
  eway: { label: "E-way bill", group: "Notes and documents" },
} as const satisfies Record<string, Field>;
export type FieldKey = keyof typeof FIELDS;
export const FIELD_KEYS = Object.keys(FIELDS) as FieldKey[];
export const FIELD_GROUPS = [...new Set(FIELD_KEYS.map((k) => FIELDS[k].group))];
export const isSum = (k: FieldKey) => "sum" in FIELDS[k];

export const ITEM_COLUMNS = {
  photo: "Photo", sku: "SKU", hsn: "HSN", batch: "Batch", expiry: "Expiry", weight: "Weight",
  mrp: "MRP", price: "Price", gst: "GST %", qty: "Qty", amount: "Amount",
} as const;
export type ItemColumn = keyof typeof ITEM_COLUMNS;

export const BLOCKS = {
  header: "Store name, address and GSTIN", barcode: "Order barcode", items: "Products table", amounts: "Amounts",
  history: "Order history", signature: "Packed by / checked by / signature",
} as const;
export type Block = keyof typeof BLOCKS;

export const PAPERS = {
  A4: { label: "A4", width: 210, height: 297, margin: 12 },
  A5: { label: "A5", width: 148, height: 210, margin: 8 },
  roll: { label: "80 mm receipt roll", width: 80, height: 297, margin: 3 },
} as const;
export type Paper = keyof typeof PAPERS;
export const TEXT_SIZES = { small: "Small", normal: "Normal", large: "Large" } as const;

export type PrintOptions = {
  /** sheet: one full page per order. list: one table with a row per order. */
  mode: "sheet" | "list";
  paper: Paper;
  landscape: boolean;
  text: keyof typeof TEXT_SIZES;
  fields: FieldKey[];
  columns: FieldKey[];
  items: ItemColumn[];
  blocks: Block[];
  /** Start every order on a new page */
  newPage: boolean;
  /** Print chosen fields even when the order has nothing in them */
  showEmpty: boolean;
};

const ALL_ITEMS = Object.keys(ITEM_COLUMNS) as ItemColumn[];
const ALL_BLOCKS = Object.keys(BLOCKS) as Block[];

export const SHEET_PRESETS: Record<string, { label: string; fields: FieldKey[]; items: ItemColumn[]; blocks: Block[] }> = {
  all: { label: "Everything", fields: FIELD_KEYS, items: ALL_ITEMS, blocks: ALL_BLOCKS },
  packing: {
    label: "Packing",
    fields: ["number", "date", "priority", "tags", "units", "weight", "customer", "phone", "address", "city", "state", "pincode", "delivery", "slot", "courier", "awb", "giftWrap", "giftMessage", "giftFrom", "notes"],
    items: ["photo", "sku", "batch", "expiry", "qty"], blocks: ["barcode", "items", "signature"],
  },
  accounts: {
    label: "Accounts",
    fields: ["number", "date", "status", "customer", "phone", "business", "gstin", "poNumber", "state", "payMethod", "payStatus", "payRef", "coupon", "dueDate", "subtotal", "discount", "shipping", "codFee", "gst", "total", "received", "toCollect", "refunded", "irn", "eway"],
    items: ["sku", "hsn", "mrp", "price", "gst", "qty", "amount"], blocks: ["header", "items", "amounts"],
  },
  delivery: {
    label: "Delivery",
    fields: ["number", "units", "weight", "customer", "phone", "address", "city", "state", "pincode", "delivery", "slot", "rider", "courier", "awb", "payMethod", "toCollect", "notes"],
    items: ["qty"], blocks: ["barcode", "items", "signature"],
  },
};

export const LIST_PRESETS: Record<string, { label: string; columns: FieldKey[] }> = {
  summary: { label: "Summary", columns: ["number", "date", "customer", "phone", "city", "units", "payMethod", "status", "total"] },
  packing: { label: "Packing", columns: ["number", "priority", "customer", "products", "units", "weight", "courier", "notes"] },
  accounts: { label: "Accounts", columns: ["number", "date", "customer", "payMethod", "payStatus", "subtotal", "discount", "shipping", "gst", "total", "received", "toCollect"] },
  delivery: { label: "Delivery", columns: ["number", "customer", "phone", "address", "city", "pincode", "units", "courier", "awb", "toCollect"] },
};

export const DEFAULT_OPTIONS: PrintOptions = {
  mode: "sheet", paper: "A4", landscape: false, text: "normal",
  fields: SHEET_PRESETS.all.fields, columns: LIST_PRESETS.summary.columns, items: ALL_ITEMS, blocks: ALL_BLOCKS,
  newPage: true, showEmpty: false,
};

/** Turns choices saved in the browser into safe options: unknown names are dropped, missing parts use the defaults. */
export function cleanOptions(raw: unknown): PrintOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_OPTIONS;
  const list = <T extends string>(v: unknown, known: readonly T[], fallback: T[]) => (Array.isArray(v) ? known.filter((k) => v.includes(k)) : fallback);
  const one = <T extends string>(v: unknown, known: object, fallback: T) => (typeof v === "string" && Object.hasOwn(known, v) ? (v as T) : fallback);
  const flag = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  return {
    mode: o.mode === "list" ? "list" : "sheet",
    paper: one(o.paper, PAPERS, d.paper),
    landscape: flag(o.landscape, d.landscape),
    text: one(o.text, TEXT_SIZES, d.text),
    fields: list(o.fields, FIELD_KEYS, d.fields),
    columns: list(o.columns, FIELD_KEYS, d.columns),
    items: list(o.items, ALL_ITEMS, d.items),
    blocks: list(o.blocks, ALL_BLOCKS, d.blocks),
    newPage: flag(o.newPage, d.newPage),
    showEmpty: flag(o.showEmpty, d.showEmpty),
  };
}

/** The preset whose choices match exactly, if any. */
export function presetOf(o: PrintOptions): string | null {
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
  if (o.mode === "list") return Object.entries(LIST_PRESETS).find(([, p]) => same(p.columns, o.columns))?.[0] ?? null;
  return Object.entries(SHEET_PRESETS).find(([, p]) => same(p.fields, o.fields) && same(p.items, o.items) && same(p.blocks, o.blocks))?.[0] ?? null;
}

/** Page size in millimetres for the chosen paper (a receipt roll has no landscape). */
export function pageSize(o: Pick<PrintOptions, "paper" | "landscape">) {
  const { width, height, margin } = PAPERS[o.paper];
  return o.landscape && o.paper !== "roll" ? { width: height, height: width, margin } : { width, height, margin };
}

/** Chosen fields of one order by group, in the order of FIELDS. Empty ones are left out unless asked for. */
export function fieldGroups(o: PrintOrder, opts: Pick<PrintOptions, "fields" | "showEmpty">) {
  return FIELD_GROUPS.map((group) => ({
    group,
    rows: FIELD_KEYS.filter((k) => FIELDS[k].group === group && opts.fields.includes(k) && (opts.showEmpty || o.values[k]))
      .map((k) => ({ key: k, label: FIELDS[k].label, value: o.values[k] || "–" })),
  })).filter((g) => g.rows.length > 0);
}

/** Added-up amounts for the table's last row, in paise. */
export function columnTotals(orders: PrintOrder[], columns: FieldKey[]): Partial<Record<FieldKey, number>> {
  return Object.fromEntries(columns.filter(isSum).map((k) => [k, orders.reduce((s, o) => s + (o.paise[k] ?? 0), 0)]));
}
