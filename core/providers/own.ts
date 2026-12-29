import { z } from "zod";
import rows from "../../data/inmuebles.json";
import { CURRENCIES, OPERATIONS, PROPERTY_TYPES } from "../criteria";
import { zoneKey } from "../normalize";
import type { ListingProvider, RawListing } from "./types";

export const OWN_SOURCE = { id: "propios", label: "Inmuebles propios" } as const;

/** One entry of data/inmuebles.json. See docs/datos.md. */
const ownListingSchema = z.strictObject({
  /** Stable id: the same id is the same listing, so a lower price becomes a price-drop alert. */
  id: z.string().regex(/^[a-z0-9-]+$/, "solo minúsculas, números y guiones"),
  title: z.string().min(1),
  description: z.string().default(""),
  operation: z.enum(OPERATIONS),
  propertyType: z.enum(PROPERTY_TYPES),
  price: z.number().positive(),
  currency: z.enum(CURRENCIES),
  expenses: z.number().nonnegative().optional(),
  address: z.string().min(1),
  zone: z.string().min(2),
  rooms: z.number().int().positive().optional(),
  areaM2: z.number().positive().optional(),
  garage: z.boolean().optional(),
  creditEligible: z.boolean().optional(),
  /** "/inmuebles/x.jpg" (a file in public/inmuebles) or an https URL. */
  photos: z.array(z.string().regex(/^(\/inmuebles\/|https:\/\/)\S+$/, "debe empezar con /inmuebles/ o https://")).default([]),
  /** Original listing; without it, the alert links to a page of this app. */
  url: z.url({ protocol: /^https?$/ }).optional(),
});

export function parseOwnListings(data: unknown, appUrl = ""): RawListing[] {
  const parsed = z.array(ownListingSchema).safeParse(data);
  if (!parsed.success) {
    throw new Error(`data/inmuebles.json: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" · ")}`);
  }
  const ids = parsed.data.map((l) => l.id);
  const repeated = ids.find((id, i) => ids.indexOf(id) !== i);
  if (repeated) throw new Error(`data/inmuebles.json: id repetido "${repeated}"`);
  return parsed.data.map(({ id, url, ...l }) => ({
    ...l,
    source: OWN_SOURCE.id,
    externalId: id,
    url: url ?? `${appUrl}/mock/aviso/${OWN_SOURCE.id}/${id}`,
  }));
}

/**
 * Hand-written listings from data/inmuebles.json. The file is bundled at build time, so
 * a change needs a deploy. A bad file fails this source only; the others keep working.
 */
export function createOwnProvider(opts: { appUrl?: string; data?: unknown } = {}): ListingProvider {
  const all = () => parseOwnListings(opts.data ?? rows, opts.appUrl);
  return {
    id: "own",
    sources: [OWN_SOURCE.id],
    async search(query) {
      const zones = new Set(query.zones.map(zoneKey));
      const types = new Set(query.propertyTypes);
      return all().filter((l) => l.operation === query.operation && types.has(l.propertyType) && zones.has(zoneKey(l.zone)));
    },
    async fetchDetail(externalId) {
      return all().find((l) => l.externalId === externalId) ?? null;
    },
  };
}
