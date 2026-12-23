import type { Prisma, PrismaClient } from "@prisma/client";
import { MAIN_WAREHOUSE_ID } from "@/lib/inventory/warehouseRules";
import { ensureMainWarehouse } from "@/lib/inventory/warehouses";
import { INDIAN_STATES } from "@/lib/core/indianStates";

/**
 * CSV import for Admin → Import from CSV: products (one row per pack size), price lists,
 * stock batches and customers (moving from the old store).
 *
 * Every import runs the same code twice: `preview` (reads only, reports what each row would do)
 * and `apply` (re-checks every row against the database as it is *now*, inside the caller's
 * transaction, then writes). So the apply step never trusts the earlier preview or anything
 * the browser sent: it re-parses the stored file on the server.
 *
 * Cell rules (all importers): a blank cell leaves the current value unchanged; "-" clears an
 * optional field (allergens, millet type, tags, cost, tier prices). Row numbers match the
 * spreadsheet: the header is row 1, so the first data row is row 2.
 */

type Client = PrismaClient | Prisma.TransactionClient;

export const MAX_ROWS = 5000;
export const MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_KINDS = ["PRODUCTS", "PRICES", "STOCK", "CUSTOMERS", "ORDERS", "REVIEWS"] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];
export const isImportKind = (k: string): k is ImportKind => (IMPORT_KINDS as readonly string[]).includes(k);

export const KIND_INFO: Record<ImportKind, { title: string; blurb: string; area: string[] }> = {
  PRODUCTS: { title: "Products & pack sizes", blurb: "Add new products and pack sizes, or update existing ones. One row per pack size, matched by SKU.", area: ["products"] },
  PRICES: { title: "Price list", blurb: "Quickly update MRP, selling price, cost and business tier prices by SKU.", area: ["products"] },
  STOCK: { title: "Stock batches", blurb: "Receive new batches with batch number, manufacture and expiry dates, into the main warehouse.", area: ["products", "inventory"] },
  CUSTOMERS: { title: "Customers", blurb: "Bring customers over from the old store: mobile number, name, email and a delivery address. They log in with their number as usual.", area: ["products", "customers"] },
  ORDERS: { title: "Past orders", blurb: "Order history from the old store, so customers and staff can see it. Kept apart from new orders: no invoices, GST or stock changes. Reads Shopify's order export (one row per item).", area: ["products", "customers"] },
  REVIEWS: { title: "Reviews", blurb: "Product reviews from the old store (e.g. a Judge.me export). Matched to products by SKU, web address or name; marked as imported, not as verified purchases.", area: ["products"] },
};

/** The column that identifies a row, for each kind. */
export const KEY_COLUMN: Record<ImportKind, string> = { PRODUCTS: "sku", PRICES: "sku", STOCK: "sku", CUSTOMERS: "phone", ORDERS: "number", REVIEWS: "product" };

/* ------------------------------------------------------------------ */
/* CSV parsing                                                          */
/* ------------------------------------------------------------------ */

export class CsvError extends Error {}

export type CsvRow = { row: number; cells: string[] };
export type ParsedCsv = { header: string[]; rows: CsvRow[]; delimiter: string };

/** Excel column letter for a 0-based index (0 → A, 27 → AB). */
export function colLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Picks the delimiter from the header line: comma, or semicolon/tab when those clearly dominate (European Excel). */
function detectDelimiter(text: string) {
  let inQ = false;
  const count: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ && (c === "\n" || c === "\r")) break;
    else if (!inQ && c in count) count[c]++;
  }
  if (count[";"] > count[","] && count[";"] >= count["\t"]) return ";";
  if (count["\t"] > count[","]) return "\t";
  return ",";
}

/** Tidies one cell: trims (incl. non-breaking spaces), drops zero-width characters, and undoes the
 *  leading apostrophe our own CSV exports add in front of = + - @ to stop formulas. */
function cleanCell(s: string) {
  const t = s.replace(/[​-‍⁠﻿]/g, "").replace(/^[\s ]+|[\s ]+$/g, "");
  return /^'[=+\-@]/.test(t) ? t.slice(1) : t;
}

/**
 * RFC 4180 CSV parser: quoted cells, "" escapes, line breaks inside quotes, CRLF/LF/CR,
 * UTF-8 byte-order mark, Excel's optional "sep=;" first line, and blank/trailing lines.
 * Throws CsvError with a plain-English message.
 */
export function parseCsv(input: string, opts: { maxRows?: number } = {}): ParsedCsv {
  const maxRows = opts.maxRows ?? MAX_ROWS;
  let text = input.replace(/^﻿/, "");
  let delimiter: string | null = null;
  const sep = /^sep=(.)\r?\n/i.exec(text);
  if (sep) {
    delimiter = sep[1];
    text = text.slice(sep[0].length);
  }
  if (!text.trim()) throw new CsvError("The file is empty.");
  delimiter ??= detectDelimiter(text);

  const records: CsvRow[] = [];
  let rec: string[] = [];
  let field = "";
  let inQuotes = false;
  let recNo = 1; // spreadsheet row of the record being read
  let quoteStartRow = 1;
  const endField = () => {
    rec.push(field);
    field = "";
  };
  const endRecord = () => {
    endField();
    if (rec.some((c) => cleanCell(c) !== "")) {
      records.push({ row: recNo, cells: rec.map(cleanCell) });
      if (records.length > maxRows + 1) throw new CsvError(`The file has more than ${maxRows.toLocaleString("en-IN")} rows. Split it into smaller files.`);
    }
    rec = [];
    recNo++;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"' && field.trim() === "") {
      inQuotes = true;
      quoteStartRow = recNo;
      field = "";
    } else if (c === delimiter) endField();
    else if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      endRecord();
    } else if (c === "\n") endRecord();
    else field += c;
  }
  if (inQuotes) throw new CsvError(`A quoted cell starting on row ${quoteStartRow} is never closed (a " is missing). Check that row in your spreadsheet.`);
  if (field !== "" || rec.length > 0) endRecord();

  if (records.length === 0) throw new CsvError("The file is empty.");
  const [head, ...rows] = records;
  if (head.row !== 1) throw new CsvError(`Row 1 must be the column headings, but it is blank. Delete the blank rows at the top.`);
  if (rows.length === 0) throw new CsvError("The file has column headings but no data rows.");
  return { header: head.cells, rows, delimiter };
}

/** Lower-case, drops ₹ / Rs / INR / % and all punctuation and spaces: "Selling price (₹)" → "sellingprice". */
export function normaliseHeader(h: string) {
  return h
    .toLowerCase()
    .replace(/₹/g, " ")
    .replace(/\b(in rupees|rupees|rs|inr)\b\.?/g, " ")
    .replace(/[^a-z0-9]/g, "");
}

/* ------------------------------------------------------------------ */
/* Column definitions (also used for templates and the column guide)  */
/* ------------------------------------------------------------------ */

export type ColumnSpec = {
  key: string;
  label: string; // template heading
  aliases: string[]; // normalised alternatives
  help: string;
  example: string;
  example2?: string;
  required?: "always" | "new"; // "new" = needed when creating
  clearable?: boolean;
};

const col = (key: string, label: string, aliases: string[], help: string, example: string, extra: Partial<ColumnSpec> = {}): ColumnSpec => ({
  key, label, aliases: [normaliseHeader(label), ...aliases], help, example, ...extra,
});

export const TIER_KEYS = ["DISTRIBUTOR", "RETAILER", "CORPORATE", "INSTITUTION"] as const;
const TIER_LABEL: Record<(typeof TIER_KEYS)[number], string> = { DISTRIBUTOR: "Distributor", RETAILER: "Retailer", CORPORATE: "Corporate", INSTITUTION: "Institution" };

