import { formatMoney, typeLabel } from "./criteria";
import type { NoveltyKind } from "./novelty";

export type AlertListing = {
  matchId: string;
  kind: NoveltyKind;
  title: string;
  propertyType: string;
  zone: string;
  price: number;
  currency: string;
  previousPrice: number | null;
  rooms: number | null;
  areaM2: number | null;
  reason: string;
  url: string;
  photo: string | null;
  sourceCount: number;
};

const KIND_LABEL: Record<NoveltyKind, string> = {
  new: "🆕 Nuevo",
  relisted: "🔁 Volvió a publicarse",
  price_drop: "📉 Bajó de precio",
};

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Caption for one alert (Telegram HTML, under the 1024-char caption limit). */
export function buildCaption(a: AlertListing, searchName: string): string {
  const price =
    a.kind === "price_drop" && a.previousPrice
      ? `<s>${formatMoney(a.previousPrice, a.currency)}</s> → <b>${formatMoney(a.price, a.currency)}</b>`
      : `<b>${formatMoney(a.price, a.currency)}</b>`;
  const specs = [
    typeLabel(a.propertyType).replace(/^./, (c) => c.toUpperCase()),
    a.rooms ? `${a.rooms} amb.` : null,
    a.areaM2 ? `${Math.round(a.areaM2)} m²` : null,
    a.zone,
  ]
    .filter(Boolean)
    .join(" · ");
  const lines = [
    `${KIND_LABEL[a.kind]} · <i>${escapeHtml(searchName)}</i>`,
    price,
    escapeHtml(specs),
    `✨ ${escapeHtml(a.reason)}`,
    a.sourceCount > 1 ? `Publicado en ${a.sourceCount} portales` : null,
    `<a href="${escapeHtml(a.url)}">Ver aviso</a>`,
  ].filter(Boolean);
  return lines.join("\n").slice(0, 1024);
}

export const FEEDBACK_PREFIX = "fb";

export function feedbackKeyboard(matchId: string, selected: "like" | "dislike" | null = null) {
  return {
    inline_keyboard: [
      [
        { text: selected === "like" ? "✅ Me gusta" : "👍 Me gusta", callback_data: `${FEEDBACK_PREFIX}:${matchId}:like` },
        { text: selected === "dislike" ? "✅ No me gusta" : "👎 No me gusta", callback_data: `${FEEDBACK_PREFIX}:${matchId}:dislike` },
      ],
    ],
  };
}

export function parseFeedbackData(data: string | undefined): { matchId: string; feedback: "like" | "dislike" } | null {
  const m = data?.match(/^fb:([0-9a-f-]{36}):(like|dislike)$/);
  return m ? { matchId: m[1]!, feedback: m[2] as "like" | "dislike" } : null;
}
