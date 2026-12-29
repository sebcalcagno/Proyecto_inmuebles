/** Runtime configuration read from the environment, with PoC defaults. */
export type AppConfig = {
  appUrl: string;
  /** ARS per USD, used only to compare a price against a budget in the other currency. */
  fxUsdArs: number;
  /** false = only the listings of data/inmuebles.json. */
  mockEnabled: boolean;
  mockSeed: number;
  mockTickMinutes: number;
  /** Max Telegram alerts per run; the rest are summarized with a link to the panel. */
  maxAlertsPerRun: number;
  /** Listings enriched (photos + embedding) per run; the rest wait for the next run. */
  enrichPerRun: number;
  /** Feedback events that trigger a preference-profile refresh. */
  profileEvery: number;
  telegramBotToken: string | null;
  telegramBotUsername: string | null;
  /** Telegram user ids that may use the bot. Empty means nobody. */
  telegramAllowedUserIds: string[];
  aiGatewayKey: string | null;
  visionModel: string;
  transcriptionModel: string;
  embeddingModel: string;
};

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  return {
    appUrl: (str(env.APP_URL) ?? "http://localhost:3000").replace(/\/$/, ""),
    fxUsdArs: num(env.FX_USD_ARS, 1450),
    mockEnabled: env.MOCK_ENABLED !== "false",
    mockSeed: num(env.MOCK_SEED, 42),
    mockTickMinutes: num(env.MOCK_TICK_MINUTES, 60),
    maxAlertsPerRun: num(env.MAX_ALERTS_PER_RUN, 8),
    enrichPerRun: num(env.ENRICH_PER_RUN, 40),
    profileEvery: num(env.PROFILE_EVERY, 3),
    telegramBotToken: str(env.TELEGRAM_BOT_TOKEN),
    telegramBotUsername: str(env.TELEGRAM_BOT_USERNAME),
    telegramAllowedUserIds: (env.TELEGRAM_ALLOWED_USER_IDS ?? "").split(/[\s,]+/).filter(Boolean),
    aiGatewayKey: str(env.AI_GATEWAY_API_KEY) ?? (env.VERCEL_OIDC_TOKEN ? "oidc" : null),
    visionModel: str(env.VISION_MODEL) ?? "anthropic/claude-sonnet-5.5",
    transcriptionModel: str(env.TRANSCRIPTION_MODEL) ?? "openai/whisper-1",
    embeddingModel: str(env.EMBEDDING_MODEL) ?? "openai/text-embedding-3-small",
  };
}
