import { describe, expect, it } from "vitest";
import {
  clampFrequency,
  defaultSearchName,
  describeCriteria,
  missingRequired,
  searchCriteriaSchema,
} from "../../core/criteria";

describe("criteria", () => {
  it("lists the missing required fields of a draft", () => {
    expect(missingRequired({})).toEqual([
      "operación (compra o alquiler)",
      "zona",
      "presupuesto y moneda",
      "tipo de propiedad",
    ]);
    expect(
      missingRequired({ operation: "venta", zones: ["Palermo"], budget: { max: 180000 }, propertyTypes: ["ph"] }),
    ).toEqual(["presupuesto y moneda"]);
    expect(
      missingRequired({
        operation: "venta",
        zones: ["Palermo"],
        budget: { max: 180000, currency: "USD" },
        propertyTypes: ["ph"],
      }),
    ).toEqual([]);
  });

  it("validates full criteria", () => {
    const ok = searchCriteriaSchema.safeParse({
      operation: "alquiler",
      zones: ["Belgrano"],
      budget: { max: 900000, currency: "ARS" },
      propertyTypes: ["departamento"],
      minRooms: 3,
    });
    expect(ok.success).toBe(true);
    expect(searchCriteriaSchema.safeParse({ operation: "venta", zones: [] }).success).toBe(false);
  });

  it("describes criteria in Spanish and names the search", () => {
    const c = {
      operation: "venta" as const,
      zones: ["Palermo", "Colegiales"],
      budget: { max: 180000, currency: "USD" as const },
      propertyTypes: ["ph" as const],
      minRooms: 3,
      photoAttributes: ["luminoso", "patio"],
    };
    expect(describeCriteria(c)).toBe("Compra PH en Palermo, Colegiales hasta USD 180.000 · 3+ ambientes · luminoso, patio");
    expect(defaultSearchName(c)).toBe("PH en Palermo, Colegiales");
  });

  it("enforces the minimum frequency", () => {
    expect(clampFrequency(undefined)).toBe(24);
    expect(clampFrequency(1)).toBe(6);
    expect(clampFrequency(48)).toBe(48);
  });
});
