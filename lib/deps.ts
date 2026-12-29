import { loadConfig, type AppConfig } from "../core/config";
import { getProviders } from "../core/providers";
import type { RunDeps } from "../core/run";
import { TelegramApi } from "../core/telegram";
import { getDb, type Db } from "../db/client";
import { logUsage } from "../db/repo";

/** Wires the run dependencies from the environment (used by the agent, routes and scripts). */
export function runDeps(overrides: Partial<RunDeps> = {}): RunDeps {
  const config = overrides.config ?? loadConfig();
  const db = overrides.db ?? getDb();
  return {
    db,
    config,
    providers: getProviders(config),
    telegram: config.telegramBotToken ? new TelegramApi(config.telegramBotToken) : null,
    usage: (e) => logUsage(db, e),
    ...overrides,
  };
}

export function appContext(): { db: Db; config: AppConfig } {
  return { db: getDb(), config: loadConfig() };
}
