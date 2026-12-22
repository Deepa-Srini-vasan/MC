import { INDIAN_STATES } from "@/lib/core/indianStates";

/**
 * Reading the India Post "All India Pincode Directory" CSV (data.gov.in) into PincodeArea rows, and
 * choosing what to pre-fill from a pincode's post offices. Pure (no database), tested by
 * src/lib/shipping/pincodeDirectory.test.ts. The import script is scripts/database/import-pincodes.ts.
 *
 * Expected columns (names matched case-insensitively, any order): officename, pincode, officetype,
 * delivery, district (or districtname), statename. Other columns are ignored.
 */

export type PincodeRow = { pincode: string; office: string; officeType: "HO" | "SO" | "BO" | "PO"; delivery: boolean; district: string; state: string };

const SMALL = new Set(["and", "of", "the", "on", "in"]);

/** "NAMAKKAL" → "Namakkal", "PORT BLAIR" → "Port Blair"; letters inside words after ( - . are capitalised too. */
export function titleCase(s: string) {
  return s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.replace(/(^|[(\-./])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())))
    .join(" ");
}

const STATE_ALIASES: Record<string, string> = {
  "orissa": "Odisha",
  "pondicherry": "Puducherry",
  "chattisgarh": "Chhattisgarh",
  "nct of delhi": "Delhi",
  "new delhi": "Delhi",
  "dadra and nagar haveli": "Dadra and Nagar Haveli and Daman and Diu",
  "daman and diu": "Dadra and Nagar Haveli and Daman and Diu",
  "andaman and nicobar": "Andaman and Nicobar Islands",
  "jammu kashmir": "Jammu and Kashmir",
};

const key = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/^the\s+/, "").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const STATE_BY_KEY = new Map(INDIAN_STATES.map((s) => [key(s), s]));

/** The directory's state name ("TAMIL NADU", "THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU") as one of INDIAN_STATES, or null. */
export function normaliseState(raw: string): string | null {
  const k = key(raw);
  return STATE_BY_KEY.get(k) ?? STATE_ALIASES[k] ?? null;
}

/** "Tiruchengode S.O" → { name: "Tiruchengode", type: "SO" }; "Chennai G.P.O." → HO. */
export function splitOffice(raw: string): { name: string; type: PincodeRow["officeType"] } {
  const s = raw.trim().replace(/\s+/g, " ");
  const m = /^(.*?)[\s(]*\b(G\.?\s?P\.?\s?O|H\.?\s?O|S\.?\s?O|B\.?\s?O|P\.?\s?O)\.?\)?$/i.exec(s);
  if (!m || !m[1].trim()) return { name: s, type: "PO" };
  const t = m[2].replace(/[.\s]/g, "").toUpperCase();
  return { name: m[1].trim().replace(/[-,]+$/, "").trim(), type: t === "GPO" || t === "HO" ? "HO" : (t as PincodeRow["officeType"]) };
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z]/g, "");

/** Column positions for the directory's header, or the names of the missing ones. */
export function directoryColumns(header: string[]): { cols: Record<"office" | "pincode" | "type" | "delivery" | "district" | "state", number> } | { missing: string[] } {
  const h = header.map(norm);
  const find = (...names: string[]) => h.findIndex((x) => names.includes(x));
  const cols = {
    office: find("officename", "office"),
    pincode: find("pincode", "pin"),
    type: find("officetype"),
    delivery: find("delivery", "deliverystatus"),
    district: find("district", "districtname"),
    state: find("statename", "state"),
  };
  const missing = Object.entries(cols).filter(([k, v]) => v < 0 && k !== "type" && k !== "delivery").map(([k]) => k);
  return missing.length ? { missing } : { cols };
}

/** One CSV row as a PincodeRow, or the reason it was skipped. */
export function toPincodeRow(cells: string[], cols: Record<"office" | "pincode" | "type" | "delivery" | "district" | "state", number>): PincodeRow | { skip: string } {
  const pin = (cells[cols.pincode] ?? "").trim();
  if (!/^[1-9]\d{5}$/.test(pin)) return { skip: "bad pincode" };
  const state = normaliseState(cells[cols.state] ?? "");
  if (!state) return { skip: `unknown state "${(cells[cols.state] ?? "").trim()}"` };
  const office = splitOffice(cells[cols.office] ?? "");
  if (!office.name) return { skip: "no office name" };
  const typeCell = cols.type >= 0 ? (cells[cols.type] ?? "").trim().replace(/\./g, "").toUpperCase() : "";
  const type = typeCell === "HO" || typeCell === "SO" || typeCell === "BO" ? typeCell : office.type;
  const deliveryCell = cols.delivery >= 0 ? (cells[cols.delivery] ?? "").toLowerCase() : "";
  return {
    pincode: pin,
    office: titleCase(office.name),
    officeType: type,
    delivery: !/non/.test(deliveryCell),
    district: titleCase(cells[cols.district] ?? ""),
    state,
  };
}

export type PincodePlace = { pincode: string; city: string | null; district: string | null; state: string | null; areas: string[]; source: "directory" | "guess" | "none" };

const RANK: Record<string, number> = { HO: 0, SO: 1, PO: 2, BO: 3 };

/**
 * What to pre-fill from a pincode's post offices: the state (most common), the district, the town
 * (the head or sub office's name, which is normally the town; else the district) and the area names
 * (delivery offices first) to suggest for "Area, landmark".
 */
export function placeFromRows(pincode: string, rows: { office: string; officeType: string; delivery: boolean; district: string; state: string }[]): PincodePlace | null {
  if (!rows.length) return null;
  const most = (vals: string[]) => [...vals.reduce((m, v) => m.set(v, (m.get(v) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const state = most(rows.map((r) => r.state));
  const district = most(rows.map((r) => r.district).filter(Boolean));
  const sorted = [...rows].sort((a, b) => (RANK[a.officeType] ?? 9) - (RANK[b.officeType] ?? 9) || Number(b.delivery) - Number(a.delivery) || a.office.localeCompare(b.office));
  const town = sorted.find((r) => r.officeType === "HO" || r.officeType === "SO")?.office ?? null;
  const areas = [...new Set([...rows].sort((a, b) => Number(b.delivery) - Number(a.delivery) || a.office.localeCompare(b.office)).map((r) => r.office))].slice(0, 40);
  return { pincode, city: town ?? district, district, state, areas, source: "directory" };
}
