import { notFound } from "next/navigation";
import { loadConfig } from "@/core/config";
import { formatMoney, typeLabel } from "@/core/criteria";
import { MOCK_SOURCES } from "@/core/providers/mock/data";
import { findMockListing, tickAt } from "@/core/providers/mock/world";
import { createOwnProvider, OWN_SOURCE } from "@/core/providers/own";

export const dynamic = "force-dynamic";

/** The page that mock listings, and own ones without a url, link to, so alerts have somewhere to open. */
export default async function MockListingPage({ params }: { params: Promise<{ source: string; id: string }> }) {
  const { source, id } = await params;
  const config = loadConfig();
  const own = source === OWN_SOURCE.id;
  const l = own
    ? await createOwnProvider({ appUrl: config.appUrl }).fetchDetail!(id)
    : findMockListing(config.mockSeed, tickAt(new Date(), config.mockTickMinutes), source, id);
  if (!l) notFound();
  const portal = Object.values(MOCK_SOURCES).find((s) => s.id === source)?.label ?? source;
  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-8">
      {!own && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Aviso de prueba de <b>{portal}</b>: un portal simulado para la prueba de concepto. No es una propiedad real.
        </p>
      )}
      <h1 className="text-2xl font-semibold">{l.title}</h1>
      <p className="text-lg">
        <b>{formatMoney(l.price, l.currency)}</b>
        {l.expenses ? <span className="text-sm text-stone-500"> + expensas {formatMoney(l.expenses, "ARS")}</span> : null}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {l.photos.map((p) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p} src={p} alt="" className="aspect-[3/2] w-full rounded-lg object-cover" />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-2 text-sm text-stone-700">
        <li>Tipo: {typeLabel(l.propertyType)}</li>
        <li>Operación: {l.operation}</li>
        <li>Dirección: {l.address}</li>
        <li>Zona: {l.zone}</li>
        <li>Ambientes: {l.rooms ?? "—"}</li>
        <li>Superficie: {l.areaM2 ? `${l.areaM2} m²` : "—"}</li>
        <li>Cochera: {l.garage ? "sí" : "no"}</li>
        <li>Apto crédito: {l.creditEligible ? "sí" : "no"}</li>
      </ul>
      <p className="text-stone-700">{l.description}</p>
    </main>
  );
}
