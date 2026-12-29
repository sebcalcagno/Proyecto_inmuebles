import type { User } from "../../db/schema";
import { getOrCreateDevUser, getUser, upsertTelegramUser } from "../../db/repo";
import { appContext } from "../../lib/deps";

type Auth = {
  authenticator: string;
  principalId: string;
  principalType: string;
  attributes: Readonly<Record<string, string | readonly string[]>>;
} | null;

const attr = (a: Auth, k: string) => {
  const v = a?.attributes[k];
  return typeof v === "string" ? v : undefined;
};

/**
 * Maps the caller of this turn to our user:
 * - Telegram: the private chat id (created on first contact);
 * - panel: the user id from the session cookie;
 * - eve dev / local development: a dev user.
 */
export async function resolveUser(auth: Auth): Promise<User> {
  const { db } = appContext();
  if (!auth) throw new Error("No sé quién sos. Escribime desde Telegram o entrá al panel.");
  if (auth.authenticator === "telegram-webhook") {
    if (attr(auth, "chat_type") !== "private") throw new Error("Por ahora solo funciono en chats privados.");
    return upsertTelegramUser(db, {
      chatId: attr(auth, "chat_id")!,
      userId: attr(auth, "user_id"),
      name: attr(auth, "username") ?? null,
    });
  }
  if (auth.authenticator === "app") {
    const user = await getUser(db, auth.principalId);
    if (!user) throw new Error("La sesión del panel no corresponde a ningún usuario.");
    return user;
  }
  if (auth.principalId === "local-dev" || auth.authenticator.includes("local")) return getOrCreateDevUser(db);
  throw new Error(`Origen no soportado: ${auth.authenticator}`);
}
