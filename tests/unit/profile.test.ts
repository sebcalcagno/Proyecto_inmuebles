import { describe, expect, it } from "vitest";
import { heuristicProfile, type FeedbackItem } from "../../core/profile";

const item = (feedback: "like" | "dislike", propertyType: string, attributes: string[]): FeedbackItem => ({
  feedback,
  propertyType,
  zone: "Palermo",
  rooms: 3,
  areaM2: 80,
  price: 1,
  currency: "USD",
  garage: false,
  attributes,
});

describe("preference profile (no model)", () => {
  it("summarizes liked and disliked traits", () => {
    const text = heuristicProfile([
      item("like", "ph", ["luminoso", "patio"]),
      item("like", "ph", ["luminoso", "terraza"]),
      item("dislike", "departamento", ["a reciclar"]),
    ]);
    expect(text).toMatch(/^Te gustan: .*PH/);
    expect(text).toContain("luminoso");
    expect(text).toContain("No te gustan: departamento");
  });
});
