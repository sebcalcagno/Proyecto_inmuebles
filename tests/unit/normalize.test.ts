import { describe, expect, it } from "vitest";
import { normalizeAddress, parseArea, parsePrice, parseRooms, zoneKey } from "../../core/normalize";

describe("normalize", () => {
  it("reduces addresses to street + number", () => {
    expect(normalizeAddress("Av. Cabildo 2345, 3° B")).toBe("cabildo 2345");
    expect(normalizeAddress("Avenida Cabildo 2.345 (3º piso B), Belgrano")).toBe("cabildo 2345");
    expect(normalizeAddress("Thames 1.234 (PH 2), Villa Crespo")).toBe("thames 1234");
    expect(normalizeAddress("Thames 1234, PH 2")).toBe("thames 1234");
    expect(normalizeAddress("Juan B. Alberdi 980")).toBe("juan b alberdi 980");
    expect(normalizeAddress("Av. del Libertador 5500 piso 7")).toBe("del libertador 5500");
  });

  it("compares zones without accents or case", () => {
    expect(zoneKey("Núñez")).toBe(zoneKey("nunez"));
    expect(zoneKey(" Vicente  López ")).toBe("vicente lopez");
  });

  it("parses Argentine prices, rooms and areas", () => {
    expect(parsePrice("U$S 180.000")).toEqual({ price: 180000, currency: "USD" });
    expect(parsePrice("$ 950.000")).toEqual({ price: 950000, currency: "ARS" });
    expect(parsePrice("USD 1.250.000,50").price).toBe(1250000.5);
    expect(parsePrice("270k").price).toBe(270000);
    expect(parseRooms("Depto 3 ambientes")).toBe(3);
    expect(parseRooms("Monoambiente al frente")).toBe(1);
    expect(parseArea("85 m² totales")).toBe(85);
  });
});
