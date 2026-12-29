import { loadPhoto } from "./media";

/** Minimal Bot API client for what eve's channel doesn't do: alerts with our own buttons. */
export class TelegramApi {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async call<T = unknown>(method: string, body: Record<string, unknown> | FormData): Promise<T> {
    const isForm = body instanceof FormData;
    const res = await this.fetchImpl(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: isForm ? undefined : { "content-type": "application/json" },
      body: isForm ? body : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } };
    if (!json.ok) {
      const err = new Error(`Telegram ${method}: ${json.description ?? res.status}`) as Error & { retryAfter?: number };
      err.retryAfter = json.parameters?.retry_after;
      throw err;
    }
    return json.result as T;
  }

  /** Sends a photo by public URL, or uploads it when it's an app-relative path. */
  async sendPhoto(chatId: string, photo: string, caption: string, replyMarkup?: unknown): Promise<{ message_id: number }> {
    if (/^https:\/\//.test(photo)) {
      return this.call("sendPhoto", { chat_id: chatId, photo, caption, parse_mode: "HTML", reply_markup: replyMarkup });
    }
    const { data, mediaType } = await loadPhoto(photo);
    const form = new FormData();
    form.set("chat_id", chatId);
    form.set("caption", caption);
    form.set("parse_mode", "HTML");
    if (replyMarkup) form.set("reply_markup", JSON.stringify(replyMarkup));
    form.set("photo", new Blob([data as BlobPart], { type: mediaType }), "foto.jpg");
    return this.call("sendPhoto", form);
  }

  sendMessage(chatId: string, text: string, extra: Record<string, unknown> = {}) {
    return this.call<{ message_id: number }>("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", ...extra });
  }

  answerCallbackQuery(callbackQueryId: string, text?: string) {
    return this.call("answerCallbackQuery", { callback_query_id: callbackQueryId, text });
  }

  editMessageReplyMarkup(chatId: string, messageId: string | number, replyMarkup: unknown) {
    return this.call("editMessageReplyMarkup", { chat_id: chatId, message_id: Number(messageId), reply_markup: replyMarkup });
  }

  async downloadFile(fileId: string): Promise<Uint8Array> {
    const file = await this.call<{ file_path?: string }>("getFile", { file_id: fileId });
    if (!file.file_path) throw new Error("Telegram no devolvió la ruta del archivo");
    const res = await this.fetchImpl(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`);
    if (!res.ok) throw new Error(`No se pudo bajar el archivo (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
