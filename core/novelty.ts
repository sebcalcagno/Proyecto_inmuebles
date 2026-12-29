export type NoveltyKind = "new" | "relisted" | "price_drop";

export type NoveltyInput = {
  /** When this search last told the user about the property (null = never). */
  notifiedAt: Date | null;
  /** Price at that time. */
  notifiedPrice: number | null;
  /** Current best price for the property. */
  currentPrice: number;
  /** When the listing came back after being removed, if it did. */
  relistedAt: Date | null;
};

/** Minimum drop, as a fraction, that counts as "bajó de precio" (avoids rounding noise). */
export const PRICE_DROP_THRESHOLD = 0.01;

/**
 * The doc's definition of novelty: never shown by this search, relisted since it was
 * shown, or cheaper than when it was shown.
 */
export function detectNovelty(input: NoveltyInput): NoveltyKind | null {
  if (!input.notifiedAt) return "new";
  if (input.relistedAt && input.relistedAt > input.notifiedAt) return "relisted";
  if (
    input.notifiedPrice !== null &&
    input.currentPrice < input.notifiedPrice * (1 - PRICE_DROP_THRESHOLD)
  ) {
    return "price_drop";
  }
  return null;
}
