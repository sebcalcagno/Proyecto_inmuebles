import { describe, expect, it } from "vitest";
import { findDuplicate, isSameProperty, type DedupCandidate } from "../../core/dedup";
import { normalizeAddress } from "../../core/normalize";
import { generateProperty, toRawListings } from "../../core/providers/mock/world";

const toCand = (l: ReturnType<typeof toRawListings>[number], propertyId: string | null = null): DedupCandidate => ({
  propertyId,
  operation: l.operation,
  zone: l.zone,
  normalizedAddress: normalizeAddress(l.address),
  areaM2: l.areaM2,
  price: l.price,
  currency: l.currency,
  source: l.source,
});

describe("dedup", () => {
  it("merges the two portal copies of every mock property listed on both", () => {
    let pairs = 0;
    for (let i = 0; i < 300; i++) {
      const p = generateProperty(42, i);
      if (!(p.onNorte && p.onSur)) continue;
      const [norte, sur] = toRawListings(p, 0);
      expect(isSameProperty(toCand(norte!), toCand(sur!))).toBe(true);
      pairs++;
    }
    expect(pairs).toBeGreaterThan(50);
  });

  it("does not merge different properties", () => {
    const listings = Array.from({ length: 150 }, (_, i) => toRawListings(generateProperty(42, i), 0)[0]!);
    let merged = 0;
    for (let i = 0; i < listings.length; i++)
      for (let j = i + 1; j < listings.length; j++)
        if (isSameProperty(toCand(listings[i]!), { ...toCand(listings[j]!), source: "other" })) merged++;
    expect(merged).toBe(0);
  });

  it("respects source, operation, area and price tolerances", () => {
    const base: DedupCandidate = {
      propertyId: "p1",
      operation: "venta",
      zone: "Palermo",
      normalizedAddress: "gurruchaga 1234",
      areaM2: 80,
      price: 150000,
      currency: "USD",
      source: "a",
    };
    const other = { ...base, propertyId: null, source: "b" };
    expect(findDuplicate(other, [base])).toBe("p1");
    expect(findDuplicate({ ...other, source: "a" }, [base])).toBeNull();
    expect(findDuplicate({ ...other, operation: "alquiler" }, [base])).toBeNull();
    expect(findDuplicate({ ...other, areaM2: 90 }, [base])).toBeNull();
    expect(findDuplicate({ ...other, price: 170000 }, [base])).toBeNull();
    expect(findDuplicate({ ...other, normalizedAddress: "gurruchaga" }, [{ ...base, normalizedAddress: "gurruchaga" }])).toBeNull();
  });
});