export const COLUMNS: Record<ImportKind, ColumnSpec[]> = {
  PRODUCTS: [
    col("sku", "SKU", ["skucode", "itemcode", "productcode"], "Unique code for the pack size (letters, numbers, - and _). Existing SKU → that pack size is updated; new SKU → a pack size is added.", "EXAMPLE-RAGI-200", { required: "always", example2: "EXAMPLE-RAGI-500" }),
    col("name", "Product name", ["product", "name", "title", "productname"], "Product name. Rows with the same name (or slug) become pack sizes of one product.", "Ragi Noodles (example)", { required: "new", example2: "Ragi Noodles (example)" }),
    col("slug", "Slug", ["urlslug", "url", "producturl"], "Optional web address part, e.g. ragi-noodles. Made from the name if left blank. Use it to add a pack to an existing product.", "", { example2: "" }),
    col("category", "Category", ["categoryname", "categoryslug"], "Category name or slug. It must already exist, unless you tick “Create missing categories”.", "Noodles & Pasta", { required: "new", example2: "Noodles & Pasta" }),
    col("shortDesc", "Short description", ["shortdesc", "summary", "tagline", "subtitle"], "One line shown on product cards (at least 5 characters).", "Instant ragi noodles with no maida", { required: "new", example2: "" }),
    col("description", "Description", ["longdescription", "details", "productdescription"], "Full description for the product page (at least 5 characters).", "Made from finger millet flour, ready in 4 minutes.", { required: "new", example2: "" }),
    col("ingredients", "Ingredients", ["ingredientlist"], "Ingredient list as printed on the pack.", "Ragi flour (60%), wheat flour, salt", { required: "new", example2: "" }),
    col("allergens", "Allergens", ["allergeninfo", "allergen", "allergeninformation"], "Allergen statement. “-” clears it.", "Contains gluten", { clearable: true }),
    col("hsnCode", "HSN", ["hsncode", "hsnsac", "hsnsaccode"], "HSN code, 4 to 8 digits.", "1902", { required: "new", example2: "" }),
    col("gstRatePct", "GST %", ["gst", "gstrate", "gstratepct", "gstpercent", "gstpct", "taxrate", "tax"], "GST rate: 0, 5, 12, 18 or 28.", "12", { required: "new", example2: "" }),
    col("shelfLifeDays", "Shelf life days", ["shelflife", "shelflifeindays", "shelflifedays"], "Days from manufacture to expiry (1 to 1095). Default 180.", "270"),
    col("milletType", "Millet type", ["millet", "millettype"], "e.g. ragi, foxtail, kodo, multi-millet. “-” clears it.", "ragi", { clearable: true }),
    col("tags", "Tags", ["tag", "labels"], "Comma-separated, e.g. vegan, no-maida, kids. Replaces the current tags; “-” clears them.", "no-maida, kids", { clearable: true }),
    col("isVeg", "Veg", ["isveg", "vegetarian", "vegnonveg"], "yes or no.", "yes"),
    col("isActive", "Live", ["active", "isactive", "published", "visible", "showonstore", "productlive"], "yes = shown on the store, no = hidden. New products are hidden unless this says yes.", "no"),
    col("label", "Pack label", ["packsize", "pack", "packlabel", "variant", "variantlabel", "size"], "Pack size name shown to shoppers, e.g. “200 g” or “Pack of 2 - 400 g”.", "200 g", { required: "new", example2: "500 g" }),
    col("netGrams", "Net grams", ["netweight", "netweightg", "netweightgrams", "netwt", "netqty", "grams", "netgramsg"], "Net weight in grams.", "200", { required: "new", example2: "500" }),
    col("weightGrams", "Shipping weight grams", ["shippingweight", "shippingweightg", "weightgrams", "grossweight", "grossweightg", "weight"], "Packed weight in grams, used for courier charges.", "230", { required: "new", example2: "560" }),
    col("mrpPaise", "MRP ₹", ["mrp", "maximumretailprice", "mrpprice"], "Printed MRP in rupees, e.g. 120 or 1,250.50.", "120", { required: "new", example2: "275" }),
    col("pricePaise", "Price ₹", ["price", "sellingprice", "saleprice", "ourprice", "offerprice", "sp"], "Selling price in rupees. Cannot be above MRP.", "99", { required: "new", example2: "229" }),
    col("costPaise", "Cost ₹", ["cost", "costprice", "unitcost", "purchaseprice", "cp"], "Your cost per unit (for profit reports). “-” clears it.", "55", { clearable: true }),
    col("lowStockAt", "Low-stock alert", ["lowstock", "lowstockat", "alertat", "reorderlevel", "lowstockalertunits"], "Alert staff when sellable stock is at or below this many units. Default 20.", "20"),
    col("casePack", "Case pack", ["unitspercase", "casesize", "casepackunits"], "Units in one shipping case (business orders). Default 1.", "24"),
    col("b2bMinCases", "B2B min cases", ["mincases", "minimumcases", "b2bminimumcases", "moq"], "Minimum cases per business order line. Default 1.", "2"),
    col("variantActive", "Pack on sale", ["packlive", "packactive", "variantactive", "packonsale", "onsale"], "yes or no: switch just this pack size on or off.", "yes"),
  ],
  PRICES: [
    col("sku", "SKU", ["skucode", "itemcode", "productcode"], "SKU of an existing pack size.", "NFZ-RN-200", { required: "always" }),
    col("mrpPaise", "MRP ₹", ["mrp", "maximumretailprice", "mrpprice"], "New MRP in rupees. Blank = keep.", "120"),
    col("pricePaise", "Price ₹", ["price", "sellingprice", "saleprice", "ourprice", "offerprice", "sp"], "New selling price in rupees. Cannot be above MRP. Blank = keep.", "99"),
    col("costPaise", "Cost ₹", ["cost", "costprice", "unitcost", "purchaseprice", "cp"], "Cost per unit. “-” clears it.", "55", { clearable: true }),
    ...TIER_KEYS.map((t) =>
      col(`tier_${t}`, `${TIER_LABEL[t]} ₹`, [t.toLowerCase(), `${t.toLowerCase()}price`, `${t.toLowerCase()}rate`, `tier${t.toLowerCase()}`, `${t.toLowerCase()}tierprice`],
        `Per-unit price for ${TIER_LABEL[t].toLowerCase()} business accounts (GST inclusive). “-” removes it, so the tier discount applies.`, t === "DISTRIBUTOR" ? "78" : "", { clearable: true }),
    ),
  ],
  STOCK: [
    col("sku", "SKU", ["skucode", "itemcode", "productcode"], "SKU of an existing pack size.", "NFZ-RN-200", { required: "always" }),
    col("batchNo", "Batch number", ["batch", "batchno", "lot", "lotno", "lotnumber", "batchcode"], "As printed on the pack. Must be new for this SKU (unless “Add to existing batch” is chosen).", "RN2412A", { required: "always" }),
    col("mfgDate", "Mfg date", ["mfg", "manufacturedate", "manufacturingdate", "mfd", "dateofmanufacture", "packeddate", "mfgdate"], "DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD.", "01/12/2026", { required: "new" }),
    col("expiryDate", "Expiry date", ["expiry", "exp", "expdate", "bestbefore", "usebydate", "expirydate"], "DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD. Must be after the mfg date.", "31/08/2027", { required: "new" }),
    col("qty", "Quantity", ["qty", "units", "quantityunits", "qtyreceived", "receivedqty", "stock"], "Units received (whole number above zero).", "240", { required: "always" }),
    col("costPaise", "Cost ₹", ["cost", "costprice", "unitcost", "purchaseprice", "cp", "costperunit"], "Optional cost per unit for this batch.", "52"),
  ],
  CUSTOMERS: [
    col("phone", "Mobile", ["phone", "mobile", "mobilenumber", "phonenumber", "contact", "contactnumber", "whatsapp", "defaultaddressphone"], "10-digit Indian mobile number (+91 and spaces are fine). This is how the customer logs in. An existing number is updated.", "98765 43210", { required: "always" }),
    col("name", "Name", ["fullname", "customername", "customer"], "Customer's name.", "Priya Raman"),
    col("firstName", "First name", ["firstname", "givenname"], "Used with Last name when there's no Name column.", ""),
    col("lastName", "Last name", ["lastname", "surname", "familyname"], "Used with First name when there's no Name column.", ""),
    col("email", "Email", ["emailaddress", "mail"], "Optional email address.", "priya@example.com"),
    col("marketing", "Marketing consent", ["acceptsmarketing", "acceptsemailmarketing", "acceptssmsmarketing", "marketingconsent", "optin", "newsletter"], "yes only if the customer agreed to offers and updates. Anything else: no offers are sent (order updates still are).", "no"),
    col("line1", "Address line 1", ["address", "address1", "defaultaddressaddress1", "addressline1", "street"], "House / flat number and street. With City, State and Pincode it becomes the saved delivery address.", "12, 3rd Cross Street"),
    col("line2", "Address line 2", ["address2", "defaultaddressaddress2", "addressline2", "area", "landmark"], "Area or landmark.", "Anna Nagar"),
    col("city", "City", ["town", "defaultaddresscity"], "City or town.", "Chennai"),
    col("state", "State", ["province", "defaultaddressprovince", "provincename", "statename", "provincecode", "defaultaddressprovincecode"], "State name, e.g. Tamil Nadu (TN also works).", "Tamil Nadu"),
    col("pincode", "Pincode", ["zip", "zipcode", "postalcode", "postcode", "defaultaddresszip", "pin"], "6-digit pincode.", "600040"),
  ],
  ORDERS: [
    col("number", "Order number", ["name", "order", "ordername", "orderno", "ordernumber", "orderid"], "The old store's order number, e.g. #1042. Rows with the same number are one order (Shopify puts each item on its own row).", "#1042", { required: "always" }),
    col("date", "Order date", ["createdat", "orderdate", "date", "placedat", "paidat"], "DD/MM/YYYY or YYYY-MM-DD (a time after it is fine).", "05/03/2025", { required: "always" }),
    col("phone", "Mobile", ["phone", "mobile", "billingphone", "shippingphone", "customerphone", "contactnumber"], "Customer's 10-digit mobile. A new number becomes a customer (no offers until they agree).", "98765 43210", { required: "always" }),
    col("customer", "Customer name", ["billingname", "shippingname", "customername", "customer"], "Used only when the customer is new.", "Priya Raman"),
    col("total", "Total ₹", ["total", "ordertotal", "amount", "grandtotal", "totalprice"], "Order total in rupees (taken from the first row that has it).", "598"),
    col("status", "Status", ["financialstatus", "fulfillmentstatus", "orderstatus", "paymentstatus"], "As in the old store, e.g. paid, fulfilled, refunded.", "fulfilled"),
    col("item", "Item", ["lineitemname", "product", "productname", "itemname", "items"], "Item name (one per row), or the whole list in one cell.", "Ragi Noodles 200 g"),
    col("qty", "Quantity", ["lineitemquantity", "qty", "quantity", "units"], "How many of that item. Default 1.", "2"),
  ],
  REVIEWS: [
    col("product", "Product", ["producthandle", "handle", "productslug", "slug", "sku", "productsku", "producttitle", "productname", "productid"], "Product SKU, web address part (e.g. ragi-noodles) or exact name.", "ragi-noodles", { required: "always" }),
    col("rating", "Rating", ["stars", "score", "reviewscore", "reviewrating"], "1 to 5.", "5", { required: "always" }),
    col("title", "Title", ["reviewtitle", "headline", "subject"], "Optional short title.", "Kids love it"),
    col("body", "Review", ["body", "reviewbody", "content", "comment", "text", "reviewtext", "reviewcontent"], "What the customer wrote (at least 3 characters).", "Tastes great and cooks in 4 minutes.", { required: "always" }),
    col("name", "Reviewer name", ["reviewername", "author", "authorname", "name", "customername"], "Shown with the review.", "Priya R."),
    col("phone", "Reviewer mobile", ["reviewerphone", "phone", "mobile"], "Optional: links the review to that customer's account.", ""),
    col("email", "Reviewer email", ["revieweremail", "email", "authoremail"], "Optional: links the review to a customer with that email. Never shown.", ""),
    col("date", "Review date", ["reviewdate", "createdat", "date", "submittedat"], "DD/MM/YYYY or YYYY-MM-DD.", "12/01/2025"),
    col("approved", "Show on store", ["published", "approved", "curated", "visible", "status"], "yes (default) or no. no keeps it waiting in Admin → Reviews.", "yes"),
  ],
};

/* ------------------------------------------------------------------ */
/* Value parsing                                                       */
/* ------------------------------------------------------------------ */

export const CLEAR = "-";
const MAX_RUPEES = 1_00_000;

