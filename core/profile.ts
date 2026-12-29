import { generateText } from "ai";
import type { AppConfig } from "./config";
import { typeLabel, type SearchCriteria } from "./criteria";
import { attrKey } from "./scoring";
import { recordUsage, type UsageRecorder } from "./usage";

export type FeedbackItem = {
  feedback: "like" | "dislike";
  propertyType: string;
  zone: string;
  rooms: number | null;
  areaM2: number | null;
  price: number;
  currency: string;
  garage: boolean | null;
  attributes: string[];
};

/**
 * Short, editable text that says what the user seems to like and dislike. With a model
 * key the model writes it; otherwise it's built from attribute counts. Returns null when
 * there's no feedback yet.
 */
export async function summarizePreferences(
  criteria: SearchCriteria,
  items: FeedbackItem[],
  config: AppConfig,
  usage?: UsageRecorder,
): Promise<string | null> {
  if (!items.length) return null;
  if (config.aiGatewayKey) {
    const started = Date.now();
    const model = process.env.PROFILE_MODEL ?? config.visionModel;
    try {
      const { text, usage: u } = await generateText({
        model,
        system:
          "Resumís preferencias inmobiliarias en español rioplatense, en 2 a 4 oraciones cortas, " +
          "en segunda persona (\"Te gustan…\"). Solo lo que el feedback muestra; nada inventado.",
        prompt:
          `Criterios de la búsqueda: ${JSON.stringify(criteria)}\n\n` +
          `Feedback (like/dislike) sobre avisos:\n${items.map((i) => JSON.stringify(i)).join("\n")}`,
      });
      await recordUsage(usage, { flow: "preference-profile", model, inputTokens: u?.inputTokens, outputTokens: u?.outputTokens, durationMs: Date.now() - started });
      if (text.trim()) return text.trim();
    } catch (error) {
      await recordUsage(usage, { flow: "preference-profile", model, durationMs: Date.now() - started, error: String(error) });
    }
  }
  return heuristicProfile(items);
}

export function heuristicProfile(items: FeedbackItem[]): string {
  const count = (fb: "like" | "dislike", key: (i: FeedbackItem) => string[]) => {
    const m = new Map<string, number>();
    for (const i of items.filter((x) => x.feedback === fb)) for (const k of key(i)) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  };
  const traits = (i: FeedbackItem) => [
    typeLabel(i.propertyType),
    i.zone,
    ...i.attributes.map((a) => attrKey(a)),
    ...(i.garage ? ["cochera"] : []),
  ];
  const likes = count("like", traits);
  const dislikes = count("dislike", traits);
  const nLikes = items.filter((i) => i.feedback === "like").length;
  const nDislikes = items.length - nLikes;
  const top = (m: Map<string, number>, other: Map<string, number>, n: number) =>
    [...m.entries()]
      .filter(([k, v]) => v >= Math.max(1, Math.ceil(n / 2)) && (other.get(k) ?? 0) < v)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k]) => k);
  const liked = top(likes, dislikes, nLikes);
  const disliked = top(dislikes, likes, nDislikes);
  const parts: string[] = [];
  if (liked.length) parts.push(`Te gustan: ${liked.join(", ")}.`);
  if (disliked.length) parts.push(`No te gustan: ${disliked.join(", ")}.`);
  if (!parts.length) parts.push(`Diste ${nLikes} me gusta y ${nDislikes} no me gusta, sin un patrón claro todavía.`);
  return parts.join(" ");
}
