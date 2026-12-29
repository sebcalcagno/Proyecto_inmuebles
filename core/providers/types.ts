import type { Currency, Operation, PropertyType } from "../criteria";

/** What a provider returns for one listing on one portal. */
export type RawListing = {
  source: string;
  externalId: string;
  url: string;
  title: string;
  description: string;
  operation: Operation;
  propertyType: PropertyType;
  price: number;
  currency: Currency;
  expenses?: number | null;
  address: string;
  zone: string;
  rooms?: number | null;
  areaM2?: number | null;
  garage?: boolean | null;
  creditEligible?: boolean | null;
  photos: string[];
  /** Attributes the source already knows about the photos (only the mock fills this). */
  photoAttributes?: string[];
};

/**
 * Scope a provider is asked for. No price filter on purpose: the run marks listings
 * of this scope that the source stopped returning as removed, so the scope must be
 * the same on every call.
 */
export type ProviderQuery = {
  operation: Operation;
  zones: string[];
  propertyTypes: PropertyType[];
};

export interface ListingProvider {
  /** Source ids this provider returns listings for (one provider may cover several portals). */
  readonly sources: readonly string[];
  readonly id: string;
  search(query: ProviderQuery, opts?: { now?: Date; signal?: AbortSignal }): Promise<RawListing[]>;
  fetchDetail?(externalId: string): Promise<RawListing | null>;
}
