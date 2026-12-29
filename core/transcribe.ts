import { transcribe } from "ai";
import type { AppConfig } from "./config";
import { recordUsage, type UsageRecorder } from "./usage";

/** Transcribes a voice note (Telegram voice or audio recorded in the panel). */
export async function transcribeAudio(
  audio: Uint8Array,
  config: AppConfig,
  usage?: UsageRecorder,
  signal?: AbortSignal,
): Promise<string> {
  if (!config.aiGatewayKey) throw new Error("No hay modelo de transcripción configurado (AI_GATEWAY_API_KEY).");
  const started = Date.now();
  try {
    const { text } = await transcribe({ model: config.transcriptionModel, audio, abortSignal: signal });
    await recordUsage(usage, { flow: "transcription", model: config.transcriptionModel, durationMs: Date.now() - started });
    return text.trim();
  } catch (error) {
    await recordUsage(usage, { flow: "transcription", model: config.transcriptionModel, durationMs: Date.now() - started, error: String(error) });
    throw error;
  }
}
