import Link from "next/link";
import { describeCriteria } from "@/core/criteria";
import { searchesOverview } from "@/db/queries";
import { requireUser } from "@/lib/auth";
import { appContext } from "@/lib/deps";
import { formatDateTime, relative } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function SearchesPage() {
  const user = await requireUser();
  const rows = await searchesOverview(appContext().db, user.id);
  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Tus búsquedas</h1>
          <p className="text-sm text-stone-600">Cada búsqueda corre sola según su frecuencia y te avisa solo lo nuevo.</p>
        </div>
        <Link href="/chat" className="btn-primary">
          + Nueva búsqueda con el agente
        </Link>
      </div>
      {rows.length === 0 ? (
        <div className="card p-8 text-center text-stone-600">
          Todavía no tenés búsquedas. Contale al agente qué buscás, en el <Link className="text-brand-600 underline" href="/chat">chat</Link> o por Telegram.
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map(({ search: s, counts, lastRun }) => (
            <li key={s.id}>
              <Link href={`/searches/${s.id}`} className="card block p-4 transition hover:border-brand-500">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-medium">{s.name}</h2>
                  <span className={`badge ${s.status === "active" ? "bg-brand-50 text-brand-700" : "bg-stone-100 text-stone-600"}`}>
                    {s.status === "active" ? "Activa" : "Pausada"}
                  </span>
                </div>
                <p className="mt-1 text-sm text-stone-600">{describeCriteria(s.criteria)}</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-500">
                  <span>{counts.active} resultados</span>
                  <span>{counts.likes} 👍</span>
                  <span>Cada {s.frequencyHours} h</span>
                  <span title={formatDateTime(lastRun?.startedAt)}>Última corrida: {relative(lastRun?.startedAt)}</span>
                  {s.status === "active" && <span title={formatDateTime(s.nextRunAt)}>Próxima: {relative(s.nextRunAt)}</span>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
