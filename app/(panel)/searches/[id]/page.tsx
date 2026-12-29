import Link from "next/link";
import { notFound } from "next/navigation";
import { describeCriteria, formatMoney, typeLabel } from "@/core/criteria";
import { MOCK_SOURCES } from "@/core/providers/mock/data";
import { OWN_SOURCE } from "@/core/providers/own";
import { recentRuns, searchMatchesWithListings } from "@/db/queries";
import { getSearchForUser } from "@/db/repo";
import { requireUser } from "@/lib/auth";
import { appContext } from "@/lib/deps";
import { formatDateTime, relative } from "@/lib/format";
import { CriteriaForm, FeedbackButtons, ProfileForm, RunNowButton, StatusToggle } from "@/components/search-forms";
import {
  feedbackAction,
  regenerateProfileAction,
  runNowAction,
  saveCriteriaAction,
  saveProfileAction,
  setStatusAction,
} from "./actions";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = Object.fromEntries([...Object.values(MOCK_SOURCES), OWN_SOURCE].map((s) => [s.id, s.label]));
const KIND: Record<string, { label: string; cls: string }> = {
  new: { label: "Nuevo", cls: "bg-sky-50 text-sky-700" },
  relisted: { label: "Republicado", cls: "bg-violet-50 text-violet-700" },
  price_drop: { label: "Bajó de precio", cls: "bg-amber-50 text-amber-800" },
};

export default async function SearchDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const { db } = appContext();
  const search = await getSearchForUser(db, user.id, id);
  if (!search) notFound();
  const [matches, runs] = await Promise.all([searchMatchesWithListings(db, id), recentRuns(db, id)]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/searches" className="text-sm text-stone-500 hover:text-stone-800">
            ← Búsquedas
          </Link>
          <h1 className="mt-1 text-xl font-semibold">{search.name}</h1>
          <p className="text-sm text-stone-600">{describeCriteria(search.criteria)}</p>
          <p className="mt-1 text-xs text-stone-500">
            {search.status === "active" ? `Corre cada ${search.frequencyHours} h · próxima ${relative(search.nextRunAt)}` : "Pausada"} · última{" "}
            {relative(search.lastRunAt)}
          </p>
        </div>
        <div className="flex items-start gap-2">
          <StatusToggle status={search.status} action={setStatusAction.bind(null, id)} />
          <RunNowButton action={runNowAction.bind(null, id)} />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="space-y-3">
          <h2 className="font-medium">
            Resultados <span className="text-sm font-normal text-stone-500">({matches.length}, ordenados por encaje)</span>
          </h2>
          {matches.length === 0 && (
            <div className="card p-6 text-sm text-stone-600">Todavía no hay resultados. Tocá “Correr ahora” o esperá la próxima corrida.</div>
          )}
          {matches.map(({ match: m, listing: l, history, sources }) => {
            if (!l) return null;
            const kind = m.notifiedKind ? KIND[m.notifiedKind] : null;
            const drop = history.length > 1 ? history[0]!.price - history[history.length - 1]!.price : 0;
            return (
              <article key={m.id} className="card flex gap-4 overflow-hidden p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={l.photos[0] ?? ""} alt="" className="h-28 w-40 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={l.url} target="_blank" className="font-medium hover:underline" rel="noreferrer">
                      {l.title}
                    </a>
                    {kind && <span className={`badge ${kind.cls}`}>{kind.label}</span>}
                    {m.notifiedVia === "telegram" && <span className="badge bg-stone-100 text-stone-600">avisado por Telegram</span>}
                  </div>
                  <p className="text-sm">
                    <b>{formatMoney(l.price, l.currency)}</b>
                    {drop > 0 && <span className="ml-2 text-xs text-amber-700">−{formatMoney(drop, l.currency)} desde que apareció</span>}
                    <span className="text-stone-500">
                      {" "}
                      · {typeLabel(l.propertyType)} · {l.rooms ?? "?"} amb. · {l.areaM2 ? Math.round(l.areaM2) : "?"} m² · {l.zone}
                    </span>
                  </p>
                  <p className="text-sm text-stone-700">✨ {m.reason}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-500">
                    <span>Encaje {Math.min(100, Math.round(m.score * 100))}</span>
                    {(l.photoAttributes ?? l.sourcePhotoAttributes).length > 0 && <span>Fotos: {(l.photoAttributes ?? l.sourcePhotoAttributes).join(", ")}</span>}
                    <span>
                      En{" "}
                      {sources.map((s, i) => (
                        <span key={s.url}>
                          {i > 0 && ", "}
                          <a href={s.url} target="_blank" rel="noreferrer" className="underline">
                            {SOURCE_LABEL[s.source] ?? s.source}
                          </a>
                        </span>
                      ))}
                    </span>
                    {history.length > 1 && (
                      <span title={history.map((h) => `${formatDateTime(h.observedAt)}: ${formatMoney(h.price, h.currency)}`).join("\n")}>
                        {history.length} precios registrados
                      </span>
                    )}
                    <span>Visto desde {formatDateTime(m.firstMatchedAt)}</span>
                  </div>
                </div>
                <div className="shrink-0">
                  <FeedbackButtons current={m.feedback} action={feedbackAction.bind(null, id, m.id)} />
                </div>
              </article>
            );
          })}
        </section>

        <aside className="space-y-4">
          <div className="card p-4">
            <h2 className="mb-3 font-medium">Perfil de preferencias</h2>
            <ProfileForm
              profile={search.preferenceProfile}
              editedByUser={search.profileEditedByUser}
              saveAction={saveProfileAction.bind(null, id)}
              regenerateAction={regenerateProfileAction.bind(null, id)}
            />
          </div>
          <details className="card p-4">
            <summary className="cursor-pointer font-medium">Editar criterios</summary>
            <div className="mt-3">
              <CriteriaForm
                criteria={search.criteria}
                name={search.name}
                frequencyHours={search.frequencyHours}
                action={saveCriteriaAction.bind(null, id)}
              />
            </div>
          </details>
          <div className="card p-4">
            <h2 className="mb-2 font-medium">Log de corridas</h2>
            {runs.length === 0 ? (
              <p className="text-sm text-stone-500">Sin corridas todavía.</p>
            ) : (
              <ul className="divide-y divide-stone-100 text-xs">
                {runs.map((r) => (
                  <li key={r.id} className="py-2">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-stone-700">{formatDateTime(r.startedAt)}</span>
                      <span className="text-stone-500">
                        {r.trigger === "schedule" ? "programada" : r.trigger === "agent" ? "desde el agente" : "manual"}
                        {r.finishedAt ? ` · ${((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000).toFixed(1)} s` : " · en curso"}
                      </span>
                    </div>
                    <div className="mt-0.5 text-stone-500">
                      {r.zones.join(", ")} · {r.sources.length} fuentes · {r.stats.fetched ?? 0} avisos · {r.stats.newListings ?? 0} nuevos ·{" "}
                      {r.stats.priceChanges ?? 0} cambios de precio · {r.stats.removed ?? 0} bajas · {r.stats.novelties ?? 0} novedades ·{" "}
                      {r.stats.notified ?? 0} a Telegram
                    </div>
                    {r.errors.length > 0 && (
                      <ul className="mt-1 text-red-700">
                        {r.errors.map((e, i) => (
                          <li key={i}>
                            {e.step}
                            {e.source ? ` (${e.source})` : ""}: {e.message}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
