import { defineTool } from "eve/tools";
import { z } from "zod";
import { describeCriteria } from "../../core/criteria";
import { listSearches } from "../../db/repo";
import { appContext } from "../../lib/deps";
import { resolveUser } from "../lib/user";

export default defineTool({
  description: "Lista las búsquedas guardadas del usuario con su estado, frecuencia y última corrida.",
  inputSchema: z.object({}),
  label: { start: () => "Buscando tus búsquedas" },
  async execute(_input, ctx) {
    const user = await resolveUser(ctx.session.auth.current);
    const { db } = appContext();
    const rows = await listSearches(db, user.id);
    return {
      searches: rows.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status === "active" ? "activa" : "pausada",
        summary: describeCriteria(s.criteria),
        frequencyHours: s.frequencyHours,
        lastRunAt: s.lastRunAt?.toISOString() ?? null,
        nextRunAt: s.nextRunAt?.toISOString() ?? null,
      })),
    };
  },
});
