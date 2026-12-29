import { defineTool } from "eve/tools";
import { z } from "zod";
import { formatMoney } from "../../core/criteria";
import { RunInProgressError, runSearch } from "../../core/run";
import { getSearchForUser } from "../../db/repo";
import { runDeps } from "../../lib/deps";
import { resolveUser } from "../lib/user";

export default defineTool({
  description:
    "Corre ya una búsqueda guardada (catálogo, fuentes, duplicados, puntaje y avisos por Telegram) y devuelve el resumen y los mejores resultados.",
  inputSchema: z.object({ searchId: z.string().uuid() }),
  label: { start: () => "Corriendo la búsqueda" },
  async execute({ searchId }, ctx) {
    const user = await resolveUser(ctx.session.auth.current);
    const deps = runDeps();
    const s = await getSearchForUser(deps.db, user.id, searchId);
    if (!s) throw new Error("No encontré esa búsqueda entre las tuyas.");
    const r = await runSearch(deps, s.id, "agent").catch((error) => {
      if (error instanceof RunInProgressError) return null;
      throw error;
    });
    if (!r) return { alreadyRunning: true, message: "Ya hay una corrida en curso; los avisos llegan solos cuando termine." };
    return {
      matches: r.stats.matches,
      novelties: r.stats.novelties,
      notifiedOnTelegram: r.stats.notified,
      newListings: r.stats.newListings,
      removed: r.stats.removed,
      errors: r.errors.map((e) => `${e.step}: ${e.message}`),
      top: r.top.slice(0, 3).map((t) => ({ title: t.title, price: formatMoney(t.price, t.currency), reason: t.reason, novelty: t.novelty })),
      panelUrl: `${deps.config.appUrl}/searches/${s.id}`,
    };
  },
});
