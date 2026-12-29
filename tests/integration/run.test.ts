import { and, eq, isNotNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SearchCriteria } from "../../core/criteria";
import { parseFeedbackData } from "../../core/notify";
import { runDueSearches, RunInProgressError, runSearch } from "../../core/run";
import {
  consumeMagicLink,
  createMagicLink,
  createSearch,
  recordFeedback,
  upsertTelegramUser,
} from "../../db/repo";
import { listings, properties, searches, searchMatches, searchRuns } from "../../db/schema";
import { fakeTelegram, startTestDb, testConfig, testDeps, tickDate, type TestDb } from "./helpers";

const criteria: SearchCriteria = {
  operation: "venta",
  zones: ["Palermo", "Villa Crespo", "Colegiales"],
  budget: { max: 400_000, currency: "USD" },
  propertyTypes: ["ph", "departamento"],
  minRooms: 2,
};

let t: TestDb;

beforeAll(async () => {
  t = await startTestDb();
}, 60_000);

afterAll(async () => {
  await t?.close();
});

describe("a search run end to end (mock provider, fake Telegram)", () => {
  it("first run notifies, a second run at the same time notifies nothing, later runs only notify novelties", async () => {
    const { db } = t;
    const user = await upsertTelegramUser(db, { chatId: "111", userId: "111", name: "ana" });
    const s = await createSearch(db, user.id, criteria, { now: tickDate(10) });
    const tg = fakeTelegram();
    let now = tickDate(10);
    const deps = testDeps(db, { now: () => now, telegram: tg.api });

    const r1 = await runSearch(deps, s.id, "manual");
    expect(r1.errors).toEqual([]);
    expect(r1.stats.fetched).toBeGreaterThan(20);
    expect(r1.stats.newListings).toBe(r1.stats.fetched);
    expect(r1.stats.matches).toBeGreaterThan(5);
    expect(r1.stats.novelties).toBe(r1.stats.matches);
    expect(r1.stats.notified).toBe(8); // MAX_ALERTS_PER_RUN
    const photos = tg.sent.filter((m) => m.method === "sendPhoto");
    expect(photos).toHaveLength(8);
    expect(photos[0]!.chatId).toBe("111");
    expect(photos[0]!.caption).toContain("🆕 Nuevo");
    expect(parseFeedbackData((photos[0]!.replyMarkup as { inline_keyboard: { callback_data: string }[][] }).inline_keyboard[0]![0]!.callback_data)).not.toBeNull();
    // Overflow summary and panel-only marking.
    expect(tg.sent.at(-1)!.text).toContain("novedades más");
    const unnotified = await db
      .select()
      .from(searchMatches)
      .where(and(eq(searchMatches.searchId, s.id), sql`${searchMatches.notifiedAt} is null`));
    expect(unnotified).toHaveLength(0);

    // Dedup: listings on both portals collapse into one property.
    const [{ nListings }] = (await db.select({ nListings: sql<number>`count(*)::int` }).from(listings)) as [{ nListings: number }];
    const [{ nProps }] = (await db.select({ nProps: sql<number>`count(*)::int` }).from(properties)) as [{ nProps: number }];
    expect(nProps).toBeLessThan(nListings);

    // Same market moment → nothing new.
    tg.sent.length = 0;
    const r2 = await runSearch(deps, s.id, "manual");
    expect(r2.stats.newListings).toBe(0);
    expect(r2.stats.novelties).toBe(0);
    expect(tg.sent).toHaveLength(0);

    // Two weeks later: new arrivals, price drops, removals and relistings.
    now = tickDate(10 + 24 * 14);
    const r3 = await runSearch(deps, s.id, "schedule");
    expect(r3.stats.newListings).toBeGreaterThan(0);
    expect(r3.stats.priceChanges + r3.stats.removed).toBeGreaterThan(0);
    expect(r3.stats.novelties).toBeGreaterThan(0);
    const kinds = tg.sent.filter((m) => m.method === "sendPhoto").map((m) => m.caption!.split(" · ")[0]);
    for (const k of kinds) expect(["🆕 Nuevo", "📉 Bajó de precio", "🔁 Volvió a publicarse"]).toContain(k);

    const runs = await db.select().from(searchRuns).where(eq(searchRuns.searchId, s.id));
    expect(runs).toHaveLength(3);
    expect(runs.every((r) => r.finishedAt !== null)).toBe(true);
    const [after] = await db.select().from(searches).where(eq(searches.id, s.id));
    expect(after!.nextRunAt!.getTime()).toBe(after!.lastRunAt!.getTime() + 24 * 3_600_000);
  });

  it("marks listings the sources stopped returning as removed", async () => {
    const { db } = t;
    const removed = await db.select().from(listings).where(isNotNull(listings.removedAt));
    expect(removed.length).toBeGreaterThan(0);
  });

  it("without Telegram, novelties go to the panel only", async () => {
    const { db } = t;
    const user = await upsertTelegramUser(db, { chatId: "222" });
    const s = await createSearch(db, user.id, { ...criteria, zones: ["Belgrano"] });
    const deps = testDeps(db, { now: () => tickDate(10), telegram: null });
    const r = await runSearch(deps, s.id, "manual");
    expect(r.stats.notified).toBe(0);
    const ms = await db.select().from(searchMatches).where(eq(searchMatches.searchId, s.id));
    expect(ms.length).toBeGreaterThan(0);
    expect(ms.every((m) => m.notifiedVia === "panel")).toBe(true);
  });

  it("feedback refreshes the preference profile and changes the order of the next run (stage 3)", async () => {
    const { db } = t;
    const config = testConfig({ maxAlertsPerRun: 50 });
    const user = await upsertTelegramUser(db, { chatId: "333" });
    const c: SearchCriteria = {
      operation: "venta",
      zones: ["Palermo", "Villa Crespo", "Colegiales", "Almagro", "Caballito"],
      budget: { max: 500_000, currency: "USD" },
      propertyTypes: ["ph", "departamento"],
    };
    const s = await createSearch(db, user.id, c);
    const deps = testDeps(db, { now: () => tickDate(30), telegram: fakeTelegram().api, config });
    const r1 = await runSearch(deps, s.id, "manual");
    const before = await db
      .select({ id: searchMatches.id, score: searchMatches.score, type: listings.propertyType, attrs: listings.photoAttributes })
      .from(searchMatches)
      .innerJoin(listings, eq(listings.id, searchMatches.listingId))
      .where(eq(searchMatches.searchId, s.id));
    expect(before.length).toBe(r1.stats.matches);

    // Like luminous PHs, dislike apartments.
    const liked = before.filter((m) => m.type === "ph" && m.attrs?.includes("luminoso")).slice(0, 3);
    const disliked = before.filter((m) => m.type === "departamento").slice(0, 3);
    expect(liked.length).toBe(3);
    for (const m of liked) expect((await recordFeedback(db, config, { matchId: m.id, feedback: "like", telegramChatId: "333" })).ok).toBe(true);
    for (const m of disliked) await recordFeedback(db, config, { matchId: m.id, feedback: "dislike", telegramChatId: "333" });
    // Somebody else can't vote on this match.
    expect((await recordFeedback(db, config, { matchId: liked[0]!.id, feedback: "dislike", telegramChatId: "999" })).ok).toBe(false);

    const [withProfile] = await db.select().from(searches).where(eq(searches.id, s.id));
    expect(withProfile!.preferenceProfile).toContain("Te gustan");
    expect(withProfile!.profileEmbedding).not.toBeNull();

    const avgRank = (rows: { id: string }[], ids: Set<string>) => {
      const ranks = rows.map((r, i) => (ids.has(r.id) ? i : -1)).filter((i) => i >= 0);
      return ranks.reduce((a, b) => a + b, 0) / ranks.length;
    };
    const phLuminous = new Set(before.filter((m) => m.type === "ph" && m.attrs?.includes("luminoso")).map((m) => m.id));
    const rankBefore = avgRank([...before].sort((a, b) => b.score - a.score), phLuminous);

    await runSearch(deps, s.id, "manual");
    const after = await db
      .select({ id: searchMatches.id, score: searchMatches.score })
      .from(searchMatches)
      .where(eq(searchMatches.searchId, s.id))
      .orderBy(sql`${searchMatches.score} desc`);
    const rankAfter = avgRank(after, phLuminous);
    expect(rankAfter).toBeLessThan(rankBefore); // luminous PHs moved up
  });

  it("the dispatcher runs only due searches and never the same one twice", async () => {
    const { db } = t;
    await db.update(searches).set({ nextRunAt: tickDate(100_000) }); // nothing due
    const user = await upsertTelegramUser(db, { chatId: "444" });
    const due = await createSearch(db, user.id, { ...criteria, zones: ["Núñez"] }, { now: tickDate(40) });
    const paused = await createSearch(db, user.id, { ...criteria, zones: ["Saavedra"] }, { now: tickDate(40) });
    await db.update(searches).set({ status: "paused" }).where(eq(searches.id, paused.id));
    const deps = testDeps(db, { now: () => tickDate(41) });
    const [a, b] = await Promise.all([runDueSearches(deps), runDueSearches(deps)]);
    const ran = [...a, ...b].map((r) => r.searchId);
    expect(ran).toEqual([due.id]);
  });

  it("a run in progress blocks any other trigger; a dead one doesn't", async () => {
    const { db } = t;
    const user = await upsertTelegramUser(db, { chatId: "555" });
    const s = await createSearch(db, user.id, { ...criteria, zones: ["Recoleta"] }, { now: tickDate(40) });
    const tg = fakeTelegram();
    const deps = testDeps(db, { now: () => tickDate(41), telegram: tg.api });

    // The agent's run is waiting for its source when the panel and the cron arrive.
    let release!: () => void;
    let fetching!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const started = new Promise<void>((r) => (fetching = r));
    const mock = deps.providers[0]!;
    const slow = {
      ...deps,
      providers: [{ ...mock, search: async (...a: Parameters<typeof mock.search>) => (fetching(), await gate, mock.search(...a)) }],
    };
    const first = runSearch(slow, s.id, "agent");
    await started;
    await expect(runSearch(deps, s.id, "manual")).rejects.toThrow(RunInProgressError);
    expect(await runDueSearches(deps)).toEqual([]);
    release();
    const r = await first;
    expect(r.errors).toEqual([]);
    expect(tg.sent.filter((m) => m.method === "sendPhoto")).toHaveLength(r.stats.notified);
    expect(await db.select().from(searchRuns).where(eq(searchRuns.searchId, s.id))).toHaveLength(1);

    // A run cut by the platform never finishes; after 10 minutes it stops blocking.
    const at = tickDate(41).getTime();
    await db.insert(searchRuns).values({ searchId: s.id, trigger: "schedule", startedAt: new Date(at - 9 * 60_000) });
    await expect(runSearch(deps, s.id, "manual")).rejects.toThrow(RunInProgressError);
    const later = testDeps(db, { now: () => new Date(at + 2 * 60_000) });
    expect((await runSearch(later, s.id, "manual")).errors).toEqual([]);
  });
});

describe("magic links", () => {
  it("are single use and expire", async () => {
    const { db } = t;
    const user = await upsertTelegramUser(db, { chatId: "555" });
    const now = new Date("2026-11-07T12:00:00Z");
    const url = await createMagicLink(db, user.id, "https://buscador.test", now);
    const token = new URL(url).searchParams.get("token")!;
    expect(await consumeMagicLink(db, token, now)).toBe(user.id);
    expect(await consumeMagicLink(db, token, now)).toBeNull();
    const url2 = await createMagicLink(db, user.id, "https://buscador.test", now);
    const token2 = new URL(url2).searchParams.get("token")!;
    expect(await consumeMagicLink(db, token2, new Date(now.getTime() + 16 * 60_000))).toBeNull();
  });
});
