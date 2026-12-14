/**
 * Code 128 (set B) barcodes as SVG, with no external library. Code 128 is what ordinary
 * USB / Bluetooth barcode scanners and phone cameras read, and it fits order numbers,
 * SKUs and courier AWBs (printable ASCII).
 */

// Bar/space widths for symbol values 0–106 (each adds up to 11 modules; the stop is 13).
const PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
const START_B = 104;
const STOP = 106;

/** Symbol values for text: start B, data, checksum, stop. Throws on characters Code 128-B can't hold. */
export function code128Values(text: string) {
  const data = [...text].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error(`Barcode can't contain "${ch}"`);
    return c - 32;
  });
  const checksum = data.reduce((sum, v, i) => sum + v * (i + 1), START_B) % 103;
  return [START_B, ...data, checksum, STOP];
}

/** Returns an SVG string. `module` is the narrowest bar width in px; height in px. */
export function code128Svg(text: string, { module = 2, height = 60, quiet = 10 } = {}) {
  let x = quiet * module;
  const bars: string[] = [];
  for (const v of code128Values(text)) {
    const widths = PATTERNS[v];
    for (let i = 0; i < widths.length; i++) {
      const w = Number(widths[i]) * module;
      if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="${height}"/>`);
      x += w;
    }
  }
  const width = x + quiet * module;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Barcode ${text.replace(/[<>&"]/g, "")}" shape-rendering="crispEdges"><rect width="${width}" height="${height}" fill="#fff"/><g fill="#000">${bars.join("")}</g></svg>`;
}
