/** Drizzle maps pgvector to number[]; raw queries may return "[0.1,0.2]" strings. */
export function parseVector(v: unknown): number[] | null {
  if (v == null) return null;
  if (Array.isArray(v)) return v as number[];
  if (typeof v === "string") {
    const s = v.trim().replace(/^\[|\]$/g, "");
    return s ? s.split(",").map(Number) : null;
  }
  return null;
}
