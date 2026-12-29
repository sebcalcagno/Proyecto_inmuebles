import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { rowsOf, type Db } from "../db/client";
import {
  listings,
  priceHistory,
  properties,
  searches,
  searchMatches,
  searchRuns,
  users,
  type Listing,
  type RunError,
  type RunStats,
  type Search,
} from "../db/schema";
import type { AppConfig } from "./config";
import type { SearchCriteria } from "./criteria";
import { findDuplicate, type DedupCandidate } from "./dedup";
import { embedTexts, listingEmbeddingText, LOCAL_EMBEDDING_MODEL } from "./embeddings";
import { normalizeAddress, zoneKey } from "./normalize";
import { buildCaption, feedbackKeyboard, type AlertListing } from "./notify";
import { detectNovelty, type NoveltyKind } from "./novelty";
import { publicPhotoUrl } from "./media";
import { analyzePhotos } from "./photos";
import type { ListingProvider, RawListing } from "./providers/types";
import { passesHardFilters, priceInCurrency, rank, type Learning, type ScoringListing } from "./scoring";
import { sleep, type TelegramApi } from "./telegram";
import type { UsageRecorder } from "./usage";
import { parseVector } from "./vector-sql";

export type RunDeps = {
  db: Db;
  config: AppConfig;
  providers: ListingProvider[];
  telegram: TelegramApi | null;
  now?: () => Date;
  /** Pause between Telegram messages to the same chat (default 1100 ms, ~1 msg/s). */
  telegramDelayMs?: number;
  usage?: UsageRecorder;
};

export type RunTrigger = "schedule" | "manual" | "agent";

export type RankedSummary = {
  matchId: string;
  title: string;
  zone: string;
  price: number;
  currency: string;
  score: number;
  reason: string;
  novelty: NoveltyKind | null;
  feedback: "like" | "dislike" | null;
};

export type RunSummary = {
  runId: string;
  searchId: string;
  stats: RunStats;
  errors: RunError[];
  top: RankedSummary[];
};

const emptyStats = (): RunStats => ({
  catalogCandidates: 0,
  fetched: 0,
  newListings: 0,
  priceChanges: 0,
  removed: 0,
  relisted: 0,
  enriched: 0,
  matches: 0,
  novelties: 0,
  notified: 0,
});

function inScope(c: SearchCriteria) {
  const zones = new Set(c.zones.map(zoneKey));
  return (l: { zone: string }) => zones.has(zoneKey(l.zone));
}

async function loadScope(db: Db, c: SearchCriteria, extra?: ReturnType<typeof and>) {
  const rows = await db
    .select()
    .from(listings)
    .where(and(eq(listings.operation, c.operation), inArray(listings.propertyType, c.propertyTypes), extra));
  return rows.filter(inScope(c));
}

/** An unfinished run older than this is considered dead (functions are cut at 5 minutes). */
const RUN_LOCK_MS = 10 * 60_000;

/** The search already has a run in progress, so this one didn't start. */
export class RunInProgressError extends Error {
  constructor() {
    super("Esta búsqueda ya está corriendo. Los avisos llegan cuando termine.");
    this.name = "RunInProgressError";
  }
}

/**
 * Opens the run's log, which is also the lock: the search row is locked while we check
 * that no other run is in progress, so two triggers (cron, agent, panel) can't overlap.
 */
async function openRun(db: Db, values: typeof searchRuns.$inferInsert & { startedAt: Date }): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.select({ id: searches.id }).from(searches).where(eq(searches.id, values.searchId)).for("update");
    const [busy] = await tx
      .select({ id: searchRuns.id })
      .from(searchRuns)
      .where(
        and(
          eq(searchRuns.searchId, values.searchId),
          isNull(searchRuns.finishedAt),
          gt(searchRuns.startedAt, new Date(values.startedAt.getTime() - RUN_LOCK_MS)),
        ),
      )
      .limit(1);
    if (busy) throw new RunInProgressError();
    const [run] = await tx.insert(searchRuns).values(values).returning({ id: searchRuns.id });
    return run!.id;
  });
}

/**
 * Runs one saved search end to end. Every step is idempotent, so a retried run is safe.
 * Throws RunInProgressError if the search is already running.
 */
