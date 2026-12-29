import { describe, expect, it } from "vitest";
import { detectNovelty } from "../../core/novelty";

const d = (s: string) => new Date(s);

describe("novelty", () => {
  it("new when never shown", () => {
    expect(detectNovelty({ notifiedAt: null, notifiedPrice: null, currentPrice: 100, relistedAt: null })).toBe("new");
  });
  it("relisted when it came back after being shown", () => {
    expect(
      detectNovelty({ notifiedAt: d("2026-11-01"), notifiedPrice: 100, currentPrice: 100, relistedAt: d("2026-11-03") }),
    ).toBe("relisted");
    expect(
      detectNovelty({ notifiedAt: d("2026-11-05"), notifiedPrice: 100, currentPrice: 100, relistedAt: d("2026-11-03") }),
    ).toBeNull();
  });
  it("price drop only past the threshold", () => {
    const base = { notifiedAt: d("2026-11-01"), notifiedPrice: 100_000, relistedAt: null };
    expect(detectNovelty({ ...base, currentPrice: 95_000 })).toBe("price_drop");
    expect(detectNovelty({ ...base, currentPrice: 99_500 })).toBeNull();
    expect(detectNovelty({ ...base, currentPrice: 110_000 })).toBeNull();
  });
});
