import { defaultTelegramAuth, type TelegramCallbackQuery, type TelegramContext, type TelegramMessage } from "eve/channels/telegram";
import type { AppConfig } from "../../core/config";
import { feedbackKeyboard, parseFeedbackData } from "../../core/notify";
import { TelegramApi } from "../../core/telegram";
import { transcribeAudio } from "../../core/transcribe";
import type { Db } from "../../db/client";
import { createMagicLink, logUsage, recordFeedback, upsertTelegramUser } from "../../db/repo";

type Env = { db: Db; config: AppConfig; downloadVoice?: (fileId: string) => Promise<Uint8Array> };

const isAllowed = (config: AppConfig, userId: string | undefined) =>
  userId !== undefined && config.telegramAllowedUserIds.includes(String(userId));

/**
 * Inbound messages. Private chats only, and only from TELEGRAM_ALLOWED_USER_IDS: anyone
 * else gets their id back, to ask for access, and never reaches the database or the model. /panel answers with a magic link without the
 * model. Voice notes are transcribed here (eve 0.91 only forwards photos and documents)
 * and the transcript is written into message.text, which eve reads after this hook to
 * build the turn, so it stays in the conversation history.
 */
export async function handleTelegramMessage(ctx: TelegramContext, message: TelegramMessage, env: Env) {
  if (message.chat.type !== "private" || message.from?.isBot) return null;
  const { db, config } = env;
  if (!isAllowed(config, message.from?.id)) {
    const id = message.from?.id;
    await ctx.telegram.post({ text: `Este bot es privado.${id ? ` Para pedir acceso, pasale tu ID a quien lo administra: ${id}` : ""}` });
    return null;
  }
  const user = await upsertTelegramUser(db, {
    chatId: message.chat.id,
    userId: message.from?.id ?? null,
    name: message.from?.username ?? message.from?.firstName ?? null,
  });

  if (/^\/panel\b/.test(message.text)) {
    const url = await createMagicLink(db, user.id, config.appUrl);
    await ctx.telegram.post({
      text: `Tu link al panel (vale 15 minutos y sirve una vez):\n${url}`,
      link_preview_options: { is_disabled: true },
    });
    return null;
  }

  const raw = message.raw as { voice?: { file_id: string }; audio?: { file_id: string } };
  const voice = raw.voice ?? raw.audio;
  if (voice) {
    await ctx.telegram.startTyping();
    let spoken: string;
    try {
      const download =
        env.downloadVoice ??
        ((id: string) => {
          if (!config.telegramBotToken) throw new Error("Falta TELEGRAM_BOT_TOKEN");
          return new TelegramApi(config.telegramBotToken).downloadFile(id);
        });
      const audio = await download(voice.file_id);
      spoken = `🎤 Nota de voz transcrita: "${await transcribeAudio(audio, config, (e) => logUsage(db, e))}"`;
    } catch (error) {
      spoken = `🎤 [La transcripción de la nota de voz falló: ${error instanceof Error ? error.message : String(error)}]`;
    }
    (message as { text: string }).text = [message.text || message.caption, spoken].filter(Boolean).join("\n");
  }

  if (!message.text.trim() && !message.caption.trim() && message.attachments.length === 0) return null;
  await ctx.telegram.startTyping();
  return { auth: defaultTelegramAuth(message) };
}

/** 👍/👎 pressed on an alert: save it, acknowledge, and mark the chosen button. */
export async function handleTelegramCallback(ctx: TelegramContext, query: TelegramCallbackQuery, env: Env) {
  if (!isAllowed(env.config, query.from?.id)) {
    await ctx.telegram.answerCallbackQuery({ callbackQueryId: query.id, text: "Este bot es privado." });
    return;
  }
  const parsed = parseFeedbackData(query.data);
  if (!parsed || !query.message) {
    await ctx.telegram.answerCallbackQuery({ callbackQueryId: query.id, text: "Acción no soportada." });
    return;
  }
  const res = await recordFeedback(env.db, env.config, {
    matchId: parsed.matchId,
    feedback: parsed.feedback,
    telegramChatId: query.message.chat.id,
  });
  if (!res.ok) {
    await ctx.telegram.answerCallbackQuery({ callbackQueryId: query.id, text: "No encontré ese aviso." });
    return;
  }
  await ctx.telegram.answerCallbackQuery({
    callbackQueryId: query.id,
    text: parsed.feedback === "like" ? "¡Anotado! Te voy a mostrar más así." : "Anotado, menos de esto.",
  });
  await ctx.telegram.editMessageReplyMarkup({
    messageId: query.message.messageId,
    replyMarkup: feedbackKeyboard(parsed.matchId, parsed.feedback),
  });
}
