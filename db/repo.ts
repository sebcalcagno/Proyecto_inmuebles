import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { AppConfig } from "../core/config";
import {
  clampFrequency,
  defaultSearchName,
  normalizeCriteria,
  type SearchCriteria,
} from "../core/criteria";
import { embedTexts } from "../core/embeddings";
import { summarizePreferences } from "../core/profile";
import { currentEmbeddingModel } from "../core/run";
import type { UsageEntry } from "../core/usage";
import type { Db } from "./client";
import { aiUsage, listings, magicLinks, searches, searchMatches, users, type Search, type User } from "./schema";

// ─── Users ──────────────────────────────────────────────────────────

export async function upsertTelegramUser(
  db: Db,
  input: { chatId: string; userId?: string | null; name?: string | null },
): Promise<User> {
  const [u] = await db
    .insert(users)
    .values({ telegramChatId: input.chatId, telegramUserId: input.userId ?? null, name: input.name ?? null })
    .onConflictDoUpdate({
      target: users.telegramChatId,
      set: {
        telegramUserId: sql`coalesce(excluded.telegram_user_id, ${users.telegramUserId})`,
        name: sql`coalesce(excluded.name, ${users.name})`,
      },
    })
    .returning();
  return u!;
}

export async function getUser(db: Db, id: string): Promise<User | null> {
  const [u] = await db.select().from(users).where(eq(users.id, id));
  return u ?? null;
}

/** Local-only user for development without Telegram. */
export async function getOrCreateDevUser(db: Db): Promise<User> {
  const [u] = await db.select().from(users).where(eq(users.name, "Usuario de prueba (dev)")).limit(1);
  if (u) return u;
  const [created] = await db.insert(users).values({ name: "Usuario de prueba (dev)" }).returning();
  return created!;
}

// ─── Searches ───────────────────────────────────────────────────────

export async function createSearch(
  db: Db,
  userId: string,
  criteria: SearchCriteria,
  opts: { frequencyHours?: number; name?: string; now?: Date } = {},
): Promise<Search> {
  const c = normalizeCriteria(criteria);
  const [s] = await db
    .insert(searches)
    .values({
      userId,
      criteria: c,
      name: opts.name?.trim() || defaultSearchName(c),
      frequencyHours: clampFrequency(opts.frequencyHours),
      // First run as soon as the dispatcher passes.
      nextRunAt: opts.now ?? new Date(),
    })
    .returning();
  return s!;
}

export async function listSearches(db: Db, userId: string): Promise<Search[]> {
  return db.select().from(searches).where(eq(searches.userId, userId)).orderBy(desc(searches.createdAt));
}

export async function getSearchForUser(db: Db, userId: string, searchId: string): Promise<Search | null> {
  const [s] = await db
    .select()
    .from(searches)
    .where(and(eq(searches.id, searchId), eq(searches.userId, userId)));
  return s ?? null;
}

export async function updateSearch(
  db: Db,
  userId: string,
  searchId: string,
  patch: {
    criteria?: SearchCriteria;
    frequencyHours?: number;
    status?: "active" | "paused";
    name?: string;
    preferenceProfile?: string | null;
  },
  config?: AppConfig,
): Promise<Search | null> {
  const current = await getSearchForUser(db, userId, searchId);
  if (!current) return null;
  const set: Partial<typeof searches.$inferInsert> = { updatedAt: new Date() };
  if (patch.criteria) set.criteria = normalizeCriteria(patch.criteria);
  if (patch.frequencyHours !== undefined) set.frequencyHours = clampFrequency(patch.frequencyHours);
  if (patch.name !== undefined && patch.name.trim()) set.name = patch.name.trim();
  if (patch.status) {
    set.status = patch.status;
    if (patch.status === "active" && current.status === "paused") set.nextRunAt = new Date();
  }
  if (patch.preferenceProfile !== undefined) {
    set.preferenceProfile = patch.preferenceProfile?.trim() || null;
    set.profileEditedByUser = true;
    Object.assign(set, await profileEmbeddingFields(set.preferenceProfile ?? null, config));
  }
  const [s] = await db.update(searches).set(set).where(eq(searches.id, searchId)).returning();
  return s ?? null;
}

async function profileEmbeddingFields(text: string | null, config?: AppConfig) {
  if (!text || !config) return { profileEmbedding: null, profileEmbeddingModel: null };
  const { model, vectors } = await embedTexts([text], config);
  return { profileEmbedding: vectors[0]!, profileEmbeddingModel: model };
}

// ─── Feedback and preference profile ────────────────────────────────

