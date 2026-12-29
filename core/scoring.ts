import type { SearchCriteria } from "./criteria";
import { formatMoney } from "./criteria";
import { stripAccents, zoneKey } from "./normalize";
import { centroid, cosine } from "./vectors";

export type ScoringListing = {
  operation: string;
  propertyType: string;
  zone: string;
  price: number;
  currency: string;
  expenses: number | null;
  rooms: number | null;
  areaM2: number | null;
  garage: boolean | null;
  creditEligible: boolean | null;
  /** Vision-extracted attributes, or null when the listing hasn't been analyzed yet. */
  photoAttributes: string[] | null;
  /** Attributes the source declared; used until the photos are analyzed. */
  sourcePhotoAttributes: string[];
  embedding: number[] | null;
};

/** Converts a price into the budget currency. */
export function priceInCurrency(price: number, from: string, to: string, fxUsdArs: number): number {
  if (from === to) return price;
  if (from === "USD" && to === "ARS") return price * fxUsdArs;
  if (from === "ARS" && to === "USD") return price / fxUsdArs;
  return price;
}

/** The required criteria are hard filters: operation, zone, type and budget. */
export function passesHardFilters(c: SearchCriteria, l: ScoringListing, fxUsdArs: number): boolean {
  if (l.operation !== c.operation) return false;
  if (!c.propertyTypes.includes(l.propertyType as SearchCriteria["propertyTypes"][number])) return false;
  const zones = new Set(c.zones.map(zoneKey));
  if (!zones.has(zoneKey(l.zone))) return false;
  const price = priceInCurrency(l.price, l.currency, c.budget.currency, fxUsdArs);
  if (price > c.budget.max) return false;
  if (c.budget.min !== undefined && price < c.budget.min) return false;
  return true;
}

const SYNONYMS: Record<string, string> = {
  "luz natural": "luminoso",
  luminosa: "luminoso",
  "mucha luz": "luminoso",
  jardin: "jardin",
  verde: "jardin",
  quincho: "parrilla",
  asador: "parrilla",
  balcon: "balcon",
  ph: "estilo ph",
  "tipo ph": "estilo ph",
  piscina: "pileta",
  "para reciclar": "a reciclar",
  reciclar: "a reciclar",
  nuevo: "moderno",
  "a estrenar": "moderno",
  "cocina abierta": "cocina integrada",
  vista: "vista abierta",
};

export function attrKey(a: string): string {
  const k = stripAccents(a).toLowerCase().trim();
  return SYNONYMS[k] ?? k;
}

export function effectiveAttributes(l: ScoringListing): string[] {
  return l.photoAttributes ?? l.sourcePhotoAttributes ?? [];
}

type Component = { key: string; weight: number; value: number; label?: string };

export type ScoreResult = { score: number; reason: string; components: Component[] };

/** Stage 2 score: weighted fit of the optional criteria plus budget closeness, in [0, 1]. */
export function scoreV1(c: SearchCriteria, l: ScoringListing, fxUsdArs: number): ScoreResult {
  const comps: Component[] = [];
  const price = priceInCurrency(l.price, l.currency, c.budget.currency, fxUsdArs);
  const ratio = price / c.budget.max;
  const below = Math.round((1 - ratio) * 100);
  comps.push({
    key: "budget",
    weight: 0.25,
    value: clamp(0.6 + (1 - ratio) * (0.4 / 0.3), 0, 1),
    label: below >= 5 ? `${below}% debajo del presupuesto` : undefined,
  });
  if (c.minRooms) {
    const v = l.rooms == null ? 0.5 : l.rooms >= c.minRooms ? 1 : 0;
    comps.push({ key: "rooms", weight: 0.15, value: v, label: v === 1 ? `${l.rooms} amb.` : undefined });
  }
  if (c.minAreaM2) {
    const v = l.areaM2 == null ? 0.5 : l.areaM2 >= c.minAreaM2 ? 1 : l.areaM2 >= c.minAreaM2 * 0.9 ? 0.5 : 0;
    comps.push({ key: "area", weight: 0.15, value: v, label: v === 1 ? `${l.areaM2} m²` : undefined });
  }
  if (c.garage) {
    comps.push({ key: "garage", weight: 0.1, value: l.garage ? 1 : 0, label: l.garage ? "con cochera" : undefined });
  }
  if (c.maxExpenses !== undefined) {
    const ok = l.expenses == null || l.expenses <= c.maxExpenses;
    comps.push({
      key: "expenses",
      weight: 0.1,
      value: ok ? 1 : 0,
      label: ok ? (l.expenses == null ? "sin expensas" : `expensas ${formatMoney(l.expenses, "ARS")}`) : undefined,
    });
  }
  if (c.creditEligible) {
    comps.push({ key: "credit", weight: 0.1, value: l.creditEligible ? 1 : 0, label: l.creditEligible ? "apto crédito" : undefined });
  }
  if (c.photoAttributes?.length) {
    const have = new Set(effectiveAttributes(l).map(attrKey));
    const matched = c.photoAttributes.filter((a) => have.has(attrKey(a)));
    comps.push({
      key: "photos",
      weight: 0.25,
      value: matched.length / c.photoAttributes.length,
      label: matched.length ? joinEs(matched) : undefined,
    });
  }
  const totalWeight = comps.reduce((s, x) => s + x.weight, 0);
  const score = comps.reduce((s, x) => s + x.weight * x.value, 0) / totalWeight;
  return { score, reason: buildReason(comps), components: comps };
}