/** "₹1,250.50", "Rs. 99", "120/-" → paise. Returns null when it isn't a plain amount. */
export function parseRupees(s: string): number | null {
  const t = s.replace(/[\s ,₹]/g, "").replace(/^(rs\.?|inr)/i, "").replace(/\/-$/, "");
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

/** Whole numbers with Indian grouping ("1,20,000"), an optional ".0" from Excel, and (for grams) a unit. */
export function parseWhole(s: string, opts: { grams?: boolean } = {}): number | null {
  let t = s.replace(/[\s ,]/g, "");
  if (opts.grams) t = t.replace(/(g|gm|gms|gram|grams)$/i, "");
  if (!/^\d+(\.0+)?$/.test(t)) return null;
  return Number(t.split(".")[0]);
}

export function parseYesNo(s: string): boolean | null {
  const t = s.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  if (["yes", "y", "true", "1", "live", "on", "active", "veg", "vegetarian", "show", "shown", "visible"].includes(t)) return true;
  if (["no", "n", "false", "0", "hidden", "off", "inactive", "nonveg", "hide", "notlive"].includes(t)) return false;
  return null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, YYYY-MM-DD, "15-Jan-2027", or an Excel date serial.
 * Returns a UTC-midnight Date (same as the admin batch form) or an error message.
 */
export function parseDate(s: string): Date | string {
  const t = s.trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(am|pm)?Z?$/i, "");
  let y: number, m: number, d: number;
  let mm: RegExpExecArray | null;
  if ((mm = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) [y, m, d] = [+mm[1], +mm[2], +mm[3]];
  else if ((mm = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) {
    [d, m, y] = [+mm[1], +mm[2], +mm[3]];
    if (m > 12 && d <= 12) return `“${s}” looks like month/day order. Use day first: DD/MM/YYYY`;
  } else if ((mm = /^(\d{1,2})[-/. ]([a-z]{3,9})[-/., ]+(\d{4})$/i.exec(t))) {
    const mi = MONTHS.indexOf(mm[2].slice(0, 3).toLowerCase());
    if (mi < 0) return `“${s}” isn't a date we recognise. Use DD/MM/YYYY`;
    [d, m, y] = [+mm[1], mi + 1, +mm[3]];
  } else if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2}$/.test(t)) return `“${s}” has a 2-digit year. Use a 4-digit year, e.g. 31/08/2027`;
  else if (/^\d{5}$/.test(t) && +t > 30000 && +t < 80000) {
    // Excel stores dates as days since 30 Dec 1899; a column formatted as "General" shows that number.
    return new Date(Date.UTC(1899, 11, 30) + +t * 86400000);
  } else return `“${s}” isn't a date we recognise. Use DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD`;
  if (y < 2000 || y > 2100) return `“${s}” has an unlikely year`;
  if (m < 1 || m > 12) return `“${s}” has no month ${m}`;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d || d < 1) return `“${s}” isn't a real date`;
  return dt;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKU_RE = /^[A-Z0-9][A-Z0-9_-]{0,39}$/;
const BATCH_RE = /^[A-Z0-9][A-Z0-9 /._-]{0,39}$/;
const GST_RATES = [0, 5, 12, 18, 28];

export function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

const fmt = (paise: number | null | undefined) =>
  paise == null ? "none" : "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
const pctChange = (from: number, to: number) => (from > 0 ? ((to - from) / from) * 100 : null);
const pctText = (p: number | null) => (p == null ? "" : ` (${p > 0 ? "+" : ""}${p.toFixed(1)}%)`);
const short = (s: string, n = 40) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export type RowStatus = "create" | "update" | "skip" | "error";
export type RowResult = {
  row: number;
  status: RowStatus;
  key: string; // SKU (and batch)
  label: string; // product / pack name
  changes: string[];
  errors: string[];
  warnings: string[];
  flagged?: boolean; // price change over 30%
};

export type ImportSummary = {
  total: number;
  create: number;
  update: number;
  skip: number;
  error: number;
  warnings: number;
  flagged: number;
  ignoredColumns: string[];
  missingColumns: string[];
};

export type ImportOptions = {
  fileName: string;
  actor: string;
  createCategories?: boolean;
  stockMode?: "new" | "add";
};

export type ImportLinks = { products: { id: string; name: string; created: boolean }[]; variantIds: string[] };

type Op = (tx: Client, ctx: { ids: Map<string, string>; links: ImportLinks }) => Promise<void>;
type Planned = { results: RowResult[]; summary: ImportSummary; ops: { row: number; run: Op }[] };

/** Maps headings to column keys. Throws CsvError for unusable headers. */
export function mapHeader(kind: ImportKind, header: string[]) {
  const specs = COLUMNS[kind];
  const index: Record<string, number> = {};
  // Old-store exports (ORDERS, REVIEWS) repeat a meaning: every matching column, best alias first.
  const alts: Record<string, number[]> = {};
  const rank = (key: string, i: number) => specs.find((s) => s.key === key)!.aliases.indexOf(normaliseHeader(header[i]));
  const ignored: string[] = [];
  header.forEach((h, i) => {
    const n = normaliseHeader(h);
    if (!n) {
      if (h.trim()) ignored.push(h);
      return;
    }
    const spec = specs.find((s) => s.aliases.includes(n));
    if (!spec) {
      ignored.push(h);
      return;
    }
    // Old-store exports repeat a meaning (Shopify: Paid at / Created at; Judge.me: product_id / product_handle).
    // The column whose heading is higher in the alias list wins; a blank cell falls back to the next one.
    if (kind === "ORDERS" || kind === "REVIEWS") {
      (alts[spec.key] ??= []).push(i);
      alts[spec.key].sort((a, b) => rank(spec.key, a) - rank(spec.key, b));
      index[spec.key] = alts[spec.key][0];
      return;
    }
    if (spec.key in index) throw new CsvError(`Two columns mean “${spec.label}”: column ${colLetter(index[spec.key])} (“${header[index[spec.key]]}”) and column ${colLetter(i)} (“${h}”). Keep only one.`);
    index[spec.key] = i;
  });
  const keyCol = KEY_COLUMN[kind];
  if (!(keyCol in index)) {
    const label = specs.find((s) => s.key === keyCol)!.label;
    throw new CsvError(`No ${label} column found. Row 1 must have the column headings, including “${label}”. Download the template to see the expected headings.`);
  }
  return { index, ignored, alts };
}

function summarise(results: RowResult[], ignored: string[], missing: string[]): ImportSummary {
  const s: ImportSummary = { total: results.length, create: 0, update: 0, skip: 0, error: 0, warnings: 0, flagged: 0, ignoredColumns: ignored, missingColumns: missing };
  for (const r of results) {
    s[r.status]++;
    if (r.warnings.length) s.warnings++;
    if (r.flagged) s.flagged++;
  }
  return s;
}

/** Reads a row's cells by column key: undefined = column absent or blank (keep), "-" = clear. */
function reader(index: Record<string, number>, cells: string[], alts?: Record<string, number[]>) {
  return (key: string): string | undefined => {
    for (const i of alts?.[key] ?? (index[key] === undefined ? [] : [index[key]])) {
      const v = cells[i] ?? "";
      if (v !== "") return v;
    }
    return undefined;
  };
}

/** Typed field readers that collect plain-English errors for one row. */
function fieldReaders(get: (k: string) => string | undefined, specs: ColumnSpec[], errors: string[]) {
  const label = (k: string) => specs.find((s) => s.key === k)?.label ?? k;
  const isClear = (k: string, v: string | undefined) => {
    if (v !== CLEAR) return false;
    if (specs.find((s) => s.key === k)?.clearable) return true;
    errors.push(`“${label(k)}” can't be cleared. Leave the cell blank to keep the current value.`);
    return false;
  };
  return {
    text(k: string, min: number, max: number): string | null | undefined {
      const v = get(k);
      if (v === undefined) return undefined;
      if (v === CLEAR) return isClear(k, v) ? null : undefined;
      if (v.length < min) errors.push(`“${label(k)}” is too short (at least ${min} characters).`);
      else if (v.length > max) errors.push(`“${label(k)}” is too long (at most ${max} characters).`);
      else return v;
      return undefined;
    },
    money(k: string): number | null | undefined {
      const v = get(k);
      if (v === undefined) return undefined;
      if (v === CLEAR) return isClear(k, v) ? null : undefined;
      if (/^-/.test(v.replace(/[₹\s]/g, ""))) {
        errors.push(`${label(k)} can't be negative (“${v}”).`);
        return undefined;
      }
      const p = parseRupees(v);
      if (p === null) errors.push(`${label(k)} “${v}” isn't a valid amount. Use a number like 120 or 1,250.50.`);
      else if (p <= 0) errors.push(`${label(k)} must be more than ₹0.`);
      else if (p > MAX_RUPEES * 100) errors.push(`${label(k)} “${v}” is more than ₹1,00,000 — check the amount.`);
      else return p;
      return undefined;
    },
    whole(k: string, min: number, max: number, grams = false): number | undefined {
      const v = get(k);
      if (v === undefined) return undefined;
      if (v === CLEAR) return void isClear(k, v);
      const n = parseWhole(v, { grams });
      if (n === null) errors.push(`${label(k)} “${v}” must be a whole number.`);
      else if (n < min || n > max) errors.push(`${label(k)} must be between ${min.toLocaleString("en-IN")} and ${max.toLocaleString("en-IN")} (got ${n.toLocaleString("en-IN")}).`);
      else return n;
      return undefined;
    },
    yesNo(k: string): boolean | undefined {
      const v = get(k);
      if (v === undefined) return undefined;
      if (v === CLEAR) return void isClear(k, v);
      const b = parseYesNo(v);
      if (b === null) errors.push(`${label(k)} must be yes or no (got “${v}”).`);
      return b ?? undefined;
    },
  };
}

/** Rows whose SKU starts with EXAMPLE- are the template's sample rows. */
const isExampleSku = (sku: string) => sku.startsWith("EXAMPLE-");

function readSku(get: (k: string) => string | undefined, errors: string[]) {
  const raw = get("sku");
  if (!raw) {
    errors.push("SKU is missing.");
    return "";
  }
  const sku = raw.toUpperCase();
  if (!SKU_RE.test(sku)) errors.push(`SKU “${raw}” can only use letters, numbers, - and _ (up to 40 characters).`);
  else if (isExampleSku(sku)) errors.push("This is an example row from the template. Delete it before importing.");
  return sku;
}

async function findVariantsBySku(client: Client, skus: string[]) {
  const out: Awaited<ReturnType<typeof loadChunk>> = [];
  async function loadChunk(chunk: string[]) {
    return client.variant.findMany({
      where: { sku: { in: chunk } },
      include: { product: { select: { id: true, name: true, slug: true } }, tierPrices: true, batches: { select: { id: true, batchNo: true, mfgDate: true, expiryDate: true, costPaise: true, recalledAt: true, qtyOnHand: true, warehouseId: true } } },
    });
  }
  for (let i = 0; i < skus.length; i += 500) out.push(...(await loadChunk(skus.slice(i, i + 500))));
  return new Map(out.map((v) => [v.sku, v]));
}

/* ------------------------------------------------------------------ */
/* PRODUCTS                                                            */
/* ------------------------------------------------------------------ */

type ProductFields = {
  name?: string;
  slug?: string;
  category?: string;
  shortDesc?: string;
  description?: string;
  ingredients?: string;
  allergens?: string | null;
  hsnCode?: string;
  gstRatePct?: number;
  shelfLifeDays?: number;
  milletType?: string | null;
  tags?: string;
  isVeg?: boolean;
  isActive?: boolean;
};
const PRODUCT_KEYS = ["name", "slug", "category", "shortDesc", "description", "ingredients", "allergens", "hsnCode", "gstRatePct", "shelfLifeDays", "milletType", "tags", "isVeg", "isActive"] as const;
const PRODUCT_LABEL: Record<(typeof PRODUCT_KEYS)[number], string> = {
  name: "name", slug: "slug", category: "category", shortDesc: "short description", description: "description", ingredients: "ingredients",
  allergens: "allergens", hsnCode: "HSN", gstRatePct: "GST %", shelfLifeDays: "shelf life", milletType: "millet type", tags: "tags", isVeg: "veg", isActive: "live",
};

type VariantFields = {
  label?: string;
  netGrams?: number;
  weightGrams?: number;
  mrpPaise?: number;
  pricePaise?: number;
  costPaise?: number | null;
  lowStockAt?: number;
  casePack?: number;
  b2bMinCases?: number;
  isActive?: boolean;
};

async function planProducts(client: Client, parsed: ParsedCsv, opts: ImportOptions): Promise<Planned> {
  const specs = COLUMNS.PRODUCTS;
  const { index, ignored } = mapHeader("PRODUCTS", parsed.header);
  type Row = { row: number; sku: string; p: ProductFields; v: VariantFields; errors: string[]; warnings: string[]; group?: string; flagged?: boolean };
  const rows: Row[] = [];

  // Pass 1: read and check each row's cells on their own.
  for (const r of parsed.rows) {
    const errors: string[] = [];
    const get = reader(index, r.cells);
    const f = fieldReaders(get, specs, errors);
    const sku = readSku(get, errors);
    const p: ProductFields = {};
    const v: VariantFields = {};
    p.name = f.text("name", 2, 120) ?? undefined;
    const slug = get("slug");
    if (slug !== undefined) {
      const s = slug.toLowerCase();
      if (slug === CLEAR || !SLUG_RE.test(s) || s.length > 80) errors.push(`Slug “${slug}” can only use lowercase letters, numbers and single hyphens (e.g. ragi-noodles).`);
      else p.slug = s;
    }
    p.category = f.text("category", 2, 60) ?? undefined;
    p.shortDesc = f.text("shortDesc", 5, 300) ?? undefined;
    p.description = f.text("description", 5, 10000) ?? undefined;
    p.ingredients = f.text("ingredients", 3, 5000) ?? undefined;
    p.allergens = f.text("allergens", 2, 1000);
    const hsn = get("hsnCode");
    if (hsn !== undefined) {
      const h = hsn.replace(/\s/g, "");
      if (!/^\d{4,8}$/.test(h)) errors.push(`HSN “${hsn}” must be 4 to 8 digits.`);
      else p.hsnCode = h;
    }
    const gst = get("gstRatePct");
    if (gst !== undefined) {
      const g = Number(gst.replace(/[%\s]/g, ""));
      if (!GST_RATES.includes(g)) errors.push(`GST % must be 0, 5, 12, 18 or 28 (got “${gst}”).`);
      else p.gstRatePct = g;
    }
    p.shelfLifeDays = f.whole("shelfLifeDays", 1, 1095);
    p.milletType = f.text("milletType", 2, 60);
    if (p.milletType) p.milletType = p.milletType.toLowerCase();
    const tags = get("tags");
    if (tags !== undefined) p.tags = tags === CLEAR ? "" : tags.split(/[,;|]/).map((t) => t.trim().toLowerCase().replace(/\s+/g, "-")).filter(Boolean).join(",");
    p.isVeg = f.yesNo("isVeg");
    p.isActive = f.yesNo("isActive");

    v.label = f.text("label", 1, 60) ?? undefined;
    v.netGrams = f.whole("netGrams", 1, 100000, true);
    v.weightGrams = f.whole("weightGrams", 1, 100000, true);
    v.mrpPaise = f.money("mrpPaise") ?? undefined;
    v.pricePaise = f.money("pricePaise") ?? undefined;
    v.costPaise = f.money("costPaise");
    v.lowStockAt = f.whole("lowStockAt", 0, 100000);
    v.casePack = f.whole("casePack", 1, 10000);
    v.b2bMinCases = f.whole("b2bMinCases", 1, 10000);
    v.isActive = f.yesNo("variantActive");
    rows.push({ row: r.row, sku, p, v, errors, warnings: [] });
  }

  // Load what the file refers to.
  const skus = [...new Set(rows.map((r) => r.sku).filter(Boolean))];
  const [variants, products, categories] = await Promise.all([
    findVariantsBySku(client, skus),
    client.product.findMany({ select: { id: true, name: true, slug: true, categoryId: true, shortDesc: true, description: true, ingredients: true, allergens: true, hsnCode: true, gstRatePct: true, shelfLifeDays: true, milletType: true, tags: true, isVeg: true, isActive: true, variants: { select: { sortOrder: true } } } }),
    client.category.findMany({ select: { id: true, name: true, slug: true, sortOrder: true } }),
  ]);
  const productById = new Map(products.map((p) => [p.id, p]));
  const productBySlug = new Map(products.map((p) => [p.slug, p]));
  const productsByName = new Map<string, typeof products>();
  for (const p of products) productsByName.set(p.name.toLowerCase(), [...(productsByName.get(p.name.toLowerCase()) ?? []), p]);
  const findCategory = (ref: string) => categories.find((c) => c.slug === ref.toLowerCase() || c.name.toLowerCase() === ref.toLowerCase());

  // Pass 2: work out which product each row belongs to; duplicates in the file.
  const seenSku = new Map<string, number>();
  for (const r of rows) {
    if (!r.sku) continue;
    const prev = seenSku.get(r.sku);
    if (prev) {
      r.errors.push(`SKU ${r.sku} is also on row ${prev}. Each SKU can appear only once in the file.`);
      continue;
    }
    seenSku.set(r.sku, r.row);
    const existing = variants.get(r.sku);
    if (existing) {
      if (r.p.slug && r.p.slug !== existing.product.slug) {
        r.errors.push(`SKU ${r.sku} belongs to “${existing.product.name}” (slug ${existing.product.slug}), not ${r.p.slug}. Moving a pack size to another product isn't supported.`);
        continue;
      }
      r.group = "p:" + existing.productId;
    } else if (r.p.slug) {
      const p = productBySlug.get(r.p.slug);
      r.group = p ? "p:" + p.id : "new:" + r.p.slug;
    } else if (r.p.name) {
      const same = productsByName.get(r.p.name.toLowerCase()) ?? [];
      if (same.length > 1) r.errors.push(`More than one product is called “${r.p.name}”. Add a Slug column to say which one.`);
      else if (same.length === 1) r.group = "p:" + same[0].id;
      else {
        const base = slugify(r.p.name);
        if (!base) r.errors.push(`Can't make a web address from the name “${r.p.name}”. Add a Slug.`);
        else r.group = "new:" + base;
      }
    } else if (r.errors.length === 0) {
      r.errors.push(`SKU ${r.sku} is new. Add the product name (or the slug of an existing product) so we know which product it belongs to.`);
    }
  }

  // Pass 3: merge product-level values per product; conflicting rows are errors.
  type Group = { key: string; rows: Row[]; fields: ProductFields; from: Partial<Record<keyof ProductFields, number>>; productId?: string; newSlug?: string; categoryId?: string; newCategory?: string; errors: string[]; changes: string[] };
  const groups = new Map<string, Group>();
  // Values on different rows of one product must agree (a category may be given by name or slug).
  const same = (k: string, a: unknown, b: unknown) => {
    const norm = (x: unknown) => (k === "category" ? findCategory(String(x))?.id ?? String(x).toLowerCase() : String(x ?? "").toLowerCase());
    return norm(a) === norm(b);
  };
  for (const r of rows) {
    if (!r.group) continue;
    const g = groups.get(r.group) ?? { key: r.group, rows: [], fields: {}, from: {}, errors: [], changes: [] };
    groups.set(r.group, g);
    g.rows.push(r);
    for (const k of PRODUCT_KEYS) {
      const val = r.p[k];
      if (val === undefined) continue;
      const cur = g.fields[k];
      if (cur === undefined) {
        (g.fields as Record<string, unknown>)[k] = val;
        g.from[k] = r.row;
      } else if (same(k, cur, val) === false) {
        r.errors.push(`The ${PRODUCT_LABEL[k]} differs from row ${g.from[k]} for the same product (“${short(String(val ?? "-"))}” vs “${short(String(cur ?? "-"))}”). Product details must match on every row of a product.`);
      }
    }
  }

  const takenSlugs = new Set(products.map((p) => p.slug));
  const newCategories = new Map<string, string>(); // lower name → display name
  for (const g of groups.values()) {
    const f = g.fields;
    if (f.category !== undefined) {
      const c = findCategory(f.category);
      if (c) g.categoryId = c.id;
      else if (opts.createCategories) {
        g.newCategory = f.category;
        if (!slugify(f.category)) g.errors.push(`Can't make a category from “${f.category}”.`);
        else newCategories.set(f.category.toLowerCase(), newCategories.get(f.category.toLowerCase()) ?? f.category);
      } else g.errors.push(`Category “${f.category}” doesn't exist. Create it in Categories first, or tick “Create missing categories”.`);
    }
    if (g.key.startsWith("p:")) {
      const p = productById.get(g.key.slice(2))!;
      g.productId = p.id;
      const ch = (label: string, from: unknown, to: unknown, show = true) => {
        if (String(from ?? "") !== String(to ?? "")) g.changes.push(show ? `${label}: “${short(String(from ?? "none"), 30)}” → “${short(String(to ?? "none"), 30)}”` : `${label} updated`);
      };
      if (f.name !== undefined) ch("Name", p.name, f.name);
      if (g.categoryId && g.categoryId !== p.categoryId) g.changes.push(`Category → ${categories.find((c) => c.id === g.categoryId)!.name}`);
      if (g.newCategory) g.changes.push(`Category → ${g.newCategory} (new category)`);
      if (f.shortDesc !== undefined) ch("Short description", p.shortDesc, f.shortDesc, false);
      if (f.description !== undefined) ch("Description", p.description, f.description, false);
      if (f.ingredients !== undefined) ch("Ingredients", p.ingredients, f.ingredients, false);
      if (f.allergens !== undefined) ch("Allergens", p.allergens, f.allergens);
      if (f.hsnCode !== undefined) ch("HSN", p.hsnCode, f.hsnCode);
      if (f.gstRatePct !== undefined) ch("GST %", p.gstRatePct, f.gstRatePct);
      if (f.shelfLifeDays !== undefined) ch("Shelf life days", p.shelfLifeDays, f.shelfLifeDays);
      if (f.milletType !== undefined) ch("Millet type", p.milletType, f.milletType);
      if (f.tags !== undefined) ch("Tags", p.tags, f.tags);
      if (f.isVeg !== undefined && f.isVeg !== p.isVeg) g.changes.push(`Veg → ${f.isVeg ? "yes" : "no"}`);
      if (f.isActive !== undefined && f.isActive !== p.isActive) g.changes.push(f.isActive ? "Product goes live" : "Product hidden from store");
    } else {
      const missing = (["name", "category", "shortDesc", "description", "ingredients", "hsnCode", "gstRatePct"] as const).filter((k) => f[k] === undefined).map((k) => PRODUCT_LABEL[k]);
      if (missing.length) g.errors.push(`New product “${f.name ?? g.key.slice(4)}” needs: ${missing.join(", ")}. Fill them on at least one of its rows.`);
      const base = f.slug ?? g.key.slice(4);
      let slug = base;
      for (let n = 2; takenSlugs.has(slug); n++) slug = `${base}-${n}`;
      takenSlugs.add(slug);
      g.newSlug = slug;
      if (f.slug === undefined && slug !== base) g.rows[0].warnings.push(`Web address will be /p/${slug} (${base} is taken).`);
      if (slug === "all") g.errors.push("“all” can't be used as a slug.");
    }
    if (g.errors.length) for (const r of g.rows) r.errors.push(...g.errors);
  }

  // Pass 4: pack size checks, results and write plan.
  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  const productTouched = new Set<string>();
  for (const r of rows) {
    const g = r.group ? groups.get(r.group) : undefined;
    const existing = variants.get(r.sku);
    const v = r.v;
    const changes: string[] = [];
    const label = existing ? `${existing.product.name} · ${existing.label}` : `${g?.fields.name ?? "?"}${v.label ? ` · ${v.label}` : ""}`;
    if (existing) {
      const mrp = v.mrpPaise ?? existing.mrpPaise;
      const price = v.pricePaise ?? existing.pricePaise;
      if (price > mrp) r.errors.push(`Price ${fmt(price)} is above MRP ${fmt(mrp)}.`);
      if (v.label !== undefined && v.label !== existing.label) changes.push(`Pack label: “${existing.label}” → “${v.label}”`);
      if (v.netGrams !== undefined && v.netGrams !== existing.netGrams) changes.push(`Net grams ${existing.netGrams} → ${v.netGrams}`);
      if (v.weightGrams !== undefined && v.weightGrams !== existing.weightGrams) changes.push(`Shipping weight ${existing.weightGrams} g → ${v.weightGrams} g`);
      if (v.mrpPaise !== undefined && v.mrpPaise !== existing.mrpPaise) changes.push(`MRP ${fmt(existing.mrpPaise)} → ${fmt(v.mrpPaise)}${pctText(pctChange(existing.mrpPaise, v.mrpPaise))}`);
      if (v.pricePaise !== undefined && v.pricePaise !== existing.pricePaise) changes.push(`Price ${fmt(existing.pricePaise)} → ${fmt(v.pricePaise)}${pctText(pctChange(existing.pricePaise, v.pricePaise))}`);
      if (v.costPaise !== undefined && v.costPaise !== existing.costPaise) changes.push(`Cost ${fmt(existing.costPaise)} → ${fmt(v.costPaise)}`);
      if (v.lowStockAt !== undefined && v.lowStockAt !== existing.lowStockAt) changes.push(`Low-stock alert ${existing.lowStockAt} → ${v.lowStockAt}`);
      if (v.casePack !== undefined && v.casePack !== existing.casePack) changes.push(`Case pack ${existing.casePack} → ${v.casePack}`);
      if (v.b2bMinCases !== undefined && v.b2bMinCases !== existing.b2bMinCases) changes.push(`B2B min cases ${existing.b2bMinCases} → ${v.b2bMinCases}`);
      if (v.isActive !== undefined && v.isActive !== existing.isActive) changes.push(v.isActive ? "Pack size back on sale" : "Pack size taken off sale");
      for (const [lbl, from, to] of [["Price", existing.pricePaise, v.pricePaise], ["MRP", existing.mrpPaise, v.mrpPaise]] as const) {
        const ch = to === undefined ? null : pctChange(from, to);
        if (ch !== null && Math.abs(ch) > 30) {
          r.warnings.push(`${lbl} changes by ${Math.abs(ch).toFixed(0)}% — please double-check.`);
          r.flagged = true;
        }
      }
      const cost = v.costPaise === undefined ? existing.costPaise : v.costPaise;
      if (cost && cost > price && (v.costPaise !== undefined || v.pricePaise !== undefined)) r.warnings.push(`Cost ${fmt(cost)} is above the selling price ${fmt(price)}.`);
    } else if (r.sku && g) {
      const missing = (
        [["label", "pack label"], ["netGrams", "net grams"], ["weightGrams", "shipping weight grams"], ["mrpPaise", "MRP"], ["pricePaise", "price"]] as const
      ).filter(([k]) => v[k] === undefined).map(([, l]) => l);
      if (missing.length) r.errors.push(`New pack size ${r.sku} needs: ${missing.join(", ")}.`);
      if (v.mrpPaise !== undefined && v.pricePaise !== undefined && v.pricePaise > v.mrpPaise) r.errors.push(`Price ${fmt(v.pricePaise)} is above MRP ${fmt(v.mrpPaise)}.`);
      if (v.costPaise && v.pricePaise && v.costPaise > v.pricePaise) r.warnings.push(`Cost ${fmt(v.costPaise)} is above the selling price ${fmt(v.pricePaise)}.`);
      if (v.netGrams && v.weightGrams && v.weightGrams < v.netGrams) r.warnings.push("Shipping weight is less than the net weight.");
    }

    let status: RowStatus;
    let productChanges: string[] = [];
    if (r.errors.length) status = "error";
    else {
      // Product-level changes are shown (and written) once, on the product's first good row.
      if (g && !productTouched.has(g.key)) {
        productTouched.add(g.key);
        productChanges = g.productId ? g.changes : [];
      }
      if (!existing) {
        status = "create";
        changes.unshift(g?.productId ? `New pack size for “${productById.get(g.productId)!.name}”` : `New pack size of new product “${g?.fields.name}”${g?.newSlug ? ` (/p/${g.newSlug})` : ""}`);
        if (g && !g.productId && g.newCategory && !productChanges.length && g.rows.find((x) => !x.errors.length) === r) changes.push(`Creates category “${g.newCategory}”`);
        if (g && !g.productId && g.fields.isActive !== true && g.rows.find((x) => !x.errors.length) === r) r.warnings.push("The new product will be hidden from the store until you set Live to yes.");
      } else status = changes.length || productChanges.length ? "update" : "skip";
      if (status === "skip") changes.push("No changes");
    }
    results.push({ row: r.row, status, key: r.sku, label, changes: [...productChanges, ...changes], errors: r.errors, warnings: r.warnings, flagged: r.flagged });

    if (status === "create" || status === "update") {
      const writeProduct = productChanges.length > 0 || (g !== undefined && !g.productId);
      const grp = g!;
      ops.push({
        row: r.row,
        run: async (tx, ctx) => {
          let productId = grp.productId ?? ctx.ids.get(grp.key);
          // Category (created once per file if allowed)
          let categoryId = grp.categoryId;
          if (grp.newCategory) {
            const ck = "cat:" + grp.newCategory.toLowerCase();
            categoryId = ctx.ids.get(ck);
            if (!categoryId) {
              const name = newCategories.get(grp.newCategory.toLowerCase())!;
              let slug = slugify(name);
              for (let n = 2; await tx.category.findUnique({ where: { slug }, select: { id: true } }); n++) slug = `${slugify(name)}-${n}`;
              const last = await tx.category.aggregate({ _max: { sortOrder: true } });
              const c = await tx.category.create({ data: { name, slug, sortOrder: (last._max.sortOrder ?? 0) + 1 } });
              categoryId = c.id;
              ctx.ids.set(ck, c.id);
            }
          }
          const f = grp.fields;
          if (!productId) {
            const p = await tx.product.create({
              data: {
                name: f.name!, slug: grp.newSlug!, categoryId: categoryId!, shortDesc: f.shortDesc!, description: f.description!, ingredients: f.ingredients!,
                allergens: f.allergens ?? null, hsnCode: f.hsnCode!, gstRatePct: f.gstRatePct!, shelfLifeDays: f.shelfLifeDays ?? 180,
                milletType: f.milletType ?? null, tags: f.tags ?? "", isVeg: f.isVeg ?? true, isActive: f.isActive ?? false,
              },
            });
            productId = p.id;
            ctx.ids.set(grp.key, p.id);
            ctx.links.products.push({ id: p.id, name: p.name, created: true });
          } else if (writeProduct) {
            const data: Prisma.ProductUncheckedUpdateInput = {};
            for (const k of ["name", "shortDesc", "description", "ingredients", "allergens", "hsnCode", "gstRatePct", "shelfLifeDays", "milletType", "tags", "isVeg", "isActive"] as const) {
              if (f[k] !== undefined) (data as Record<string, unknown>)[k] = f[k];
            }
            if (categoryId) data.categoryId = categoryId;
            const p = await tx.product.update({ where: { id: productId }, data });
            if (!ctx.links.products.some((x) => x.id === p.id)) ctx.links.products.push({ id: p.id, name: p.name, created: false });
          }
          if (existing) {
            const data: Prisma.VariantUpdateInput = {};
            for (const k of ["label", "netGrams", "weightGrams", "mrpPaise", "pricePaise", "costPaise", "lowStockAt", "casePack", "b2bMinCases", "isActive"] as const) {
              if (v[k] !== undefined) (data as Record<string, unknown>)[k] = v[k];
            }
            if (Object.keys(data).length) await tx.variant.update({ where: { id: existing.id }, data });
            if (!ctx.links.products.some((x) => x.id === existing.productId)) ctx.links.products.push({ id: existing.productId, name: existing.product.name, created: false });
            ctx.links.variantIds.push(existing.id);
          } else {
            const last = await tx.variant.aggregate({ where: { productId }, _max: { sortOrder: true } });
            const created = await tx.variant.create({
              data: {
                productId, sku: r.sku, label: v.label!, netGrams: v.netGrams!, weightGrams: v.weightGrams!, mrpPaise: v.mrpPaise!, pricePaise: v.pricePaise!,
                costPaise: v.costPaise ?? null, lowStockAt: v.lowStockAt ?? 20, casePack: v.casePack ?? 1, b2bMinCases: v.b2bMinCases ?? 1, isActive: v.isActive ?? true,
                sortOrder: last._max.sortOrder == null ? 0 : last._max.sortOrder + 1,
              },
            });
            ctx.links.variantIds.push(created.id);
            if (!ctx.links.products.some((x) => x.id === productId)) {
              const p = productById.get(productId)!;
              ctx.links.products.push({ id: productId, name: p.name, created: false });
            }
          }
        },
      });
    }
  }
  const missing = specs.filter((s) => s.required === "always" && !(s.key in index)).map((s) => s.label);
  return { results, summary: summarise(results, ignored, missing), ops };
}

/* ------------------------------------------------------------------ */
/* PRICES                                                              */
/* ------------------------------------------------------------------ */

async function planPrices(client: Client, parsed: ParsedCsv): Promise<Planned> {
  const specs = COLUMNS.PRICES;
  const { index, ignored } = mapHeader("PRICES", parsed.header);
  const priceCols = ["mrpPaise", "pricePaise", "costPaise", ...TIER_KEYS.map((t) => `tier_${t}`)];
  if (!priceCols.some((k) => k in index)) throw new CsvError("No price columns found. Add at least one of: MRP ₹, Price ₹, Cost ₹, or a tier price column.");
  const skus = [...new Set(parsed.rows.map((r) => (r.cells[index.sku] ?? "").toUpperCase()).filter(Boolean))];
  const variants = await findVariantsBySku(client, skus);
  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  const seen = new Map<string, number>();

  for (const r of parsed.rows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const changes: string[] = [];
    let flagged = false;
    const get = reader(index, r.cells);
    const f = fieldReaders(get, specs, errors);
    const sku = readSku(get, errors);
    const mrp = f.money("mrpPaise") ?? undefined;
    const price = f.money("pricePaise") ?? undefined;
    const cost = f.money("costPaise");
    const tiers = Object.fromEntries(TIER_KEYS.map((t) => [t, f.money(`tier_${t}`)])) as Record<(typeof TIER_KEYS)[number], number | null | undefined>;
    const v = sku ? variants.get(sku) : undefined;
    if (sku && seen.has(sku)) errors.push(`SKU ${sku} is also on row ${seen.get(sku)}. Each SKU can appear only once in the file.`);
    else if (sku) seen.set(sku, r.row);
    if (sku && !v && !errors.length) errors.push(`No pack size has SKU ${sku}. Check the SKU, or add it with a Products import.`);
    if (v) {
      const newMrp = mrp ?? v.mrpPaise;
      const newPrice = price ?? v.pricePaise;
      if (newPrice > newMrp) errors.push(`Price ${fmt(newPrice)} is above MRP ${fmt(newMrp)}.`);
      const big = (label: string, from: number, to: number) => {
        const pc = pctChange(from, to);
        changes.push(`${label} ${fmt(from)} → ${fmt(to)}${pctText(pc)}`);
        if (pc !== null && Math.abs(pc) > 30) {
          flagged = true;
          warnings.push(`${label} changes by ${Math.abs(pc).toFixed(0)}% — please double-check.`);
        }
      };
      if (mrp !== undefined && mrp !== v.mrpPaise) big("MRP", v.mrpPaise, mrp);
      if (price !== undefined && price !== v.pricePaise) big("Price", v.pricePaise, price);
      if (cost !== undefined && cost !== v.costPaise) {
        if (cost !== null && v.costPaise) big("Cost", v.costPaise, cost);
        else changes.push(`Cost ${fmt(v.costPaise)} → ${fmt(cost)}`);
      }
      const finalCost = cost === undefined ? v.costPaise : cost;
      if (finalCost && finalCost > newPrice && (cost !== undefined || price !== undefined)) warnings.push(`Cost ${fmt(finalCost)} is above the selling price ${fmt(newPrice)}.`);
      for (const t of TIER_KEYS) {
        const nv = tiers[t];
        if (nv === undefined) continue;
        const old = v.tierPrices.find((x) => x.tier === t)?.pricePaise ?? null;
        if (nv !== null && nv > newMrp) errors.push(`${TIER_LABEL[t]} price ${fmt(nv)} is above MRP ${fmt(newMrp)}.`);
        else if (nv !== null && nv > newPrice) warnings.push(`${TIER_LABEL[t]} price ${fmt(nv)} is above the shop price ${fmt(newPrice)}.`);
        if (nv === old) continue;
        if (old !== null && nv !== null) big(`${TIER_LABEL[t]} price`, old, nv);
        else changes.push(nv === null ? `${TIER_LABEL[t]} price ${fmt(old)} removed (tier discount applies)` : `${TIER_LABEL[t]} price set to ${fmt(nv)}`);
      }
    }
    const status: RowStatus = errors.length ? "error" : changes.length ? "update" : "skip";
    if (status === "skip") changes.push("No changes");
    results.push({ row: r.row, status, key: sku, label: v ? `${v.product.name} · ${v.label}` : "", changes, errors, warnings, flagged });
    if (status === "update" && v) {
      ops.push({
        row: r.row,
        run: async (tx, ctx) => {
          const data: Prisma.VariantUpdateInput = {};
          if (mrp !== undefined) data.mrpPaise = mrp;
          if (price !== undefined) data.pricePaise = price;
          if (cost !== undefined) data.costPaise = cost;
          if (Object.keys(data).length) await tx.variant.update({ where: { id: v.id }, data });
          for (const t of TIER_KEYS) {
            const nv = tiers[t];
            if (nv === undefined) continue;
            if (nv === null) await tx.tierPrice.deleteMany({ where: { variantId: v.id, tier: t } });
            else await tx.tierPrice.upsert({ where: { variantId_tier: { variantId: v.id, tier: t } }, update: { pricePaise: nv }, create: { variantId: v.id, tier: t, pricePaise: nv } });
          }
          ctx.links.variantIds.push(v.id);
          if (!ctx.links.products.some((x) => x.id === v.productId)) ctx.links.products.push({ id: v.productId, name: v.product.name, created: false });
        },
      });
    }
  }
  return { results, summary: summarise(results, ignored, []), ops };
}

/* ------------------------------------------------------------------ */
/* STOCK                                                               */
/* ------------------------------------------------------------------ */

async function planStock(client: Client, parsed: ParsedCsv, opts: ImportOptions): Promise<Planned> {
  const specs = COLUMNS.STOCK;
  const mode = opts.stockMode ?? "new";
  const { index, ignored } = mapHeader("STOCK", parsed.header);
  const needed = ["batchNo", "qty", ...(mode === "new" ? ["mfgDate", "expiryDate"] : [])];
  const missingCols = needed.filter((k) => !(k in index)).map((k) => specs.find((s) => s.key === k)!.label);
  if (missingCols.length) throw new CsvError(`Missing column${missingCols.length > 1 ? "s" : ""}: ${missingCols.join(", ")}. Download the template to see the expected headings.`);
  const skus = [...new Set(parsed.rows.map((r) => (r.cells[index.sku] ?? "").toUpperCase()).filter(Boolean))];
  const variants = await findVariantsBySku(client, skus);
  const today = new Date();
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  const seen = new Map<string, number>();
  const note = `CSV import ${opts.fileName}`.slice(0, 200);

  for (const r of parsed.rows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const changes: string[] = [];
    const get = reader(index, r.cells);
    const f = fieldReaders(get, specs, errors);
    const sku = readSku(get, errors);
    const batchRaw = get("batchNo");
    const batchNo = (batchRaw ?? "").toUpperCase().replace(/\s+/g, " ");
    if (!batchRaw) errors.push("Batch number is missing.");
    else if (!BATCH_RE.test(batchNo)) errors.push(`Batch number “${batchRaw}” can only use letters, numbers, spaces and / . - _ (up to 40 characters).`);
    const qtyRaw = get("qty");
    const qty = f.whole("qty", 1, 1_000_000);
    if (qtyRaw === undefined) errors.push("Quantity is missing.");
    const cost = f.money("costPaise") ?? undefined;
    const date = (k: "mfgDate" | "expiryDate", label: string) => {
      const s = get(k);
      if (s === undefined) return undefined;
      const d = parseDate(s);
      if (typeof d === "string") {
        errors.push(`${label}: ${d}.`);
        return undefined;
      }
      return d;
    };
    const mfg = date("mfgDate", "Mfg date");
    const exp = date("expiryDate", "Expiry date");
    const v = sku ? variants.get(sku) : undefined;
    const dupKey = `${sku}|${batchNo}`;
    if (sku && batchNo && seen.has(dupKey)) errors.push(`Batch ${batchNo} of ${sku} is also on row ${seen.get(dupKey)}. Combine them into one row.`);
    else if (sku && batchNo) seen.set(dupKey, r.row);
    if (sku && !v && !isExampleSku(sku)) errors.push(`No pack size has SKU ${sku}. Add it with a Products import first.`);
    const existing = v?.batches.find((b) => b.batchNo === batchNo && b.warehouseId === MAIN_WAREHOUSE_ID); // imports go to the main warehouse

    if (v && batchNo && !errors.length) {
      if (existing && mode === "new") {
        errors.push(`Batch ${batchNo} is already recorded for ${sku}. Use a different batch number, or choose “Add to existing batch” to top it up.`);
      } else if (existing) {
        if (existing.recalledAt) errors.push(`Batch ${batchNo} is recalled, so stock can't be added to it.`);
        if (mfg && +mfg !== +existing.mfgDate) warnings.push("Mfg date differs from the existing batch; the existing date is kept.");
        if (exp && +exp !== +existing.expiryDate) warnings.push("Expiry date differs from the existing batch; the existing date is kept.");
        if (cost !== undefined && existing.costPaise != null && cost !== existing.costPaise) warnings.push(`Cost differs from the batch's cost ${fmt(existing.costPaise)}; the existing cost is kept.`);
        if (existing.expiryDate.getTime() <= todayUtc) errors.push(`Batch ${batchNo} has already expired.`);
        if (qty) changes.push(`Add ${qty.toLocaleString("en-IN")} units to batch ${batchNo} (${existing.qtyOnHand.toLocaleString("en-IN")} → ${(existing.qtyOnHand + qty).toLocaleString("en-IN")} on hand)`);
      } else {
        if (!mfg && !get("mfgDate")) errors.push("Mfg date is missing.");
        if (!exp && !get("expiryDate")) errors.push("Expiry date is missing.");
        if (mfg && exp) {
          if (+exp <= +mfg) errors.push("Expiry date must be after the mfg date.");
          else if (+exp <= todayUtc) errors.push("This batch has already expired.");
          else if (+exp - todayUtc < 30 * 86400000) warnings.push("Expires within 30 days.");
          if (+mfg > todayUtc + 86400000) errors.push("Mfg date is in the future.");
        }
        if (qty) changes.push(`Receive ${qty.toLocaleString("en-IN")} units as new batch ${batchNo}${exp ? `, expiry ${exp.toISOString().slice(0, 10).split("-").reverse().join("/")}` : ""}${cost ? ` at ${fmt(cost)}/unit` : ""}`);
      }
    }
    const status: RowStatus = errors.length ? "error" : existing ? "update" : "create";
    results.push({ row: r.row, status, key: batchNo ? `${sku} / ${batchNo}` : sku, label: v ? `${v.product.name} · ${v.label}` : "", changes, errors, warnings });
    if (status !== "error" && v && qty) {
      ops.push({
        row: r.row,
        run: async (tx, ctx) => {
          if (existing) {
            await tx.batch.update({ where: { id: existing.id }, data: { qtyOnHand: { increment: qty }, qtyReceived: { increment: qty }, ...(cost && existing.costPaise == null ? { costPaise: cost } : {}) } });
            await tx.stockMovement.create({ data: { batchId: existing.id, qty, reason: "RECEIVE", actor: opts.actor, note: `${note} · added to existing batch` } });
          } else {
            await ensureMainWarehouse(tx); // a new store may not have it yet
            const b = await tx.batch.create({ data: { variantId: v.id, batchNo, mfgDate: mfg!, expiryDate: exp!, qtyReceived: qty, qtyOnHand: qty, costPaise: cost ?? null } });
            await tx.stockMovement.create({ data: { batchId: b.id, qty, reason: "RECEIVE", actor: opts.actor, note: cost ? `${note} · cost ₹${(cost / 100).toFixed(2)} per unit` : note } });
          }
          ctx.links.variantIds.push(v.id);
          if (!ctx.links.products.some((x) => x.id === v.productId)) ctx.links.products.push({ id: v.productId, name: v.product.name, created: false });
        },
      });
    }
  }
  return { results, summary: summarise(results, ignored, []), ops };
}

/* ------------------------------------------------------------------ */
/* CUSTOMERS                                                           */
/* ------------------------------------------------------------------ */

const STATE_CODES: Record<string, string> = {
  AN: "Andaman and Nicobar Islands", AP: "Andhra Pradesh", AR: "Arunachal Pradesh", AS: "Assam", BR: "Bihar", CH: "Chandigarh", CT: "Chhattisgarh", CG: "Chhattisgarh",
  DN: "Dadra and Nagar Haveli and Daman and Diu", DD: "Dadra and Nagar Haveli and Daman and Diu", DL: "Delhi", GA: "Goa", GJ: "Gujarat", HR: "Haryana", HP: "Himachal Pradesh",
  JK: "Jammu and Kashmir", JH: "Jharkhand", KA: "Karnataka", KL: "Kerala", LA: "Ladakh", LD: "Lakshadweep", MP: "Madhya Pradesh", MH: "Maharashtra", MN: "Manipur",
  ML: "Meghalaya", MZ: "Mizoram", NL: "Nagaland", OR: "Odisha", OD: "Odisha", PY: "Puducherry", PB: "Punjab", RJ: "Rajasthan", SK: "Sikkim", TN: "Tamil Nadu",
  TG: "Telangana", TS: "Telangana", TR: "Tripura", UP: "Uttar Pradesh", UT: "Uttarakhand", UK: "Uttarakhand", WB: "West Bengal",
};

/** "tamil nadu", "TN", "Tamilnadu", "Orissa" → the name used at checkout, or null. */
export function matchState(raw: string): string | null {
  const t = raw.trim();
  const code = STATE_CODES[t.toUpperCase().replace(/^IN-/, "")];
  if (code && INDIAN_STATES.includes(code)) return code;
  const flat = (x: string) => x.toLowerCase().replace(/&/g, "and").replace(/[^a-z]/g, "");
  const aliases: Record<string, string> = { orissa: "Odisha", pondicherry: "Puducherry", newdelhi: "Delhi", nctofdelhi: "Delhi", uttaranchal: "Uttarakhand" };
  const f = flat(t);
  return INDIAN_STATES.find((s) => flat(s) === f) ?? (aliases[f] && INDIAN_STATES.includes(aliases[f]) ? aliases[f] : null);
}

/** Same rule as login (src/lib/auth/auth.ts normalisePhone): 10 digits starting 6-9, +91 / 0 prefix dropped. */
export function importPhone(raw: string) {
  const digits = raw.replace(/\.0+$/, "").replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function planCustomers(client: Client, parsed: ParsedCsv): Promise<Planned> {
  const specs = COLUMNS.CUSTOMERS;
  const { index, ignored } = mapHeader("CUSTOMERS", parsed.header);
  const phones = [...new Set(parsed.rows.map((r) => importPhone(r.cells[index.phone] ?? "")).filter((p): p is string => !!p))];
  const existing = new Map<string, { id: string; name: string | null; email: string | null; role: string; marketingOptOut: boolean; addresses: { line1: string; pincode: string; isDefault: boolean }[] }>();
  for (let i = 0; i < phones.length; i += 500) {
    const chunk = await client.user.findMany({
      where: { phone: { in: phones.slice(i, i + 500) } },
      select: { id: true, phone: true, name: true, email: true, role: true, marketingOptOut: true, addresses: { select: { line1: true, pincode: true, isDefault: true } } },
    });
    for (const u of chunk) existing.set(u.phone, u);
  }
  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  const seen = new Map<string, number>();

  for (const r of parsed.rows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const changes: string[] = [];
    const get = reader(index, r.cells);
    const f = fieldReaders(get, specs, errors);
    const rawPhone = get("phone");
    const phone = rawPhone ? importPhone(rawPhone) : null;
    if (!rawPhone) errors.push("Mobile number is missing.");
    else if (!phone) errors.push(`“${rawPhone}” isn't a 10-digit Indian mobile number.`);
    else if (seen.has(phone)) errors.push(`${phone} is also on row ${seen.get(phone)}. Keep one row per customer.`);
    if (phone && !seen.has(phone)) seen.set(phone, r.row);

    const joined = [get("firstName"), get("lastName")].filter(Boolean).join(" ").trim();
    const name = f.text("name", 2, 80) ?? (joined ? (joined.length >= 2 && joined.length <= 80 ? joined : (errors.push("Name must be 2 to 80 characters."), undefined)) : undefined);
    const emailRaw = get("email");
    const email = emailRaw && emailRaw !== CLEAR ? emailRaw.toLowerCase() : undefined;
    if (email && (email.length > 120 || !EMAIL_RE.test(email))) errors.push(`Email “${emailRaw}” doesn't look right.`);
    const mk = get("marketing");
    const marketing = mk === undefined ? undefined : parseYesNo(mk);
    if (mk !== undefined && marketing === null) errors.push(`Marketing consent “${mk}” should be yes or no.`);

    const a = { line1: get("line1"), line2: get("line2"), city: get("city"), state: get("state"), pincode: get("pincode") };
    const anyAddr = Object.values(a).some(Boolean);
    let address: { name: string; phone: string; line1: string; line2: string | null; city: string; state: string; pincode: string } | null = null;
    if (anyAddr) {
      const state = a.state ? matchState(a.state) : null;
      const pin = (a.pincode ?? "").replace(/\s/g, "").replace(/\.0+$/, "");
      const missing = [!a.line1 && "Address line 1", !a.city && "City", !a.state && "State", !a.pincode && "Pincode"].filter(Boolean);
      if (missing.length) warnings.push(`Address not saved: ${missing.join(", ")} missing.`);
      else if (a.line1!.length < 5) warnings.push("Address not saved: address line 1 is too short.");
      else if (!state) warnings.push(`Address not saved: “${a.state}” isn't an Indian state we recognise.`);
      else if (!/^[1-9]\d{5}$/.test(pin)) warnings.push(`Address not saved: “${a.pincode}” isn't a 6-digit pincode.`);
      else address = { name: (name ?? existing.get(phone ?? "")?.name ?? "Customer").slice(0, 80), phone: phone ?? "", line1: a.line1!.slice(0, 160), line2: a.line2?.slice(0, 160) || null, city: a.city!.slice(0, 60), state, pincode: pin };
    }

    const u = phone ? existing.get(phone) : undefined;
    if (u && u.role !== "CUSTOMER") errors.push(`${phone} belongs to a staff or business login, so it isn't changed by a customer import.`);
    const data: { name?: string; email?: string; marketingOptOut?: boolean } = {};
    if (u) {
      if (name && name !== u.name) { data.name = name; changes.push(u.name ? `Name ${u.name} → ${name}` : `Name set to ${name}`); }
      if (email && email !== u.email) { data.email = email; changes.push(u.email ? `Email ${u.email} → ${email}` : `Email set to ${email}`); }
      // Only ever turn offers off from an import: consent to marketing is given by the customer, not by a file.
      if (marketing === false && !u.marketingOptOut) { data.marketingOptOut = true; changes.push("Marketing turned off"); }
      if (address && u.addresses.some((x) => x.line1.toLowerCase() === address!.line1.toLowerCase() && x.pincode === address!.pincode)) address = null;
    } else if (phone) {
      changes.push(`New customer ${phone}${name ? ` · ${name}` : ""}${email ? ` · ${email}` : ""}`);
      changes.push(marketing ? "Offers allowed (consent given in the old store)" : "No offers until they agree");
    }
    if (address) changes.push(`Address: ${address.line1}, ${address.city} ${address.pincode}`);

    const status: RowStatus = errors.length ? "error" : !u ? "create" : changes.length ? "update" : "skip";
    if (status === "skip") changes.push("No changes");
    results.push({ row: r.row, status, key: phone ?? rawPhone ?? "", label: name ?? u?.name ?? "", changes, errors, warnings });
    if ((status === "create" || status === "update") && phone) {
      ops.push({
        row: r.row,
        run: async (tx) => {
          const user = u
            ? Object.keys(data).length ? await tx.user.update({ where: { id: u.id }, data, select: { id: true } }) : { id: u.id }
            : await tx.user.create({ data: { phone, name: name ?? null, email: email ?? null, marketingOptOut: !marketing }, select: { id: true } });
          if (address) {
            const hasDefault = u ? u.addresses.some((x) => x.isDefault) : false;
            await tx.address.create({ data: { ...address, userId: user.id, isDefault: !hasDefault } });
          }
        },
      });
    }
  }
  return { results, summary: summarise(results, ignored, []), ops };
}

/* ------------------------------------------------------------------ */
/* ORDERS (past orders from the old store) and REVIEWS                 */
/* ------------------------------------------------------------------ */

/** Shopify's "2025-03-05 14:22:10 +0530" → a date parseDate understands. */
export function historyDate(raw: string): Date | string {
  return parseDate(raw.trim().replace(/\s*[+-]\d{2}:?\d{2}$/, "").replace(/\s+UTC$/i, ""));
}

/** One cell may hold "Ragi Noodles × 2"; separate rows give name + qty. */
export function itemText(name: string, qty: number) {
  return qty > 1 ? `${name} × ${qty}` : name;
}

async function planOrders(client: Client, parsed: ParsedCsv): Promise<Planned> {
  const { index, ignored, alts } = mapHeader("ORDERS", parsed.header);
  const missing = ["number", "date", "phone"].filter((k) => !(k in index)).map((k) => COLUMNS.ORDERS.find((c) => c.key === k)!.label);
  // Group rows by order number: the first row carries date, phone and total; later rows add items.
  type G = { rows: number[]; number: string; date?: string; phone?: string; customer?: string; total?: string; status?: string; items: string[]; badQty: string[] };
  const groups = new Map<string, G>();
  for (const r of parsed.rows) {
    const get = reader(index, r.cells, alts);
    const number = (get("number") ?? "").slice(0, 40);
    const key = number || `row ${r.row}`;
    const g = groups.get(key) ?? { rows: [], number, items: [], badQty: [] };
    g.rows.push(r.row);
    g.date ??= get("date"); g.phone ??= get("phone"); g.customer ??= get("customer"); g.total ??= get("total"); g.status ??= get("status");
    const item = get("item");
    if (item) {
      const q = get("qty");
      const qty = q === undefined ? 1 : Number(q.replace(/\.0+$/, ""));
      if (!Number.isInteger(qty) || qty < 1 || qty > 9999) g.badQty.push(q ?? "");
      g.items.push(itemText(item.slice(0, 120), Number.isInteger(qty) && qty > 0 ? qty : 1));
    }
    groups.set(key, g);
  }
  const numbers = [...groups.values()].map((g) => g.number).filter(Boolean);
  const done = new Set((await client.legacyOrder.findMany({ where: { number: { in: numbers } }, select: { number: true } })).map((o) => o.number));
  const phones = [...new Set([...groups.values()].map((g) => importPhone(g.phone ?? "")).filter((p): p is string => !!p))];
  const users = new Map((await client.user.findMany({ where: { phone: { in: phones } }, select: { id: true, phone: true, role: true } })).map((u) => [u.phone, u]));

  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  const newUsers = new Map<string, string | null>(); // phone → name, created once per file
  for (const g of groups.values()) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const row = g.rows[0];
    if (!g.number) errors.push("Order number is missing.");
    const when = g.date ? historyDate(g.date) : "Order date is missing.";
    if (typeof when === "string") errors.push(when);
    else if (when.getTime() > Date.now() + 86400000) errors.push("Order date is in the future.");
    const phone = g.phone ? importPhone(g.phone) : null;
    if (!g.phone) errors.push("Mobile number is missing.");
    else if (!phone) errors.push(`“${g.phone}” isn't a 10-digit Indian mobile number.`);
    const total = g.total ? parseRupees(g.total) : 0;
    if (total === null) errors.push(`Total “${g.total}” isn't an amount in rupees.`);
    if (g.badQty.length) warnings.push(`Quantity ${g.badQty.map((q) => `“${q}”`).join(", ")} isn't a whole number; counted as 1.`);
    if (!g.items.length) warnings.push("No items listed.");
    const u = phone ? users.get(phone) : undefined;
    if (u && u.role !== "CUSTOMER") errors.push(`${phone} belongs to a staff or business login.`);
    const dup = g.number && done.has(g.number);
    const items = g.items.join("; ").slice(0, 2000);
    const status: RowStatus = errors.length ? "error" : dup ? "skip" : "create";
    const changes = status === "skip" ? ["Already imported"] : status === "create" ? [`${g.number} · ${typeof when === "string" ? "" : when.toISOString().slice(0, 10)} · ₹${((total ?? 0) / 100).toLocaleString("en-IN")}${u ? "" : " · new customer"}`, ...(items ? [items] : [])] : [];
    if (g.rows.length > 1) warnings.push(`Rows ${g.rows.join(", ")} are one order.`);
    results.push({ row, status, key: g.number, label: g.customer ?? phone ?? "", changes, errors, warnings });
    if (status === "create" && phone && typeof when !== "string") {
      if (!u && !newUsers.has(phone)) newUsers.set(phone, g.customer && g.customer.length >= 2 ? g.customer.slice(0, 80) : null);
      ops.push({
        row,
        run: async (tx) => {
          let userId = u?.id;
          if (!userId) {
            const found = await tx.user.findUnique({ where: { phone }, select: { id: true } });
            userId = found?.id ?? (await tx.user.create({ data: { phone, name: newUsers.get(phone) ?? null, marketingOptOut: true }, select: { id: true } })).id;
          }
          await tx.legacyOrder.create({ data: { userId, number: g.number, placedAt: when, totalPaise: total ?? 0, status: g.status?.slice(0, 40) || null, items } });
        },
      });
    }
  }
  return { results, summary: summarise(results, ignored, missing), ops };
}

/** Judge.me "curated" (ok / not-yet / spam), "published", or yes/no. Blank or unknown = shown. */
export function reviewShown(raw: string | undefined) {
  if (raw === undefined) return true;
  const v = raw.trim().toLowerCase().replace(/[\s_]+/g, "-");
  if (["not-yet", "pending", "unpublished", "hidden", "spam", "rejected", "draft"].includes(v)) return false;
  if (["ok", "published", "approved", "visible"].includes(v)) return true;
  return parseYesNo(raw) ?? true;
}

async function planReviews(client: Client, parsed: ParsedCsv): Promise<Planned> {
  const { index, ignored, alts } = mapHeader("REVIEWS", parsed.header);
  const missing = ["product", "rating", "body"].filter((k) => !(k in index)).map((k) => COLUMNS.REVIEWS.find((c) => c.key === k)!.label);
  const products = await client.product.findMany({ select: { id: true, name: true, slug: true, variants: { select: { sku: true } } } });
  const findProduct = (raw: string) => {
    const t = raw.trim(), lo = t.toLowerCase();
    return products.find((p) => p.slug === lo || p.id === t || p.variants.some((v) => v.sku.toUpperCase() === t.toUpperCase()))
      ?? products.find((p) => p.name.toLowerCase() === lo) ?? products.find((p) => slugify(p.name) === slugify(t));
  };
  const existing = await client.review.findMany({ where: { importedFrom: { not: null } }, select: { productId: true, body: true } });
  const seenBodies = new Set(existing.map((r) => `${r.productId}|${r.body.trim().toLowerCase()}`));
  const phones = parsed.rows.map((r) => importPhone(reader(index, r.cells, alts)("phone") ?? "")).filter((p): p is string => !!p);
  const emails = parsed.rows.map((r) => (reader(index, r.cells, alts)("email") ?? "").toLowerCase()).filter((e) => EMAIL_RE.test(e));
  const byPhone = new Map((await client.user.findMany({ where: { phone: { in: phones } }, select: { id: true, phone: true } })).map((u) => [u.phone, u.id]));
  const byEmail = new Map((await client.user.findMany({ where: { role: "CUSTOMER", email: { in: emails } }, select: { id: true, email: true } })).map((u) => [u.email!.toLowerCase(), u.id]));

  const results: RowResult[] = [];
  const ops: Planned["ops"] = [];
  for (const r of parsed.rows) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const get = reader(index, r.cells, alts);
    const raw = get("product") ?? "";
    const p = raw ? findProduct(raw) : undefined;
    if (!raw) errors.push("Product is missing.");
    else if (!p) errors.push(`No product matches “${raw}” (by SKU, web address or name).`);
    const rating = Number((get("rating") ?? "").replace(/\.0+$/, ""));
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.push(`Rating “${get("rating") ?? ""}” should be 1 to 5.`);
    const body = (get("body") ?? "").slice(0, 2000);
    if (body.length < 3) errors.push("Review text is missing or too short.");
    const title = get("title")?.slice(0, 120) || null;
    const name = get("name")?.slice(0, 80) || null;
    const d = get("date");
    const when = d ? historyDate(d) : new Date();
    if (typeof when === "string") warnings.push(`${when}; today's date is used.`);
    const ap = get("approved");
    const shown = reviewShown(ap);
    const phone = importPhone(get("phone") ?? "");
    const email = (get("email") ?? "").toLowerCase();
    const userId = (phone && byPhone.get(phone)) || (email && byEmail.get(email)) || null;
    const dup = p && seenBodies.has(`${p.id}|${body.trim().toLowerCase()}`);
    if (p && !dup) seenBodies.add(`${p.id}|${body.trim().toLowerCase()}`);
    const status: RowStatus = errors.length ? "error" : dup ? "skip" : "create";
    const changes = status === "skip" ? ["Already imported"] : status === "create" ? [`${"★".repeat(rating)} on ${p!.name}${shown ? "" : " (waiting for approval)"}${userId ? " · linked to the customer" : ""}`] : [];
    results.push({ row: r.row, status, key: raw, label: name ?? "", changes, errors, warnings });
    if (status === "create") {
      ops.push({
        row: r.row,
        run: async (tx) => {
          // Reviews need an account: an unknown reviewer gets a placeholder that can never log in (phone "imported:…").
          const uid = userId ?? (await tx.user.create({ data: { phone: `imported:${crypto.randomUUID().slice(0, 12)}`, name, marketingOptOut: true }, select: { id: true } })).id;
          await tx.review.create({ data: { productId: p!.id, userId: uid, rating, title, body, approved: shown, importedFrom: "Old store", createdAt: typeof when === "string" ? new Date() : when } });
        },
      });
    }
  }
  return { results, summary: summarise(results, ignored, missing), ops };
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

function plan(kind: ImportKind, client: Client, parsed: ParsedCsv, opts: ImportOptions) {
  if (kind === "PRODUCTS") return planProducts(client, parsed, opts);
  if (kind === "PRICES") return planPrices(client, parsed);
  if (kind === "CUSTOMERS") return planCustomers(client, parsed);
  if (kind === "ORDERS") return planOrders(client, parsed);
  if (kind === "REVIEWS") return planReviews(client, parsed);
  return planStock(client, parsed, opts);
}

/** Checks every row without writing anything. */
export async function preview(kind: ImportKind, client: Client, parsed: ParsedCsv, opts: ImportOptions) {
  const { results, summary } = await plan(kind, client, parsed, opts);
  return { results, summary };
}

export class ImportBlocked extends Error {
  constructor(public results: RowResult[], public summary: ImportSummary) {
    super(`${summary.error} row${summary.error === 1 ? " has" : "s have"} errors`);
  }
}

/**
 * Re-checks every row and writes the changes. Pass a transaction client so the whole file is
 * all-or-nothing. Throws ImportBlocked when rows have errors and skipErrors is false.
 */
export async function apply(kind: ImportKind, tx: Client, parsed: ParsedCsv, opts: ImportOptions & { skipErrors?: boolean }) {
  const planned = await plan(kind, tx, parsed, opts);
  if (planned.summary.error > 0 && !opts.skipErrors) throw new ImportBlocked(planned.results, planned.summary);
  const ctx = { ids: new Map<string, string>(), links: { products: [], variantIds: [] } as ImportLinks };
  for (const op of planned.ops) await op.run(tx, ctx);
  ctx.links.variantIds = [...new Set(ctx.links.variantIds)];
  return { results: planned.results, summary: planned.summary, links: ctx.links };
}

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

/** Template headings and two example rows. Example SKUs start with EXAMPLE- and are refused on import. */
export function templateRows(kind: ImportKind): { header: string[]; rows: string[][] } {
  const specs = COLUMNS[kind];
  const header = specs.map((s) => s.label);
  if (kind === "PRODUCTS") return { header, rows: [specs.map((s) => s.example), specs.map((s) => s.example2 ?? "")] };
  if (kind === "PRICES") return { header: ["Product (not imported)", ...header], rows: [["Ragi Noodles · 200 g (example)", ...specs.map((s) => (s.key === "sku" ? "EXAMPLE-RAGI-200" : s.example))]] };
  if (kind === "CUSTOMERS" || kind === "ORDERS") return { header, rows: [] }; // no example row: a made-up number could be someone's real phone
  if (kind === "REVIEWS") return { header, rows: [] };
  return { header, rows: [specs.map((s) => (s.key === "sku" ? "EXAMPLE-RAGI-200" : s.example))] };
}
