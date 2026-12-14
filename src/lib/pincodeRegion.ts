/**
 * Best-guess state (and, for a few big cities, the city) from an Indian pincode, used only to
 * pre-fill the checkout address. India Post assigns pincodes by postal circle, so the first two
 * or three digits point to a state. Border areas can be wrong, so the customer can always change
 * it, and an unknown prefix simply fills nothing. No network call, safe to use in the browser.
 */

// First 3 digits that differ from their 2-digit region.
const STATE_BY_3: Record<string, string> = {
  "160": "Chandigarh",
  "194": "Ladakh",
  "246": "Uttarakhand", "247": "Uttarakhand", "248": "Uttarakhand", "249": "Uttarakhand", "262": "Uttarakhand", "263": "Uttarakhand",
  "403": "Goa",
  "737": "Sikkim",
  "744": "Andaman and Nicobar Islands",
  "790": "Arunachal Pradesh", "791": "Arunachal Pradesh", "792": "Arunachal Pradesh",
  "793": "Meghalaya", "794": "Meghalaya",
  "795": "Manipur",
  "796": "Mizoram",
  "797": "Nagaland", "798": "Nagaland",
  "799": "Tripura",
  "813": "Jharkhand", "814": "Jharkhand", "815": "Jharkhand", "816": "Jharkhand", "822": "Jharkhand", "825": "Jharkhand",
  "826": "Jharkhand", "827": "Jharkhand", "828": "Jharkhand", "829": "Jharkhand", "831": "Jharkhand", "832": "Jharkhand",
  "833": "Jharkhand", "834": "Jharkhand", "835": "Jharkhand",
};

const STATE_BY_2: Record<string, string> = {
  "11": "Delhi",
  "12": "Haryana", "13": "Haryana",
  "14": "Punjab", "15": "Punjab", "16": "Punjab",
  "17": "Himachal Pradesh",
  "18": "Jammu and Kashmir", "19": "Jammu and Kashmir",
  "20": "Uttar Pradesh", "21": "Uttar Pradesh", "22": "Uttar Pradesh", "23": "Uttar Pradesh", "24": "Uttar Pradesh",
  "25": "Uttar Pradesh", "26": "Uttar Pradesh", "27": "Uttar Pradesh", "28": "Uttar Pradesh",
  "30": "Rajasthan", "31": "Rajasthan", "32": "Rajasthan", "33": "Rajasthan", "34": "Rajasthan",
  "36": "Gujarat", "37": "Gujarat", "38": "Gujarat", "39": "Gujarat",
  "40": "Maharashtra", "41": "Maharashtra", "42": "Maharashtra", "43": "Maharashtra", "44": "Maharashtra",
  "45": "Madhya Pradesh", "46": "Madhya Pradesh", "47": "Madhya Pradesh", "48": "Madhya Pradesh",
  "49": "Chhattisgarh",
  "50": "Telangana",
  "51": "Andhra Pradesh", "52": "Andhra Pradesh", "53": "Andhra Pradesh",
  "56": "Karnataka", "57": "Karnataka", "58": "Karnataka", "59": "Karnataka",
  "60": "Tamil Nadu", "61": "Tamil Nadu", "62": "Tamil Nadu", "63": "Tamil Nadu", "64": "Tamil Nadu",
  "67": "Kerala", "68": "Kerala", "69": "Kerala",
  "70": "West Bengal", "71": "West Bengal", "72": "West Bengal", "73": "West Bengal", "74": "West Bengal",
  "75": "Odisha", "76": "Odisha", "77": "Odisha",
  "78": "Assam",
  "80": "Bihar", "81": "Bihar", "82": "Bihar", "83": "Bihar", "84": "Bihar", "85": "Bihar",
};

// Metro prefixes that sit almost entirely inside one city. Only pre-fills an empty city field;
// district-level prefixes are left out because they span many towns.
const CITY_BY_3: Record<string, string> = {
  "110": "New Delhi", "400": "Mumbai", "411": "Pune", "560": "Bengaluru", "600": "Chennai", "500": "Hyderabad", "700": "Kolkata",
};

export function regionForPincode(pincode: string): { state: string | null; city: string | null } {
  if (!/^[1-9]\d{5}$/.test(pincode)) return { state: null, city: null };
  const p3 = pincode.slice(0, 3);
  return { state: STATE_BY_3[p3] ?? STATE_BY_2[pincode.slice(0, 2)] ?? null, city: CITY_BY_3[p3] || null };
}
