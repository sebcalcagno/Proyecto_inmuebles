import { withinPct, zoneKey } from "./normalize";

/** The fields dedup compares. Both incoming listings and existing ones fit this shape. */
export type DedupCandidate = {
  propertyId: string | null;
  operation: string;
  zone: string;
  normalizedAddress: string;
  areaM2: number | null | undefined;
  price: number;
  currency: string;
  source: string;
};

export const DEDUP_AREA_TOLERANCE = 0.05;
export const DEDUP_PRICE_TOLERANCE = 0.1;

/**
 * Same property when: same operation and zone, same street + door number, m² within 5%
 * (when both have it) and price within 10% in the same currency. A listing is never a
 * duplicate of another listing from its own source.
 * Stage 4 adds photo similarity for portals whose addresses are incomplete.
 */
export function isSameProperty(a: DedupCandidate, b: DedupCandidate): boolean {
  if (a.source === b.source) return false;
  if (a.operation !== b.operation) return false;
  if (zoneKey(a.zone) !== zoneKey(b.zone)) return false;
  if (!a.normalizedAddress || a.normalizedAddress !== b.normalizedAddress) return false;
  if (!/\d/.test(a.normalizedAddress)) return false; // no door number: too weak to merge
  if (a.areaM2 && b.areaM2 && !withinPct(a.areaM2, b.areaM2, DEDUP_AREA_TOLERANCE)) return false;
  if (a.currency !== b.currency) return false;
  return withinPct(a.price, b.price, DEDUP_PRICE_TOLERANCE);
}

/** Returns the property id of the first candidate that is the same property, if any. */
export function findDuplicate(listing: DedupCandidate, candidates: DedupCandidate[]): string | null {
  for (const c of candidates) {
    if (c.propertyId && isSameProperty(listing, c)) return c.propertyId;
  }
  return null;
}
