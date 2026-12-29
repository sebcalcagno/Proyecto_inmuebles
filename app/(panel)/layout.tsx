import Link from "next/link";
import { requireUser } from "@/lib/auth";

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="min-h-screen">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
          <Link href="/searches" className="font-semibold text-brand-700">
            🏠 Buscador
          </Link>
          <nav className="flex gap-4 text-sm">
            <Link href="/searches" className="text-stone-700 hover:text-stone-950">
              Búsquedas
            </Link>
            <Link href="/chat" className="text-stone-700 hover:text-stone-950">
              Chat con el agente
            </Link>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-stone-500">
            <span>{user.name ?? "Sin nombre"}</span>
            {user.telegramChatId ? (
              <span className="badge bg-sky-50 text-sky-700">Telegram vinculado</span>
            ) : (
              <span className="badge bg-stone-100 text-stone-600">Sin Telegram</span>
            )}
            <form action="/auth/logout" method="post">
              <button className="text-stone-500 hover:text-stone-800" type="submit">
                Salir
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