export async function runSearch(deps: RunDeps, searchId: string, trigger: RunTrigger): Promise<RunSummary> {
  const { db, config } = deps;
  const now = deps.now ?? (() => new Date());
  const stats = emptyStats();
  const errors: RunError[] = [];

  const [row] = await db
    .select({ search: searches, user: users })
    .from(searches)
    .innerJoin(users, eq(users.id, searches.userId))
    .where(eq(searches.id, searchId));
  if (!row) throw new Error(`Búsqueda ${searchId} no encontrada`);
  const { search, user } = row;
  const c = search.criteria;
  const startedAt = now();

  const runId = await openRun(db, {
    searchId,
    trigger,
    startedAt,
    zones: c.zones,
    sources: deps.providers.flatMap((p) => p.sources),
  });

  let top: RankedSummary[] = [];
  try {
    // 1. Own catalog first: what we already know for this scope.
    stats.catalogCandidates = (await loadScope(db, c, isNull(listings.removedAt))).length;

    // 2. External sources: new listings and refresh of the ones we have.
    const fetchStart = now();
    const okSources: string[] = [];
    const raws: RawListing[] = [];
    for (const provider of deps.providers) {
      try {
        const got = await provider.search(
          { operation: c.operation, zones: c.zones, propertyTypes: c.propertyTypes },
          { now: fetchStart },
        );
        raws.push(...got);
        okSources.push(...provider.sources);
      } catch (error) {
        errors.push({ step: "fetch", source: provider.id, message: errorMessage(error) });
      }
    }
    stats.fetched = raws.length;

    // 3. Upsert listings, price history, relistings.
    await upsertListings(db, raws, fetchStart, stats);

    // 4. Listings the sources stopped returning are marked as removed.
    if (okSources.length) {
      const stale = (
        await loadScope(
          db,
          c,
          and(inArray(listings.source, okSources), isNull(listings.removedAt), lt(listings.lastSeenAt, fetchStart)),
        )
      ).map((l) => l.id);
      if (stale.length) {
        await db.update(listings).set({ removedAt: fetchStart }).where(inArray(listings.id, stale));
        stats.removed = stale.length;
      }
    }

    // 5. Group duplicates across portals into properties.
    await dedupScope(db, c);

    // 6. Enrich: photo attributes and embeddings, once per listing, bounded per run.
    try {
      stats.enriched = await enrichScope(deps, c);
    } catch (error) {
      errors.push({ step: "enrich", message: errorMessage(error) });
    }

    // 7. Score and rank, 8. upsert matches and decide novelties.
    const { alerts, ranked } = await scoreAndMatch(deps, search, stats, now());
    top = ranked.slice(0, 5);

    // 9. Notify.
    await notify(deps, search, user.telegramChatId, alerts, stats, errors, now);
  } catch (error) {
    errors.push({ step: "run", message: errorMessage(error) });
  } finally {
    const finishedAt = now();
    await db.update(searchRuns).set({ finishedAt, stats, errors }).where(eq(searchRuns.id, runId));
    await db
      .update(searches)
      .set({ lastRunAt: finishedAt, nextRunAt: new Date(finishedAt.getTime() + search.frequencyHours * 3_600_000) })
      .where(eq(searches.id, searchId));
  }
  return { runId, searchId, stats, errors, top };
}

async function upsertListings(db: Db, raws: RawListing[], seenAt: Date, stats: RunStats) {
  if (!raws.length) return;
  const bySource = new Map<string, string[]>();
  for (const r of raws) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r.externalId]);
  const existing = new Map<string, Listing>();
  for (const [source, ids] of bySource) {
    for (let i = 0; i < ids.length; i += 500) {
      const rows = await db
        .select()
        .from(listings)
        .where(and(eq(listings.source, source), inArray(listings.externalId, ids.slice(i, i + 500))));
      for (const r of rows) existing.set(`${r.source}|${r.externalId}`, r);
    }
  }
  for (const r of raws) {
    const prev = existing.get(`${r.source}|${r.externalId}`);
    const fields = {
      url: r.url,
      title: r.title,
      description: r.description,
      operation: r.operation,
      propertyType: r.propertyType,
      price: r.price,
      currency: r.currency,
      expenses: r.expenses ?? null,
      address: r.address,
      normalizedAddress: normalizeAddress(r.address),
      zone: r.zone,
      rooms: r.rooms ?? null,
      areaM2: r.areaM2 ?? null,
      garage: r.garage ?? null,
      creditEligible: r.creditEligible ?? null,
      photos: r.photos,
      sourcePhotoAttributes: r.photoAttributes ?? [],
      lastSeenAt: seenAt,
    };
    if (!prev) {
      const [ins] = await db
        .insert(listings)
        .values({ ...fields, source: r.source, externalId: r.externalId, firstSeenAt: seenAt })
        .onConflictDoNothing()
        .returning({ id: listings.id });
      if (ins) {
        await db.insert(priceHistory).values({ listingId: ins.id, price: r.price, currency: r.currency, observedAt: seenAt });
        stats.newListings++;
      }
      continue;
    }
    const relisted = prev.removedAt !== null;
    await db
      .update(listings)
      .set({ ...fields, ...(relisted ? { removedAt: null, relistedAt: seenAt } : {}) })
      .where(eq(listings.id, prev.id));
    if (relisted) stats.relisted++;
    if (prev.price !== r.price || prev.currency !== r.currency) {
      await db.insert(priceHistory).values({ listingId: prev.id, price: r.price, currency: r.currency, observedAt: seenAt });
      stats.priceChanges++;
    }
  }
}

