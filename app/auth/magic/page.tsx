import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { robots: { index: false }, referrer: "no-referrer" };

/**
 * Where the bot's link lands. Opening it doesn't use the link up: Telegram fetches URLs
 * to build previews, so only the button (a POST) exchanges the token for a session.
 */
export default async function MagicLinkPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const { token } = await searchParams;
  if (typeof token !== "string" || !token) redirect("/login?error=link");
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-4">
      <h1 className="text-2xl font-semibold">Buscador de inmuebles</h1>
      <form action="/auth/magic/confirm" method="post" className="card p-5">
        <p className="text-sm text-stone-600">Tocá el botón para entrar a tu panel desde este dispositivo.</p>
        <input type="hidden" name="token" value={token} />
        <button className="btn-primary mt-3" type="submit">
          Entrar al panel
        </button>
      </form>
    </main>
  );
}
