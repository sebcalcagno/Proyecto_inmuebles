/**
 * Normalization helpers shared by providers, dedup and scoring.
 * The price parser is adapted from propiedades/src/lib/importer/price-parser.ts
 * (Argentine separators, k/M suffixes); real providers in stage 4 use it.
 */

export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Lowercase, accent-free, single-spaced key for comparing zone names. */
export function zoneKey(zone: string): string {
  return stripAccents(zone).toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

const STREET_PREFIXES = /^(av|avda|avenida|calle|pje|pasaje|bv|bvd|boulevard|bulevar|dr|gral|general|pres|presidente)\b\.?\s*/;
const UNIT_SUFFIX =
  /\b(piso|p|dpto|depto|departamento|dto|unidad|uf|pb|planta baja|torre|block|lote|casa)\b.*$/;

/**
 * Street + door number, without unit details, prefixes or punctuation.
 * "Av. Cabildo 2.345, 3° B" → "cabildo 2345". Returns the cleaned text when no number is found.
 */
export function normalizeAddress(address: string): string {
  let s = stripAccents(address).toLowerCase();
  s = s.split(",")[0] ?? s; // drop locality / unit after the first comma
  s = s.replace(/(\d)\.(\d{3})\b/g, "$1$2"); // 2.345 → 2345
  s = s.replace(/[°º#]/g, " ");
  s = s.replace(UNIT_SUFFIX, " ");
  s = s.replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  // Remove leading street-type prefixes, possibly repeated ("av. gral. paz")
  let prev = "";
  while (prev !== s) {
    prev = s;
    s = s.replace(STREET_PREFIXES, "");
  }
  const m = s.match(/^(.*?\D)\s*(\d{1,5})\b/);
  if (!m) return s;
  const street = (m[1] ?? "").trim();
  return `${street} ${m[2]}`;
}

export function withinPct(a: number, b: number, pct: number): boolean {
  if (a <= 0 || b <= 0) return false;
  return Math.abs(a - b) / Math.max(a, b) <= pct;
}

export type ParsedPrice = { price: number; currency: "USD" | "ARS" | "EUR" };

/** Parses "U$S 180.000", "$ 950.000", "270k", "1,2M" into a number and currency. */
export function parsePrice(input: string | null | undefined): ParsedPrice {
  const raw = (input ?? "").trim();
  const currency: ParsedPrice["currency"] = /u\$?[sd]|usd|us\$|d[oó]lar/i.test(raw)
    ? "USD"
    : /€|eur\b|euros/i.test(raw)
      ? "EUR"
      : "ARS";
  const squished = raw.replace(/\s+/g, "");
  const suffix = squished.match(/([\d.,]+)(mm|m|k)\b/i);
  const region = suffix ? suffix[1] : (squished.match(/[\d.,]+/)?.[0] ?? "");
  if (!region) return { price: 0, currency };
  let value = interpretNumber(region);
  if (suffix) value *= suffix[2]!.toLowerCase() === "k" ? 1_000 : 1_000_000;
  return { price: Number.isFinite(value) ? value : 0, currency };
}

function interpretNumber(region: string): number {
  const dots = (region.match(/\./g) ?? []).length;
  const commas = (region.match(/,/g) ?? []).length;
  if (!dots && !commas) return Number(region) || 0;
  if (dots && commas) {
    const decimal = region.lastIndexOf(".") > region.lastIndexOf(",") ? "." : ",";
    const thousand = decimal === "." ? "," : ".";
    return Number(region.split(thousand).join("").replace(decimal, ".")) || 0;
  }
  const sep = dots ? "." : ",";
  const count = dots || commas;
  if (count >= 2) return Number(region.split(sep).join("")) || 0;
  const [left = "", right = ""] = region.split(sep);
  if (right.length === 3 && left.length <= 3) return Number(left + right) || 0;
  return Number(`${left}.${right}`) || 0;
}

/** Reads "3 ambientes", "3 amb", "monoambiente". */
export function parseRooms(text: string): number | undefined {
  const s = stripAccents(text).toLowerCase();
  if (/monoambiente/.test(s)) return 1;
  const m = s.match(/(\d+)\s*(amb|ambientes)/);
  return m ? Number(m[1]) : undefined;
}

/** Reads "85 m²", "85m2", "85 mts". */
export function parseArea(text: string): number | undefined {
  const m = text.match(/(\d+(?:[.,]\d+)?)\s*(m²|m2|mts|metros)/i);
  return m ? Number(m[1]!.replace(",", ".")) : undefined;
}
