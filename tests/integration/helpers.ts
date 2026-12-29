import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "../../db/client";
import * as schema from "../../db/schema";
import { loadConfig, type AppConfig } from "../../core/config";
import { createMockProvider } from "../../core/providers/mock";
import { TelegramApi } from "../../core/telegram";
import type { RunDeps } from "../../core/run";
import { MOCK_EPOCH } from "../../core/providers/mock/world";

export type TestDb = { db: Db; close: () => Promise<void> };

/** In-memory Postgres (PGlite + pgvector), migrated with the real migrations. */
export async function startTestDb(): Promise<TestDb> {
  const pg = await PGlite.create({ extensions: { vector } });
  await pg.exec("create extension if not exists vector");
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: "db/migrations" });
  return { db: db as unknown as Db, close: () => pg.close() };
}

export type SentMessage = { method: string; chatId: string; caption?: string; text?: string; replyMarkup?: unknown };

/** TelegramApi over a fake fetch that records what would be sent. */
export function fakeTelegram() {
  const sent: SentMessage[] = [];
  let nextId = 1000;
  const fetchImpl = (async (url: string | URL, init?: RequestInit) => {
    const method = String(url).split("/").pop()!;
    let body: Record<string, unknown> = {};
    if (init?.body instanceof FormData) {
      for (const [k, v] of init.body.entries()) body[k] = typeof v === "string" ? v : "[file]";
      if (typeof body.reply_markup === "string") body.reply_markup = JSON.parse(body.reply_markup);
    } else if (typeof init?.body === "string") body = JSON.parse(init.body);
    sent.push({
      method,
      chatId: String(body.chat_id),
      caption: body.caption as string | undefined,
      text: body.text as string | undefined,
      replyMarkup: body.reply_markup,
    });
    return new Response(JSON.stringify({ ok: true, result: { message_id: nextId++ } }));
  }) as typeof fetch;
  return { api: new TelegramApi("test-token", fetchImpl), sent };
}

export const tickDate = (tick: number) => new Date(MOCK_EPOCH + tick * 3_600_000);

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({ APP_URL: "https://buscador.test" }),
    aiGatewayKey: null,
    telegramBotToken: "test-token",
    ...overrides,
  };
}

export function testDeps(db: Db, opts: { now: () => Date; telegram?: TelegramApi | null; config?: AppConfig }): RunDeps {
  const config = opts.config ?? testConfig();
  return {
    db,
    config,
    providers: [createMockProvider({ seed: config.mockSeed, tickMinutes: 60, appUrl: config.appUrl })],
    telegram: opts.telegram ?? null,
    now: opts.now,
    telegramDelayMs: 0,
  };
}