async function dedupScope(db: Db, c: SearchCriteria) {
  const orphans = await loadScope(db, c, isNull(listings.propertyId));
  if (!orphans.length) return;
  const addresses = [...new Set(orphans.map((o) => o.normalizedAddress))];
  const candidates: (DedupCandidate & { id: string })[] = [];
  for (let i = 0; i < addresses.length; i += 500) {
    const rows = await db
      .select()
      .from(listings)
      .where(
        and(
          eq(listings.operation, c.operation),
          inArray(listings.normalizedAddress, addresses.slice(i, i + 500)),
          isNotNull(listings.propertyId),
        ),
      );
    candidates.push(...rows);
  }
  for (const o of orphans) {
    let propertyId = findDuplicate(o, candidates);
    if (!propertyId) {
      const [p] = await db
        .insert(properties)
        .values({ normalizedAddress: o.normalizedAddress, zone: o.zone, operation: o.operation, primaryListingId: o.id })
        .returning({ id: properties.id });
      propertyId = p!.id;
    }
    await db.update(listings).set({ propertyId }).where(eq(listings.id, o.id));
    candidates.push({ ...o, propertyId });
  }
}

export function currentEmbeddingModel(config: AppConfig): string {
  return config.aiGatewayKey ? config.embeddingModel : LOCAL_EMBEDDING_MODEL;
}

async function enrichScope(deps: RunDeps, c: SearchCriteria): Promise<number> {
  const { db, config } = deps;
  const model = currentEmbeddingModel(config);
  const pending = (
    await loadScope(
      db,
      c,
      and(
        isNull(listings.removedAt),
        or(isNull(listings.photoAnalyzedAt), isNull(listings.embeddingModel), sql`${listings.embeddingModel} <> ${model}`),
      ),
    )
  ).slice(0, config.enrichPerRun);
  if (!pending.length) return 0;

  const analyzedAt = (deps.now ?? (() => new Date()))();
  const attrs = new Map<string, string[]>();
  for (const l of pending) {
    if (l.photoAnalyzedAt && l.photoAttributes) {
      attrs.set(l.id, l.photoAttributes);
      continue;
    }
    const { attributes } = await analyzePhotos(
      { ...l, photos: l.photos.map((p) => publicPhotoUrl(p, config.appUrl)) },
      config,
      deps.usage,
    );
    attrs.set(l.id, attributes);
    await db.update(listings).set({ photoAttributes: attributes, photoAnalyzedAt: analyzedAt }).where(eq(listings.id, l.id));
  }

  const texts = pending.map((l) =>
    listingEmbeddingText({ ...l, attributes: attrs.get(l.id) ?? l.sourcePhotoAttributes }),
  );
  const { model: used, vectors } = await embedTexts(texts, config, deps.usage);
  for (let i = 0; i < pending.length; i++) {
    await db
      .update(listings)
      .set({ embedding: vectors[i]!, embeddingModel: used, embeddingText: texts[i]! })
      .where(eq(listings.id, pending[i]!.id));
  }
  return pending.length;
}

type PropertyBest = ScoringListing & {
  propertyId: string;
  listing: Listing;
  sourceCount: number;
};

