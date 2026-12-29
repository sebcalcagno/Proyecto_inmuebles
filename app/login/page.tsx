import { loadConfig } from "@/core/config";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const bot = loadConfig().telegramBotUsername;
  const dev = process.env.NODE_ENV !== "production";
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4">
      <div>
        <h1 className="text-2xl font-semibold">Buscador de inmuebles</h1>
        <p className="mt-2 text-stone-600">
          Contale al bot qué buscás —por texto, audio o fotos— y te avisa por Telegram solo lo nuevo o lo que bajó de precio.
        </p>
      </div>
      {error === "link" && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          Ese link ya se usó o venció. Pedile uno nuevo al bot con <code>/panel</code>.
        </p>
      )}
      <div className="card p-5">
        <h2 className="font-medium">Entrar al panel</h2>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-stone-700">
          <li>
            Abrí el bot en Telegram
            {bot ? (
              <>
                : <a className="text-brand-600 underline" href={`https://t.me/${bot}`}>@{bot}</a>
              </>
            ) : null}
            .
          </li>
          <li>
            Mandale <code className="rounded bg-stone-100 px-1">/panel</code>.
          </li>
          <li>Tocá el link que te devuelve (vale 15 minutos y sirve una vez).</li>
        </ol>
      </div>
      {dev && (
        <form action="/auth/dev" method="post" className="card border-dashed p-5">
          <p className="text-sm text-stone-600">Modo desarrollo: entrar sin Telegram con un usuario de prueba.</p>
          <button className="btn-ghost mt-3" type="submit">
            Entrar como usuario de prueba
          </button>
        </form>
      )}
    </main>
  );
}
