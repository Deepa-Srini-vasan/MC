/**
 * Names customers search millets by, in English, Tamil and Hindi (plus a few dish words).
 * The first name in each group is the one we suggest in "Did you mean…".
 */
export const MILLET_SYNONYMS: string[][] = [
  ["ragi", "finger millet", "kezhvaragu", "keppai", "nachni", "mandua"],
  ["bajra", "pearl millet", "kambu", "sajje"],
  ["jowar", "sorghum", "cholam", "jola"],
  ["foxtail", "foxtail millet", "thinai", "kangni", "kakum"],
  ["little millet", "samai", "kutki", "sama"],
  ["kodo", "kodo millet", "varagu", "kodra"],
  ["barnyard", "barnyard millet", "kuthiraivali", "sanwa", "jhangora"],
  ["proso", "proso millet", "panivaragu", "chena", "barri"],
  ["black rice", "karuppu kavuni", "kavuni"],
];

/** Dish and product words that mean the same thing to shoppers. */
export const DISH_SYNONYMS: string[][] = [
  ["noodle", "noodles", "maggi"],
  ["porridge", "kanji", "kool", "koozh"],
  ["muesli", "cereal", "crunch", "flakes"],
  ["health mix", "sathu maavu", "sattu"],
];

const ALL = [...MILLET_SYNONYMS, ...DISH_SYNONYMS];

/** Lower-case letters only, doubled letters collapsed ("Raagi!" → "ragi"). */
export function normaliseTerm(s: string) {
  return s.toLowerCase().replace(/[^a-z ]/g, "").replace(/(.)\1+/g, "$1").trim();
}

/** Consonant skeleton: normalised, vowels dropped ("kezhvaragu" → "kzhvrg"). */
export function skeleton(s: string) {
  const n = normaliseTerm(s).replace(/\s+/g, "");
  return n.charAt(0) + n.slice(1).replace(/[aeiouy]/g, "");
}

/** All search terms for a query: the query itself plus every synonym of any millet/dish word in it. */
export function expandQuery(q: string) {
  const terms = new Set<string>([q.trim()]);
  const nq = normaliseTerm(q);
  const words = nq.split(/\s+/).filter(Boolean);
  for (const group of ALL) {
    const hit = group.some((name) => {
      const n = normaliseTerm(name);
      return n.includes(" ") ? nq.includes(n) : words.some((w) => w === n || (n.length >= 4 && w.startsWith(n)));
    });
    if (hit) group.forEach((t) => terms.add(t));
  }
  return [...terms].filter(Boolean);
}

function editDistance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/**
 * Forgiving match for a query that found nothing: compares each word with the synonym names and
 * the shop's own vocabulary (product names, millet types) by spelling, consonant skeleton and
 * edit distance. Returns a corrected query, or null.
 */
export function didYouMean(q: string, vocabulary: string[]) {
  const words = normaliseTerm(q).split(/\s+/).filter((w) => w.length >= 3);
  if (!words.length) return null;
  const candidates = new Map<string, string>(); // normalised word → suggestion
  for (const group of ALL) for (const name of group) for (const w of normaliseTerm(name).split(" ")) if (w.length >= 3 && w !== "millet") candidates.set(w, group[0]);
  for (const v of vocabulary) for (const w of normaliseTerm(v).split(/\s+/)) if (w.length >= 4 && !candidates.has(w)) candidates.set(w, w);

  const out: string[] = [];
  let changed = false;
  for (const w of words) {
    let best: { s: string; score: number } | null = null;
    for (const [c, s] of candidates) {
      let score = 99;
      if (c === w) score = 0;
      else if (skeleton(c) === skeleton(w)) score = 1;
      else {
        const dist = editDistance(c, w);
        if (dist <= (w.length > 5 ? 2 : 1)) score = 1 + dist;
      }
      if (score < 99 && (!best || score < best.score)) best = { s, score };
    }
    if (best) {
      out.push(best.s);
      if (best.s !== w) changed = true;
    }
  }
  return changed && out.length ? [...new Set(out)].join(" ") : null;
}
