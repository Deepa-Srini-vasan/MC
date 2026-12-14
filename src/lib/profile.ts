/** Choices for customer and staff profile fields. Keys are stored; labels are shown. */
export const GENDERS = { FEMALE: "Female", MALE: "Male", OTHER: "Other", UNSAID: "Prefer not to say" } as const;
export const LANGUAGES = { en: "English", ta: "தமிழ் (Tamil)", hi: "हिन्दी (Hindi)", te: "తెలుగు (Telugu)", kn: "ಕನ್ನಡ (Kannada)", ml: "മലയാളം (Malayalam)" } as const;
export const DIET_PREFS = {
  vegan: "Vegan",
  "gluten-conscious": "Gluten-conscious",
  "diabetic-friendly": "Diabetic-friendly",
  "high-protein": "High protein",
  "weight-management": "Weight management",
  "low-sugar": "Low sugar",
  "no-onion-garlic": "No onion / garlic",
} as const;
export const KIDS_AGES = { "0-2": "Under 2", "3-5": "3–5 years", "6-12": "6–12 years", "13-17": "13–17 years" } as const;

export const pickKeys = (values: FormDataEntryValue[], allowed: Record<string, string>) =>
  [...new Set(values.map(String).filter((v) => v in allowed))].join(",");

/** "YYYY-MM-DD" from a stored birthday (IST). */
export const birthdayInput = (d: Date | null) => (d ? new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10) : "");

/** Up to two initials for an avatar placeholder. */
export const initialsOf = (name: string) =>
  name.replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";