async function scoreAndMatch(deps: RunDeps, search: Search, stats: RunStats, at: Date) {
  const { db, config } = deps;
  const c = search.criteria;
  const model = currentEmbeddingModel(config);
  const live = await loadScope(db, c, and(isNull(listings.removedAt), isNotNull(listings.propertyId)));

  // Best (cheapest) live listing per property, and on how many portals it is.
  const byProperty = new Map<string, Listing[]>();
  for (const l of live) byProperty.set(l.propertyId!, [...(byProperty.get(l.propertyId!) ?? []), l]);
  const candidates: PropertyBest[] = [];
  for (const [propertyId, ls] of byProperty) {
    const best = [...ls].sort(
      (a, b) =>
        priceInCurrency(a.price, a.currency, c.budget.currency, config.fxUsdArs) -
        priceInCurrency(b.price, b.currency, c.budget.currency, config.fxUsdArs),
    )[0]!;
    const cand: PropertyBest = {
      ...toScoring(best, model),
      propertyId,
      listing: best,
      sourceCount: new Set(ls.map((l) => l.source)).size,
    };
    if (passesHardFilters(c, cand, config.fxUsdArs)) candidates.push(cand);
  }

  const existing = await db.select().from(searchMatches).where(eq(searchMatches.searchId, search.id));
  const byProp = new Map(existing.map((m) => [m.propertyId, m]));
  const learning = await loadLearning(db, search, existing, model);
  const ranked = rank(c, candidates, learning, config.fxUsdArs);
  stats.matches = ranked.length;

  const alerts: (AlertListing & { matchId: string })[] = [];
  const summaries: RankedSummary[] = [];
  const seen = new Set<string>();
  for (const r of ranked) {
    seen.add(r.propertyId);
    const prev = byProp.get(r.propertyId);
    const values = {
      listingId: r.listing.id,
      score: r.score,
      reason: r.reason,
      currentPrice: r.listing.price,
      currency: r.listing.currency,
      active: true,
      lastMatchedAt: at,
    };
    let matchId: string;
    if (prev) {
      await db.update(searchMatches).set(values).where(eq(searchMatches.id, prev.id));
      matchId = prev.id;
    } else {
      const [ins] = await db
        .insert(searchMatches)
        .values({ ...values, searchId: search.id, propertyId: r.propertyId, firstMatchedAt: at })
        .returning({ id: searchMatches.id });
      matchId = ins!.id;
    }
    const kind =
      prev?.feedback === "dislike"
        ? null
        : detectNovelty({
            notifiedAt: prev?.notifiedAt ?? null,
            notifiedPrice: prev?.notifiedPrice ?? null,
            currentPrice: r.listing.price,
            relistedAt: r.listing.relistedAt,
          });
    if (kind) {
      alerts.push({
        matchId,
        kind,
        title: r.listing.title,
        propertyType: r.listing.propertyType,
        zone: r.listing.zone,
        price: r.listing.price,
        currency: r.listing.currency,
        previousPrice: prev?.notifiedPrice ?? null,
        rooms: r.listing.rooms,
        areaM2: r.listing.areaM2,
        reason: r.reason,
        url: r.listing.url,
        photo: r.listing.photos[0] ? publicPhotoUrl(r.listing.photos[0], config.appUrl) : null,
        sourceCount: r.sourceCount,
      });
    }
    summaries.push({
      matchId,
      title: r.listing.title,
      zone: r.listing.zone,
      price: r.listing.price,
      currency: r.listing.currency,
      score: Math.round(r.score * 100) / 100,
      reason: r.reason,
      novelty: kind,
      feedback: prev?.feedback ?? null,
    });
  }
  const gone = existing.filter((m) => m.active && !seen.has(m.propertyId)).map((m) => m.id);
  if (gone.length) await db.update(searchMatches).set({ active: false }).where(inArray(searchMatches.id, gone));
  stats.novelties = alerts.length;
  return { alerts, ranked: summaries };
}

function toScoring(l: Listing, model: string): ScoringListing {
  return {
    operation: l.operation,
    propertyType: l.propertyType,
    zone: l.zone,
    price: l.price,
    currency: l.currency,
    expenses: l.expenses,
    rooms: l.rooms,
    areaM2: l.areaM2,
    garage: l.garage,
    creditEligible: l.creditEligible,
    photoAttributes: l.photoAttributes,
    sourcePhotoAttributes: l.sourcePhotoAttributes,
    embedding: l.embeddingModel === model ? parseVector(l.embedding) : null,
  };
}

