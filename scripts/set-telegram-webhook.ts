/**
 * Registers the bot webhook at eve's Telegram route. eve doesn't call setWebhook itself.
 * Usage: APP_URL=https://<deploy> npm run telegram:webhook
 */
import "./env";

const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET_TOKEN: secret, APP_URL: appUrl } = process.env;
if (!token || !secret || !appUrl?.startsWith("https://")) {
  console.error("Faltan TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET_TOKEN o APP_URL (https)");
  process.exit(1);
}
const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: `${appUrl.replace(/\/$/, "")}/eve/v1/telegram`,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"],
  }),
});
console.log(await res.json());
await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ commands: [{ command: "panel", description: "Link al panel web" }] }),
});
