import { generateText, Output } from "ai";
import { z } from "zod";
import type { AppConfig } from "./config";
import { loadPhoto } from "./media";
import { PHOTO_TAGS } from "./providers/mock/data";
import { recordUsage, type UsageRecorder } from "./usage";

const photoAnalysisSchema = z.object({
  attributes: z
    .array(z.string())
    .describe("Atributos visibles, en minúscula y en español, preferentemente del vocabulario dado"),
});

/**
 * Attributes visible in a listing's photos. With a model key, a vision model looks at up
 * to 3 photos; without one, the source's own attributes are used (the mock declares them).
 * The caller stores the result so each listing is analyzed only once.
 */
export async function analyzePhotos(
  listing: { photos: string[]; sourcePhotoAttributes: string[] },
  config: AppConfig,
  usage?: UsageRecorder,
): Promise<{ attributes: string[]; by: "vision" | "source" }> {
  if (!config.aiGatewayKey || listing.photos.length === 0) {
    return { attributes: listing.sourcePhotoAttributes, by: "source" };
  }
  const started = Date.now();
  try {
    const images = await Promise.all(listing.photos.slice(0, 3).map((p) => loadPhoto(p)));
    const { output, usage: u } = await generateText({
      model: config.visionModel,
      output: Output.object({ schema: photoAnalysisSchema }),
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text:
                "Mirá estas fotos de un aviso inmobiliario y devolvé los atributos que se ven. " +
                `Usá este vocabulario cuando aplique: ${PHOTO_TAGS.join(", ")}. ` +
                "Podés agregar otros atributos concretos y visibles (máximo 8 en total). No inventes.",
            },
            ...images.map((img) => ({ type: "image" as const, image: img.data, mediaType: img.mediaType })),
          ],
        },
      ],
    });
    await recordUsage(usage, {
      flow: "photo-analysis",
      model: config.visionModel,
      inputTokens: u?.inputTokens,
      outputTokens: u?.outputTokens,
      durationMs: Date.now() - started,
    });
    const attributes = [...new Set(output.attributes.map((a) => a.trim().toLowerCase()).filter(Boolean))].slice(0, 8);
    return { attributes, by: "vision" };
  } catch (error) {
    await recordUsage(usage, { flow: "photo-analysis", model: config.visionModel, durationMs: Date.now() - started, error: String(error) });
    return { attributes: listing.sourcePhotoAttributes, by: "source" };
  }
}
