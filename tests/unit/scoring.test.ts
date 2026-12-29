import { describe, expect, it } from "vitest";
import type { SearchCriteria } from "../../core/criteria";
import { listingEmbeddingText, localEmbedding } from "../../core/embeddings";
import { passesHardFilters, rank, scoreV1, type ScoringListing } from "../../core/scoring";

const criteria: SearchCriteria = {
  operation: "venta",
  zones: ["Palermo", "Colegiales"],
  budget: { max: 200_000, currency: "USD" },
  propertyTypes: ["ph", "departamento"],
  minRooms: 3,
  photoAttributes: ["luminoso", "patio"],
};

const L = (o: Partial<ScoringListing> = {}): ScoringListing => ({
  operation: "venta",
  propertyType: "ph",
  zone: "Palermo",
  price: 180_000,
  currency: "USD",
  expenses: null,
  rooms: 3,
  areaM2: 80,
  garage: false,
  creditEligible: false,
  photoAttributes: null,
  sourcePhotoAttributes: [],
  embedding: null,
  ...o,
});

describe("scoring", () => {
  it("applies the hard filters", () => {
    const fx = 1450;
    expect(passesHardFilters(criteria, L(), fx)).toBe(true);
    expect(passesHardFilters(criteria, L({ zone: "Belgrano" }), fx)).toBe(false);
    expect(passesHardFilters(criteria, L({ propertyType: "casa" }), fx)).toBe(false);
    expect(passesHardFilters(criteria, L({ price: 210_000 }), fx)).toBe(false);
    expect(passesHardFilters(criteria, L({ operation: "alquiler" }), fx)).toBe(false);
    // Price in the other currency is converted before comparing.
    expect(passesHardFilters(criteria, L({ price: 200_000 * 1450 - 1, currency: "ARS" }), fx)).toBe(true);
  });

  it("scores optional criteria and explains why", () => {
    const good = scoreV1(criteria, L({ sourcePhotoAttributes: ["luminoso", "patio"], price: 150_000 }), 1450);
    const meh = scoreV1(criteria, L({ rooms: 2, price: 199_000 }), 1450);
    expect(good.score).toBeGreaterThan(meh.score);
    expect(good.reason).toContain("3 amb.");
    expect(good.reason).toContain("luminoso y patio");
    expect(good.reason).toContain("25% debajo del presupuesto");
    expect(meh.reason).not.toContain("amb.");
  });

  it("matches attribute synonyms and prefers vision attributes over the source ones", () => {
    const r = scoreV1(criteria, L({ photoAttributes: ["Mucha luz", "patio"], sourcePhotoAttributes: [] }), 1450);
    expect(r.components.find((c) => c.key === "photos")?.value).toBe(1);
  });

  it("feedback changes the order (stage 3 condition)", () => {
    const mk = (type: string, attrs: string[], price: number): ScoringListing => {
      const l = L({ propertyType: type, sourcePhotoAttributes: attrs, price });
      l.embedding = localEmbedding(listingEmbeddingText({ ...l, attributes: attrs, description: "" }));
      return l;
    };
    const c2: SearchCriteria = { ...criteria, photoAttributes: undefined, minRooms: undefined };
    const phLuminoso = mk("ph", ["estilo PH", "luminoso", "patio"], 190_000);
    const phLuminoso2 = mk("ph", ["estilo PH", "luminoso", "terraza"], 192_000);
    const deptoModerno = mk("departamento", ["balcón", "moderno", "cocina integrada"], 150_000);
    const deptoModerno2 = mk("departamento", ["moderno", "vista abierta"], 155_000);
    const all = [phLuminoso, phLuminoso2, deptoModerno, deptoModerno2];

    const before = rank(c2, all, null, 1450);
    expect(before[0]!.propertyType).toBe("departamento"); // cheaper wins without feedback

    const learning = { likes: [phLuminoso.embedding!], dislikes: [deptoModerno.embedding!], profile: null };
    const after = rank(c2, all, learning, 1450);
    expect(after[0]!.propertyType).toBe("ph");
    expect(after[1]!.propertyType).toBe("ph");
    expect(after.find((r) => r === after[0])!.reason).toContain("parecida a las que te gustaron");
  });
});
