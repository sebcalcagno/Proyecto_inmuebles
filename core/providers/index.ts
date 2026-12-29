import type { AppConfig } from "../config";
import { createMockProvider } from "./mock";
import { createOwnProvider } from "./own";
import type { ListingProvider } from "./types";

export type { ListingProvider, ProviderQuery, RawListing } from "./types";

/**
 * Active providers. Stage 4 adds Mercado Libre here; the run, dedup and agent
 * don't change because they only see ListingProvider.
 */
export function getProviders(config: AppConfig): ListingProvider[] {
  const own = createOwnProvider({ appUrl: config.appUrl });
  if (!config.mockEnabled) return [own];
  return [createMockProvider({ seed: config.mockSeed, tickMinutes: config.mockTickMinutes, appUrl: config.appUrl }), own];
}
