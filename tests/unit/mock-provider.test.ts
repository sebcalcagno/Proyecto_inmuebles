import { describe, expect, it } from "vitest";
import { createMockProvider } from "../../core/providers/mock";
import { BASE_INVENTORY, generateProperty, marketAt, MOCK_EPOCH, priceAt, isVisible, findMockListing } from "../../core/providers/mock/world";
import { MOCK_SOURCES } from "../../core/providers/mock/data";

const at = (tick: number) => new Date(MOCK_EPOCH + tick * 60 * 60_000);

describe("mock provider", () => {
  it("is deterministic", () => {
    expect(generateProperty(42, 7)).toEqual(generateProperty(42, 7));
    expect(marketAt(42, 10).length).toBe(marketAt(42, 10).length);
  });

  it("filters by operation, zone and type", async () => {
    const p = createMockProvider({ seed: 42 });
    const res = await p.search({ operation: "venta", zones: ["palermo", "Belgrano"], propertyTypes: ["ph"] }, { now: at(5) });
    expect(res.length).toBeGreaterThan(0);
    for (const l of res) {
      expect(l.operation).toBe("venta");
      expect(l.propertyType).toBe("ph");
      expect(["Palermo", "Belgrano"]).toContain(l.zone);
      expect(l.currency).toBe("USD");
      expect(l.photos.length).toBe(3);
    }
  });

  it("has properties on both portals, removals and price drops over time", () => {
    const props = Array.from({ length: 300 }, (_, i) => generateProperty(42, i));
    expect(props.filter((p) => p.onNorte && p.onSur).length).toBeGreaterThan(50);
    expect(props.some((p) => p.lifecycle.drops.length > 0)).toBe(true);
    expect(props.some((p) => p.lifecycle.removeTick !== null || p.lifecycle.gaps.length > 0)).toBe(true);
    const dropped = props.find((p) => p.lifecycle.drops.length > 0)!;
    const t = dropped.lifecycle.drops[0]!.tick;
    expect(priceAt(dropped, t)).toBeLessThan(priceAt(dropped, t - 1));
    expect(isVisible(generateProperty(42, BASE_INVENTORY + 100), 50)).toBe(false); // appears at tick 100
  });

  it("new listings keep appearing", () => {
    expect(marketAt(42, 48).length).toBeGreaterThan(marketAt(42, 0).length);
  });

  it("finds a listing by id for the listing page", () => {
    const l = marketAt(42, 3)[0]!;
    expect(findMockListing(42, 3, l.source, l.externalId)?.title).toBe(l.title);
    expect(findMockListing(42, 3, MOCK_SOURCES.sur.id, "nope")).toBeNull();
  });
});
