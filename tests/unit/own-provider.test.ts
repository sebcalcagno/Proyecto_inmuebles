import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../core/config";
import { getProviders } from "../../core/providers";
import { createOwnProvider, parseOwnListings } from "../../core/providers/own";
import example from "../../data/inmuebles.ejemplo.json";
import real from "../../data/inmuebles.json";

describe("own listings (data/inmuebles.json)", () => {
  it("the published file is valid and its local photos exist", () => {
    const missing = parseOwnListings(real)
      .flatMap((l) => l.photos)
      .filter((p) => p.startsWith("/") && !existsSync(path.join("public", p)));
    expect(missing).toEqual([]);
  });

  it("filters by scope like any other source, and links to our page when there's no url", async () => {
    const p = createOwnProvider({ data: example, appUrl: "https://buscador.test" });
    const [ph, ...rest] = await p.search({ operation: "venta", zones: ["saavedra"], propertyTypes: ["ph"] });
    expect(rest).toEqual([]);
    expect(ph).toMatchObject({ source: "propios", externalId: "ph-saavedra-01", url: "https://ejemplo.com/aviso-original" });
    expect(await p.search({ operation: "alquiler", zones: ["Saavedra"], propertyTypes: ["ph"] })).toEqual([]);
    expect((await p.fetchDetail!("depto-nunez-01"))!.url).toBe("https://buscador.test/mock/aviso/propios/depto-nunez-01");
  });

  it("explains what is wrong in the file", () => {
    expect(() => parseOwnListings([{ ...example[0], price: "178000" }])).toThrow("0.price");
    expect(() => parseOwnListings([{ ...example[0], photos: ["foto.jpg"] }])).toThrow("/inmuebles/");
    expect(() => parseOwnListings([example[0], example[0]])).toThrow('id repetido "ph-saavedra-01"');
  });

  it("MOCK_ENABLED=false leaves only the own listings", () => {
    expect(getProviders(loadConfig({})).map((p) => p.id)).toEqual(["mock", "own"]);
    expect(getProviders(loadConfig({ MOCK_ENABLED: "false" })).map((p) => p.id)).toEqual(["own"]);
  });
});
