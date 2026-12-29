import { zoneKey } from "../../normalize";
import type { ListingProvider, ProviderQuery, RawListing } from "../types";
import { MOCK_SOURCES } from "./data";
import { findMockListing, marketAt, tickAt } from "./world";

export type MockProviderOptions = {
  seed?: number;
  /** Minutes of real time per market tick (default 60). */
  tickMinutes?: number;
  /** Absolute base URL for listing links (Telegram needs absolute URLs). */
  appUrl?: string;
};

export function createMockProvider(opts: MockProviderOptions = {}): ListingProvider {
  const seed = opts.seed ?? 42;
  const tickMinutes = opts.tickMinutes ?? 60;
  const appUrl = opts.appUrl ?? "";
  return {
    id: "mock",
    sources: [MOCK_SOURCES.norte.id, MOCK_SOURCES.sur.id],
    async search(query: ProviderQuery, o): Promise<RawListing[]> {
      const tick = tickAt(o?.now ?? new Date(), tickMinutes);
      const zones = new Set(query.zones.map(zoneKey));
      const types = new Set(query.propertyTypes);
      return marketAt(seed, tick, appUrl).filter(
        (l) => l.operation === query.operation && types.has(l.propertyType) && zones.has(zoneKey(l.zone)),
      );
    },
    async fetchDetail(externalId: string) {
      const tick = tickAt(new Date(), tickMinutes);
      const source = externalId.startsWith("N") ? MOCK_SOURCES.norte.id : MOCK_SOURCES.sur.id;
      return findMockListing(seed, tick, source, externalId, appUrl);
    },
  };
}
