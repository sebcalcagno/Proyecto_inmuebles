import { embedMany } from "ai";
import type { AppConfig } from "./config";
import { stripAccents } from "./normalize";
import { normalize } from "./vectors";
import { recordUsage, type UsageRecorder } from "./usage";

export const EMBEDDING_DIM = 1536;
export const LOCAL_EMBEDDING_MODEL = "local-hash-v1";

/**
 * Feature-hashing embedding (unigrams + bigrams), L2-normalized. Used when no model
 * key is configured, so ranking and tests work offline. Similar texts share tokens and
 * therefore direction, which is all the learned ranking term needs.
 */
export function localEmbedding(text: string, dim = EMBEDDING_DIM): number[] {
  const tokens = stripAccents(text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
  const v = new Array<number>(dim).fill(0);
  const add = (s: string, w: number) => {
    const h = fnv1a(s);
    v[h % dim]! += (h & 0x80000000 ? -1 : 1) * w;
  };
  tokens.forEach((t, i) => {
    add(t, 1);
    if (i > 0) add(`${tokens[i - 1]}_${t}`, 0.5);
  });
  return normalize(v);
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export type EmbedResult = { model: string; vectors: number[][] };

/** Embeds texts with the configured model, or the local fallback when there's no key or it fails. */
export async function embedTexts(texts: string[], config: AppConfig, usage?: UsageRecorder): Promise<EmbedResult> {
  if (texts.length === 0) return { model: LOCAL_EMBEDDING_MODEL, vectors: [] };
  if (config.aiGatewayKey) {
    const started = Date.now();
    try {
      const { embeddings, usage: u } = await embedMany({ model: config.embeddingModel, values: texts });
      await recordUsage(usage, { flow: "embeddings", model: config.embeddingModel, inputTokens: u?.tokens, durationMs: Date.now() - started });
      if (embeddings[0]?.length === EMBEDDING_DIM) return { model: config.embeddingModel, vectors: embeddings };
      throw new Error(`Embedding dimension ${embeddings[0]?.length} != ${EMBEDDING_DIM}`);
    } catch (error) {
      await recordUsage(usage, { flow: "embeddings", model: config.embeddingModel, durationMs: Date.now() - started, error: String(error) });
      throw error;
    }
  }
  return { model: LOCAL_EMBEDDING_MODEL, vectors: texts.map((t) => localEmbedding(t)) };
}

/** Canonical text embedded for a listing: what it is, where, and what it looks like. */
export function listingEmbeddingText(l: {
  propertyType: string;
  operation: string;
  zone: string;
  rooms: number | null;
  areaM2: number | null;
  garage: boolean | null;
  attributes: string[];
  description: string;
}): string {
  return [
    l.propertyType,
    l.operation,
    l.zone,
    l.rooms ? `${l.rooms} ambientes` : "",
    l.areaM2 ? `${Math.round(l.areaM2)} m2` : "",
    l.garage ? "cochera" : "",
    l.attributes.join(", "),
    l.description.slice(0, 400),
  ]
    .filter(Boolean)
    .join(". ");
}