/**
 * Saves 👍/👎 for a match, checking it belongs to the user (by user id or Telegram chat).
 * Every `profileEvery` feedbacks, the preference profile is regenerated unless the
 * user wrote it by hand.
 */
export async function recordFeedback(
  db: Db,
  config: AppConfig,
  input: { matchId: string; feedback: "like" | "dislike"; userId?: string; telegramChatId?: string },
): Promise<{ ok: true; searchId: string; telegramMessageId: string | null } | { ok: false }> {
  const [row] = await db
    .select({ match: searchMatches, search: searches, user: users })
    .from(searchMatches)
    .innerJoin(searches, eq(searches.id, searchMatches.searchId))
    .innerJoin(users, eq(users.id, searches.userId))
    .where(eq(searchMatches.id, input.matchId));
  if (!row) return { ok: false };
  const owner =
    (input.userId && row.user.id === input.userId) ||
    (input.telegramChatId && row.user.telegramChatId === input.telegramChatId);
  if (!owner) return { ok: false };

  const changed = row.match.feedback !== input.feedback;
  await db
    .update(searchMatches)
    .set({ feedback: input.feedback, feedbackAt: new Date() })
    .where(eq(searchMatches.id, input.matchId));
  if (changed) {
    const [s] = await db
      .update(searches)
      .set({ feedbackSinceProfile: sql`${searches.feedbackSinceProfile} + 1` })
      .where(eq(searches.id, row.search.id))
      .returning();
    if (s && s.feedbackSinceProfile >= config.profileEvery && !s.profileEditedByUser) {
      await refreshPreferenceProfile(db, config, s.id);
    }
  }
  return { ok: true, searchId: row.search.id, telegramMessageId: row.match.telegramMessageId };
}

/** Rebuilds the profile text from feedback and embeds it, so it enters the ranking. */
export async function refreshPreferenceProfile(db: Db, config: AppConfig, searchId: string, force = false) {
  const [s] = await db.select().from(searches).where(eq(searches.id, searchId));
  if (!s) return null;
  const rows = await db
    .select({
      feedback: searchMatches.feedback,
      propertyType: listings.propertyType,
      zone: listings.zone,
      rooms: listings.rooms,
      areaM2: listings.areaM2,
      price: listings.price,
      currency: listings.currency,
      garage: listings.garage,
      photoAttributes: listings.photoAttributes,
      sourcePhotoAttributes: listings.sourcePhotoAttributes,
    })
    .from(searchMatches)
    .innerJoin(listings, eq(listings.id, searchMatches.listingId))
    .where(and(eq(searchMatches.searchId, searchId), sql`${searchMatches.feedback} is not null`));
  const text = await summarizePreferences(
    s.criteria,
    rows.map((r) => ({ ...r, feedback: r.feedback!, attributes: r.photoAttributes ?? r.sourcePhotoAttributes })),
    config,
    (e) => logUsage(db, e),
  );
  if (!text) return s;
  const { model, vectors } = await embedTexts([text], config, (e) => logUsage(db, e));
  const [updated] = await db
    .update(searches)
    .set({
      preferenceProfile: text,
      profileEmbedding: vectors[0]!,
      profileEmbeddingModel: model,
      feedbackSinceProfile: 0,
      ...(force ? { profileEditedByUser: false } : {}),
    })
    .where(eq(searches.id, searchId))
    .returning();
  return updated ?? s;
}

export { currentEmbeddingModel };

// ─── Magic links ────────────────────────────────────────────────────

export const MAGIC_LINK_TTL_MS = 15 * 60_000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export async function createMagicLink(db: Db, userId: string, appUrl: string, now = new Date()): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(magicLinks).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + MAGIC_LINK_TTL_MS),
  });
  return `${appUrl}/auth/magic?token=${token}`;
}

/** Single use: marks the link used in the same statement that validates it. */
export async function consumeMagicLink(db: Db, token: string, now = new Date()): Promise<string | null> {
  const [row] = await db
    .update(magicLinks)
    .set({ usedAt: now })
    .where(and(eq(magicLinks.tokenHash, hashToken(token)), isNull(magicLinks.usedAt), gt(magicLinks.expiresAt, now)))
    .returning({ userId: magicLinks.userId });
  return row?.userId ?? null;
}

// ─── Usage ──────────────────────────────────────────────────────────

export async function logUsage(db: Db, e: UsageEntry) {
  await db.insert(aiUsage).values({
    flow: e.flow,
    model: e.model,
    inputTokens: e.inputTokens ?? null,
    outputTokens: e.outputTokens ?? null,
    durationMs: e.durationMs ?? null,
    error: e.error ?? null,
  });
}