/** Embeddings of liked and disliked properties (their current best listing) and of the profile. */
export async function loadLearning(
  db: Db,
  search: Search,
  matches: { listingId: string | null; feedback: "like" | "dislike" | null }[],
  model: string,
): Promise<Learning | null> {
  const withFeedback = matches.filter((m) => m.feedback && m.listingId);
  const profile = search.profileEmbeddingModel === model ? parseVector(search.profileEmbedding) : null;
  if (!withFeedback.length && !profile) return null;
  const rows = withFeedback.length
    ? await db
        .select({ id: listings.id, embedding: listings.embedding, embeddingModel: listings.embeddingModel })
        .from(listings)
        .where(inArray(listings.id, withFeedback.map((m) => m.listingId!)))
    : [];
  const emb = new Map(rows.filter((r) => r.embeddingModel === model).map((r) => [r.id, parseVector(r.embedding)]));
  const pickFor = (fb: "like" | "dislike") =>
    withFeedback
      .filter((m) => m.feedback === fb)
      .map((m) => emb.get(m.listingId!))
      .filter((v): v is number[] => !!v);
  return { likes: pickFor("like"), dislikes: pickFor("dislike"), profile };
}

async function notify(
  deps: RunDeps,
  search: Search,
  chatId: string | null,
  alerts: (AlertListing & { matchId: string })[],
  stats: RunStats,
  errors: RunError[],
  now: () => Date,
) {
  const { db, config, telegram } = deps;
  if (!alerts.length) return;
  const markPanel = async (ids: string[]) => {
    if (!ids.length) return;
    for (const a of alerts.filter((x) => ids.includes(x.matchId))) {
      await db
        .update(searchMatches)
        .set({ notifiedAt: now(), notifiedPrice: a.price, notifiedKind: a.kind, notifiedVia: "panel" })
        .where(eq(searchMatches.id, a.matchId));
    }
  };
  if (!telegram || !chatId) {
    // No Telegram for this user: the novelties are shown in the panel only.
    await markPanel(alerts.map((a) => a.matchId));
    return;
  }
  const delay = deps.telegramDelayMs ?? 1100;
  const toSend = alerts.slice(0, config.maxAlertsPerRun);
  for (const [i, a] of toSend.entries()) {
    if (i > 0 && delay) await sleep(delay);
    try {
      const msg = await withRetry(() =>
        a.photo
          ? telegram.sendPhoto(chatId, a.photo, buildCaption(a, search.name), feedbackKeyboard(a.matchId))
          : telegram.sendMessage(chatId, buildCaption(a, search.name), { reply_markup: feedbackKeyboard(a.matchId) }),
      );
      await db
        .update(searchMatches)
        .set({
          notifiedAt: now(),
          notifiedPrice: a.price,
          notifiedKind: a.kind,
          notifiedVia: "telegram",
          telegramMessageId: String(msg.message_id),
        })
        .where(eq(searchMatches.id, a.matchId));
      stats.notified++;
    } catch (error) {
      errors.push({ step: "notify", message: errorMessage(error) });
    }
  }
  const rest = alerts.slice(config.maxAlertsPerRun);
  if (rest.length) {
    try {
      await telegram.sendMessage(
        chatId,
        `Y ${rest.length} novedades más en <i>${search.name}</i>. <a href="${config.appUrl}/searches/${search.id}">Verlas en el panel</a>`,
      );
    } catch (error) {
      errors.push({ step: "notify", message: errorMessage(error) });
    }
    await markPanel(rest.map((a) => a.matchId));
  }
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const retryAfter = (error as { retryAfter?: number }).retryAfter;
    if (!retryAfter) throw error;
    await sleep(retryAfter * 1000);
    return fn();
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Claims due searches and runs them. The claim pushes next_run_at 30 minutes ahead
 * (a lease) under FOR UPDATE SKIP LOCKED, so overlapping dispatchers never run the
 * same search twice; the run then sets the real next_run_at.
 */
export async function runDueSearches(deps: RunDeps, limit = 10): Promise<RunSummary[]> {
  const at = (deps.now ?? (() => new Date()))();
  const lease = new Date(at.getTime() + 30 * 60_000);
  const claimed = rowsOf<{ id: string }>(await deps.db.execute(sql`
    update searches set next_run_at = ${lease.toISOString()}::timestamptz
    where id in (
      select id from searches
      where status = 'active' and next_run_at <= ${at.toISOString()}::timestamptz
      order by next_run_at
      limit ${limit}
      for update skip locked
    )
    returning id`));
  const out: RunSummary[] = [];
  for (const { id } of claimed) {
    try {
      out.push(await runSearch(deps, id, "schedule"));
    } catch (error) {
      if (error instanceof RunInProgressError) continue; // that run sets the next one
      console.error(`[runs] búsqueda ${id}:`, errorMessage(error));
    }
  }
  return out;
}
