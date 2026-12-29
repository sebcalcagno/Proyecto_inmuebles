import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./client";
import { listings, priceHistory, searches, searchMatches, searchRuns } from "./schema";

/** Searches with their active match count, novelties not yet seen and last run. */
export async function searchesOverview(db: Db, userId: string) {
  const rows = await db.select().from(searches).where(eq(searches.userId, userId)).orderBy(desc(searches.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const counts = await db
    .select({
      searchId: searchMatches.searchId,
      active: sql<number>`count(*) filter (where ${searchMatches.active})::int`,
      likes: sql<number>`count(*) filter (where ${searchMatches.feedback} = 'like')::int`,
    })
    .from(searchMatches)
    .where(inArray(searchMatches.searchId, ids))
    .groupBy(searchMatches.searchId);
  const lastRuns = await db
    .selectDistinctOn([searchRuns.searchId])
    .from(searchRuns)
    .where(inArray(searchRuns.searchId, ids))
    .orderBy(searchRuns.searchId, desc(searchRuns.startedAt));
  return rows.map((s) => ({
    search: s,
    counts: counts.find((c) => c.searchId === s.id) ?? { active: 0, likes: 0 },
    lastRun: lastRuns.find((r) => r.searchId === s.id) ?? null,
  }));
}

export async function searchMatchesWithListings(db: Db, searchId: string, limit = 60) {
  const rows = await db
    .select({ match: searchMatches, listing: listings })
    .from(searchMatches)
    .leftJoin(listings, eq(listings.id, searchMatches.listingId))
    .where(and(eq(searchMatches.searchId, searchId), eq(searchMatches.active, true)))
    .orderBy(desc(searchMatches.score))
    .limit(limit);
  const listingIds = rows.map((r) => r.listing?.id).filter((x): x is string => !!x);
  const history = listingIds.length
    ? await db
        .select()
        .from(priceHistory)
        .where(inArray(priceHistory.listingId, listingIds))
        .orderBy(asc(priceHistory.observedAt))
    : [];
  const sources = listingIds.length
    ? await db
        .select({ propertyId: listings.propertyId, source: listings.source, url: listings.url, price: listings.price, removedAt: listings.removedAt })
        .from(listings)
        .where(inArray(listings.propertyId, rows.map((r) => r.match.propertyId)))
    : [];
  return rows.map((r) => ({
    ...r,
    history: history.filter((h) => h.listingId === r.listing?.id),
    sources: sources.filter((s) => s.propertyId === r.match.propertyId && !s.removedAt),
  }));
}

export async function recentRuns(db: Db, searchId: string, limit = 15) {
  return db.select().from(searchRuns).where(eq(searchRuns.searchId, searchId)).orderBy(desc(searchRuns.startedAt)).limit(limit);
}