const REASON_ORDER = ["rooms", "area", "photos", "garage", "credit", "expenses", "budget"];

function buildReason(comps: Component[], extra?: string): string {
  const labels = REASON_ORDER.map((k) => comps.find((c) => c.key === k)?.label).filter((x): x is string => !!x);
  if (extra) labels.push(extra);
  if (!labels.length) return "Cumple zona, tipo y presupuesto";
  const text = labels.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type Learning = {
  likes: number[][];
  dislikes: number[][];
  profile: number[] | null;
};

export const LEARNING_WEIGHT = 0.2;

export type Ranked<T> = T & { score: number; reason: string; baseScore: number; learned: number };

/**
 * Stage 3 ranking. Starts from scoreV1 and adds a learned term from feedback:
 * similarity to the liked centroid minus similarity to the disliked centroid, plus half
 * the similarity to the preference-profile text. Embeddings of similar listings all sit
 * close together, so the term is standardized across this batch before weighting:
 * what counts is being more like the liked ones than the rest of the candidates.
 */
export function rank<T extends ScoringListing>(
  c: SearchCriteria,
  candidates: T[],
  learning: Learning | null,
  fxUsdArs: number,
): Ranked<T>[] {
  const base = candidates.map((l) => ({ l, r: scoreV1(c, l, fxUsdArs) }));
  const likeC = learning?.likes.length ? centroid(learning.likes) : null;
  const dislikeC = learning?.dislikes.length ? centroid(learning.dislikes) : null;
  const profile = learning?.profile ?? null;
  const raw = base.map(({ l }) => {
    if (!l.embedding || (!likeC && !dislikeC && !profile)) return null;
    let v = 0;
    if (likeC) v += cosine(l.embedding, likeC);
    if (dislikeC) v -= cosine(l.embedding, dislikeC);
    if (profile) v += 0.5 * cosine(l.embedding, profile);
    return v;
  });
  const present = raw.filter((x): x is number => x !== null);
  const mean = present.length ? present.reduce((a, b) => a + b, 0) / present.length : 0;
  const sd = present.length > 1 ? Math.sqrt(present.reduce((a, b) => a + (b - mean) ** 2, 0) / present.length) : 0;
  return base
    .map(({ l, r }, i) => {
      const v = raw[i];
      const z = v === null || v === undefined || sd < 1e-9 ? 0 : clamp((v - mean) / sd, -2, 2);
      const learned = LEARNING_WEIGHT * z;
      const reason = learned >= LEARNING_WEIGHT * 0.75 ? buildReason(r.components, "parecida a las que te gustaron") : r.reason;
      return { ...l, baseScore: r.score, learned, score: r.score + learned, reason };
    })
    .sort((a, b) => b.score - a.score);
}

function clamp(x: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, x));
}

function joinEs(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  return `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`;
}
