import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { searches, searchMatches, users } from "../../db/schema";
import { fakeTelegram, startTestDb, testConfig, testDeps, tickDate, type TestDb } from "./helpers";

let t: TestDb;
const config = testConfig({ telegramBotToken: null, telegramAllowedUserIds: ["777", "9"] });

vi.mock("../../lib/deps", () => ({
  appContext: () => ({ db: t.db, config }),
  runDeps: () => testDeps(t.db, { now: () => tickDate(20), config }),
}));

const { default: proposeSearch } = await import("../../agent/tools/propose_search");
const { default: saveSearch } = await import("../../agent/tools/save_search");
const { default: listSearches } = await import("../../agent/tools/list_searches");
const { default: updateSearch } = await import("../../agent/tools/update_search");
const { default: runSearchNow } = await import("../../agent/tools/run_search_now");
const { default: getPanelLink } = await import("../../agent/tools/get_panel_link");
const { handleTelegramCallback, handleTelegramMessage } = await import("../../agent/lib/telegram-handlers");

type Exec = { execute: (input: unknown, ctx: unknown) => Promise<unknown> };
const run = <T = Record<string, unknown>>(tool: unknown, input: unknown, auth: unknown) =>
  (tool as Exec).execute(input, { session: { auth: { current: auth } } }) as Promise<T>;

const telegramAuth = {
  authenticator: "telegram-webhook",
  principalId: "telegram:777",
  principalType: "user",
  attributes: { chat_id: "777", chat_type: "private", user_id: "777", username: "juana" },
};

const criteria = {
  operation: "venta",
  zones: ["Palermo", "Colegiales"],
  budget: { max: 250000, currency: "USD" },
  propertyTypes: ["ph"],
  photoAttributes: ["Luminoso", "patio"],
};

beforeAll(async () => {
  t = await startTestDb();
}, 60_000);
afterAll(async () => t?.close());

describe("agent tools (no model needed)", () => {
  it("propose_search reports what's missing and summarizes", async () => {
    const partial = await run(proposeSearch, { operation: "venta", zones: ["Palermo"] }, telegramAuth);
    expect(partial.complete).toBe(false);
    expect(partial.missing).toEqual(["presupuesto y moneda", "tipo de propiedad"]);
    const full = await run(proposeSearch, criteria, telegramAuth);
    expect(full.complete).toBe(true);
    expect(full.summary).toBe("Compra PH en Palermo, Colegiales hasta USD 250.000 · Luminoso, patio");
  });

  it("save_search creates the Telegram user and the search; list and update work", async () => {
    const saved = await run(saveSearch, { criteria, userConfirmed: true }, telegramAuth);
    expect(saved.name).toBe("PH en Palermo, Colegiales");
    expect(saved.telegramLinked).toBe(true);
    expect(saved.frequencyHours).toBe(24);
    const [u] = await t.db.select().from(users).where(eq(users.telegramChatId, "777"));
    expect(u!.name).toBe("juana");
    const [s] = await t.db.select().from(searches).where(eq(searches.id, saved.id as string));
    expect(s!.criteria.photoAttributes).toEqual(["luminoso", "patio"]); // normalized

    const list = await run<{ searches: { id: string; status: string }[] }>(listSearches, {}, telegramAuth);
    expect(list.searches.map((x) => x.id)).toEqual([saved.id]);

    const paused = await run(updateSearch, { searchId: saved.id, status: "paused", frequencyHours: 2 }, telegramAuth);
    expect(paused.status).toBe("paused");
    expect(paused.frequencyHours).toBe(6); // minimum
    await expect(
      run(updateSearch, { searchId: saved.id, status: "active" }, { ...telegramAuth, attributes: { ...telegramAuth.attributes, chat_id: "888", user_id: "888" } }),
    ).rejects.toThrow("No encontré esa búsqueda");
  });

  it("run_search_now runs and summarizes; get_panel_link returns a one-time link", async () => {
    const [s] = await t.db.select().from(searches);
    const r = await run<{ matches: number; top: unknown[]; errors: string[] }>(runSearchNow, { searchId: s!.id }, telegramAuth);
    expect(r.errors).toEqual([]);
    expect(r.matches).toBeGreaterThan(0);
    expect(r.top.length).toBeGreaterThan(0);
    const link = await run<{ url: string }>(getPanelLink, {}, telegramAuth);
    expect(link.url).toMatch(/^https:\/\/buscador\.test\/auth\/magic\?token=/);
  });

  it("rejects group chats and unknown callers", async () => {
    await expect(run(listSearches, {}, { ...telegramAuth, attributes: { ...telegramAuth.attributes, chat_type: "group" } })).rejects.toThrow("chats privados");
    await expect(run(listSearches, {}, null)).rejects.toThrow("No sé quién sos");
  });
});

