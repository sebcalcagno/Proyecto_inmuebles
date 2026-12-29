import { telegramChannel } from "eve/channels/telegram";
import { appContext } from "../../lib/deps";
import { handleTelegramCallback, handleTelegramMessage } from "../lib/telegram-handlers";

/**
 * Telegram is both a conversation surface (eve answers private chats) and where alerts
 * arrive. On top of eve's defaults: /panel, voice-note transcription, and the 👍/👎
 * buttons of alerts, which eve hands to onCallbackQuery. See agent/lib/telegram-handlers.ts.
 */
export default telegramChannel({
  botUsername: process.env.TELEGRAM_BOT_USERNAME || undefined,
  uploadPolicy: { allowedMediaTypes: ["image/*"], maxBytes: 10 * 1024 * 1024 },
  onMessage: (ctx, message) => handleTelegramMessage(ctx, message, appContext()),
  onCallbackQuery: (ctx, query) => handleTelegramCallback(ctx, query, appContext()),
});
