import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import type { SearchCriteria } from "../core/criteria";

/** Dimension of stored embeddings (OpenAI text-embedding-3-small and the local fallback both emit 1536). */
export const EMBEDDING_DIM = 1536;

const ts = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  telegramChatId: text("telegram_chat_id").unique(),
  telegramUserId: text("telegram_user_id").unique(),
  name: text("name"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const searches = pgTable(
  "searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    criteria: jsonb("criteria").$type<SearchCriteria>().notNull(),
    frequencyHours: integer("frequency_hours").notNull().default(24),
    status: text("status", { enum: ["active", "paused"] }).notNull().default("active"),
    preferenceProfile: text("preference_profile"),
    profileEditedByUser: boolean("profile_edited_by_user").notNull().default(false),
    profileEmbedding: vector("profile_embedding", { dimensions: EMBEDDING_DIM }),
    profileEmbeddingModel: text("profile_embedding_model"),
    feedbackSinceProfile: integer("feedback_since_profile").notNull().default(0),
    nextRunAt: ts("next_run_at"),
    lastRunAt: ts("last_run_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("searches_due_idx").on(t.status, t.nextRunAt)],
);

export const properties = pgTable("properties", {
  id: uuid("id").primaryKey().defaultRandom(),
  normalizedAddress: text("normalized_address").notNull(),
  zone: text("zone").notNull(),
  operation: text("operation").notNull(),
  primaryListingId: uuid("primary_listing_id"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const listings = pgTable(
  "listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
    propertyId: uuid("property_id").references(() => properties.id, { onDelete: "set null" }),
    url: text("url").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    operation: text("operation").notNull(),
    propertyType: text("property_type").notNull(),
    price: doublePrecision("price").notNull(),
    currency: text("currency").notNull(),
    expenses: doublePrecision("expenses"),
    address: text("address").notNull(),
    normalizedAddress: text("normalized_address").notNull(),
    zone: text("zone").notNull(),
    rooms: integer("rooms"),
    areaM2: doublePrecision("area_m2"),
    garage: boolean("garage"),
    creditEligible: boolean("credit_eligible"),
    photos: jsonb("photos").$type<string[]>().notNull().default([]),
    /** Attributes the source itself declares (the mock knows them); used when vision is unavailable. */
    sourcePhotoAttributes: jsonb("source_photo_attributes").$type<string[]>().notNull().default([]),
    /** Attributes extracted from the photos (vision model or source fallback), computed once per listing. */
    photoAttributes: jsonb("photo_attributes").$type<string[]>(),
    photoAnalyzedAt: ts("photo_analyzed_at"),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIM }),
    embeddingModel: text("embedding_model"),
    embeddingText: text("embedding_text"),
    firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
    lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
    removedAt: ts("removed_at"),
    relistedAt: ts("relisted_at"),
  },
  (t) => [
    uniqueIndex("listings_source_external_idx").on(t.source, t.externalId),
    index("listings_scope_idx").on(t.operation, t.zone, t.propertyType),
    index("listings_property_idx").on(t.propertyId),
    index("listings_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
  ],
);

export const priceHistory = pgTable(
  "price_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade" }),
    price: doublePrecision("price").notNull(),
    currency: text("currency").notNull(),
    observedAt: ts("observed_at").notNull().defaultNow(),
  },
  (t) => [index("price_history_listing_idx").on(t.listingId, t.observedAt)],
);

export type RunStats = {
  catalogCandidates: number;
  fetched: number;
  newListings: number;
  priceChanges: number;
  removed: number;
  relisted: number;
  enriched: number;
  matches: number;
  novelties: number;
  notified: number;
};

export type RunError = { step: string; source?: string; message: string };

export const searchRuns = pgTable(
  "search_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    searchId: uuid("search_id")
      .notNull()
      .references(() => searches.id, { onDelete: "cascade" }),
    trigger: text("trigger", { enum: ["schedule", "manual", "agent"] }).notNull(),
    startedAt: ts("started_at").notNull().defaultNow(),
    finishedAt: ts("finished_at"),
    zones: jsonb("zones").$type<string[]>().notNull().default([]),
    sources: jsonb("sources").$type<string[]>().notNull().default([]),
    stats: jsonb("stats").$type<Partial<RunStats>>().notNull().default({}),
    errors: jsonb("errors").$type<RunError[]>().notNull().default([]),
  },
  (t) => [index("search_runs_search_idx").on(t.searchId, t.startedAt)],
);

export const searchMatches = pgTable(
  "search_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    searchId: uuid("search_id")
      .notNull()
      .references(() => searches.id, { onDelete: "cascade" }),
    propertyId: uuid("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    listingId: uuid("listing_id").references(() => listings.id, { onDelete: "set null" }),
    score: doublePrecision("score").notNull(),
    reason: text("reason").notNull(),
    currentPrice: doublePrecision("current_price"),
    currency: text("currency"),
    active: boolean("active").notNull().default(true),
    firstMatchedAt: ts("first_matched_at").notNull().defaultNow(),
    lastMatchedAt: ts("last_matched_at").notNull().defaultNow(),
    notifiedAt: ts("notified_at"),
    notifiedPrice: doublePrecision("notified_price"),
    notifiedKind: text("notified_kind", { enum: ["new", "relisted", "price_drop"] }),
    notifiedVia: text("notified_via", { enum: ["telegram", "panel"] }),
    telegramMessageId: text("telegram_message_id"),
    feedback: text("feedback", { enum: ["like", "dislike"] }),
    feedbackAt: ts("feedback_at"),
  },
  (t) => [
    uniqueIndex("search_matches_search_property_idx").on(t.searchId, t.propertyId),
    index("search_matches_rank_idx").on(t.searchId, t.score),
  ],
);

export const magicLinks = pgTable("magic_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: ts("expires_at").notNull(),
  usedAt: ts("used_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

/** Per-call record of model usage, to watch the cost of vision and embeddings. */
export const aiUsage = pgTable("ai_usage", {
  id: uuid("id").primaryKey().defaultRandom(),
  flow: text("flow").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  durationMs: integer("duration_ms"),
  error: text("error"),
  createdAt: ts("created_at").notNull().default(sql`now()`),
});

export type User = typeof users.$inferSelect;
export type Search = typeof searches.$inferSelect;
export type Listing = typeof listings.$inferSelect;
export type SearchMatch = typeof searchMatches.$inferSelect;
export type SearchRun = typeof searchRuns.$inferSelect;