describe("Telegram handlers", () => {
  const ctx = () => {
    const calls: { method: string; arg: unknown }[] = [];
    const telegram = {
      post: async (arg: unknown) => (calls.push({ method: "post", arg }), { id: "1", raw: null }),
      startTyping: async () => void calls.push({ method: "typing", arg: null }),
      answerCallbackQuery: async (arg: unknown) => (calls.push({ method: "answer", arg }), {}),
      editMessageReplyMarkup: async (arg: unknown) => (calls.push({ method: "edit", arg }), {}),
    };
    return { ctx: { telegram } as never, calls };
  };
  const message = (text: string, raw: Record<string, unknown> = {}) => ({
    attachments: [],
    caption: "",
    chat: { id: "777", type: "private" as const },
    from: { id: "777", isBot: false, username: "juana" },
    messageId: "10",
    raw,
    text,
  });

  it("/panel answers with a magic link without starting a turn", async () => {
    const { ctx: c, calls } = ctx();
    const res = await handleTelegramMessage(c, message("/panel"), { db: t.db, config });
    expect(res).toBeNull();
    expect(JSON.stringify(calls[0]!.arg)).toContain("https://buscador.test/auth/magic?token=");
  });

  it("strangers get their id back and never reach the database or the model", async () => {
    for (const text of ["hola", "/panel"]) {
      const { ctx: c, calls } = ctx();
      const m = { ...message(text), chat: { id: "666", type: "private" as const }, from: { id: "666", isBot: false } };
      expect(await handleTelegramMessage(c, m, { db: t.db, config })).toBeNull();
      expect(calls.map((x) => x.method)).toEqual(["post"]);
      expect(JSON.stringify(calls[0]!.arg)).toContain("666");
      expect(JSON.stringify(calls[0]!.arg)).not.toContain("token=");
    }
    expect(await t.db.select().from(users).where(eq(users.telegramChatId, "666"))).toEqual([]);

    // An empty list closes the bot instead of opening it.
    const { ctx: c } = ctx();
    const closed = testConfig({ telegramAllowedUserIds: [] });
    expect(await handleTelegramMessage(c, message("hola"), { db: t.db, config: closed })).toBeNull();

    const cb = ctx();
    await handleTelegramCallback(cb.ctx, { id: "q0", data: "x", from: { id: "666", isBot: false }, raw: {} }, { db: t.db, config });
    expect(JSON.stringify(cb.calls)).toContain("Este bot es privado");
  });

  it("text starts a turn as the Telegram user; group chats are ignored", async () => {
    const { ctx: c } = ctx();
    const res = await handleTelegramMessage(c, message("hola"), { db: t.db, config });
    expect(res?.auth?.principalId).toBe("telegram:777");
    const group = { ...message("hola"), chat: { id: "-5", type: "group" as const } };
    expect(await handleTelegramMessage(c, group, { db: t.db, config })).toBeNull();
  });

  it("a voice note becomes text in the message (transcription failure is explained)", async () => {
    const { ctx: c } = ctx();
    const m = message("", { voice: { file_id: "abc" } });
    const res = await handleTelegramMessage(c, m, { db: t.db, config, downloadVoice: async () => new Uint8Array([1, 2]) });
    expect(res?.auth).toBeTruthy();
    expect(m.text).toContain("🎤 [La transcripción de la nota de voz falló");
  });

  it("👍 on an alert saves feedback and marks the button", async () => {
    const [m] = await t.db.select().from(searchMatches).limit(1);
    const { ctx: c, calls } = ctx();
    await handleTelegramCallback(
      c,
      { id: "q1", data: `fb:${m!.id}:like`, from: { id: "777", isBot: false }, message: { chat: { id: "777", type: "private" }, messageId: "55" }, raw: {} },
      { db: t.db, config },
    );
    const [after] = await t.db.select().from(searchMatches).where(eq(searchMatches.id, m!.id));
    expect(after!.feedback).toBe("like");
    expect(calls.map((x) => x.method)).toEqual(["answer", "edit"]);
    expect(JSON.stringify(calls[1]!.arg)).toContain("✅ Me gusta");

    // Someone else's chat can't vote.
    const other = ctx();
    await handleTelegramCallback(
      other.ctx,
      { id: "q2", data: `fb:${m!.id}:dislike`, from: { id: "9", isBot: false }, message: { chat: { id: "9", type: "private" }, messageId: "55" }, raw: {} },
      { db: t.db, config },
    );
    expect(JSON.stringify(other.calls[0]!.arg)).toContain("No encontré ese aviso");
  });
});
