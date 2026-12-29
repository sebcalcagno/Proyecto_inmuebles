"use server";

import { revalidatePath } from "next/cache";
import { searchCriteriaSchema, type SearchCriteria } from "@/core/criteria";
import { RunInProgressError, runSearch } from "@/core/run";
import { getSearchForUser, recordFeedback, refreshPreferenceProfile, updateSearch } from "@/db/repo";
import { requireUser } from "@/lib/auth";
import { appContext, runDeps } from "@/lib/deps";

export type ActionState = { ok: boolean; message: string } | null;

async function owned(searchId: string) {
  const user = await requireUser();
  const { db } = appContext();
  const s = await getSearchForUser(db, user.id, searchId);
  if (!s) throw new Error("Búsqueda no encontrada");
  return { user, search: s };
}

export async function runNowAction(searchId: string): Promise<ActionState> {
  await owned(searchId);
  const r = await runSearch(runDeps(), searchId, "manual").catch((error) => {
    if (error instanceof RunInProgressError) return error;
    throw error;
  });
  if (r instanceof RunInProgressError) return { ok: false, message: r.message };
  revalidatePath(`/searches/${searchId}`);
  const err = r.errors.length ? ` · ${r.errors.length} errores (ver log)` : "";
  return {
    ok: r.errors.length === 0,
    message: `${r.stats.matches} resultados, ${r.stats.novelties} novedades, ${r.stats.notified} avisos a Telegram${err}`,
  };
}

export async function setStatusAction(searchId: string, status: "active" | "paused") {
  const { user } = await owned(searchId);
  await updateSearch(appContext().db, user.id, searchId, { status });
  revalidatePath(`/searches/${searchId}`);
}

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
const num = (v: FormDataEntryValue | null) => (v === null || String(v).trim() === "" ? undefined : Number(String(v).replace(/\./g, "")));

export async function saveCriteriaAction(searchId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user } = await owned(searchId);
  const candidate: Partial<SearchCriteria> = {
    operation: form.get("operation") as SearchCriteria["operation"],
    zones: list(form.get("zones")),
    budget: { max: num(form.get("budgetMax")) ?? 0, min: num(form.get("budgetMin")), currency: form.get("currency") as "USD" | "ARS" },
    propertyTypes: form.getAll("propertyTypes") as SearchCriteria["propertyTypes"],
    minRooms: num(form.get("minRooms")),
    minAreaM2: num(form.get("minAreaM2")),
    garage: form.get("garage") === "on" ? true : undefined,
    maxExpenses: num(form.get("maxExpenses")),
    creditEligible: form.get("creditEligible") === "on" ? true : undefined,
    photoAttributes: list(form.get("photoAttributes")),
    notes: String(form.get("notes") ?? "").trim() || undefined,
  };
  if (!candidate.photoAttributes?.length) delete candidate.photoAttributes;
  const parsed = searchCriteriaSchema.safeParse(candidate);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" · ") };
  }
  await updateSearch(appContext().db, user.id, searchId, {
    criteria: parsed.data,
    frequencyHours: num(form.get("frequencyHours")),
    name: String(form.get("name") ?? ""),
  });
  revalidatePath(`/searches/${searchId}`);
  return { ok: true, message: "Guardado. Se aplica desde la próxima corrida." };
}

export async function saveProfileAction(searchId: string, _prev: ActionState, form: FormData): Promise<ActionState> {
  const { user } = await owned(searchId);
  const { db, config } = appContext();
  await updateSearch(db, user.id, searchId, { preferenceProfile: String(form.get("profile") ?? "") }, config);
  revalidatePath(`/searches/${searchId}`);
  return { ok: true, message: "Perfil guardado; entra al orden desde la próxima corrida." };
}

export async function regenerateProfileAction(searchId: string): Promise<ActionState> {
  await owned(searchId);
  const { db, config } = appContext();
  const s = await refreshPreferenceProfile(db, config, searchId, true);
  revalidatePath(`/searches/${searchId}`);
  return s?.preferenceProfile
    ? { ok: true, message: "Perfil regenerado desde tu feedback." }
    : { ok: false, message: "Todavía no hay feedback para resumir." };
}

export async function feedbackAction(searchId: string, matchId: string, feedback: "like" | "dislike") {
  const { user } = await owned(searchId);
  const { db, config } = appContext();
  const res = await recordFeedback(db, config, { matchId, feedback, userId: user.id });
  // Keep the Telegram message's buttons in sync with what was chosen in the panel.
  if (res.ok && res.telegramMessageId && user.telegramChatId) {
    const deps = runDeps();
    const { feedbackKeyboard } = await import("@/core/notify");
    await deps.telegram?.editMessageReplyMarkup(user.telegramChatId, res.telegramMessageId, feedbackKeyboard(matchId, feedback)).catch(() => {});
  }
  revalidatePath(`/searches/${searchId}`);
}
