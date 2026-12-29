import { defineTool } from "eve/tools";
import { z } from "zod";
import { describeCriteria, MIN_FREQUENCY_HOURS, searchCriteriaSchema } from "../../core/criteria";
import { updateSearch } from "../../db/repo";
import { appContext } from "../../lib/deps";
import { resolveUser } from "../lib/user";

export default defineTool({
  description:
    "Cambia una búsqueda guardada: criterios completos nuevos, frecuencia, nombre, o pausarla/reanudarla. Para criterios, mandá el objeto completo ya confirmado.",
  inputSchema: z.object({
    searchId: z.string().uuid(),
    criteria: searchCriteriaSchema.optional(),
    frequencyHours: z.number().int().min(MIN_FREQUENCY_HOURS).optional(),
    status: z.enum(["active", "paused"]).optional(),
    name: z.string().optional(),
  }),
  label: { start: ({ status }) => (status === "paused" ? "Pausando la búsqueda" : "Actualizando la búsqueda") },
  async execute({ searchId, ...patch }, ctx) {
    const user = await resolveUser(ctx.session.auth.current);
    const { db, config } = appContext();
    const s = await updateSearch(db, user.id, searchId, patch, config);
    if (!s) throw new Error("No encontré esa búsqueda entre las tuyas.");
    return { id: s.id, name: s.name, status: s.status, frequencyHours: s.frequencyHours, summary: describeCriteria(s.criteria) };
  },
});
