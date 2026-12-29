import { defineTool } from "eve/tools";
import { z } from "zod";
import { clampFrequency, describeCriteria, MIN_FREQUENCY_HOURS, searchCriteriaSchema } from "../../core/criteria";
import { createSearch } from "../../db/repo";
import { appContext } from "../../lib/deps";
import { resolveUser } from "../lib/user";

export default defineTool({
  description:
    "Guarda la búsqueda confirmada por el usuario. Llamala solo después de que dijo que sí a los criterios en limpio.",
  inputSchema: z.object({
    criteria: searchCriteriaSchema,
    frequencyHours: z.number().int().min(MIN_FREQUENCY_HOURS).optional().describe("Cada cuántas horas correr (24 por defecto)"),
    name: z.string().optional().describe("Nombre corto, si el usuario le puso uno"),
    userConfirmed: z.literal(true).describe("true solo si el usuario confirmó explícitamente"),
  }),
  label: { start: () => "Guardando la búsqueda" },
  async execute({ criteria, frequencyHours, name }, ctx) {
    const user = await resolveUser(ctx.session.auth.current);
    const { db, config } = appContext();
    const s = await createSearch(db, user.id, criteria, { frequencyHours, name });
    return {
      id: s.id,
      name: s.name,
      summary: describeCriteria(s.criteria),
      frequencyHours: clampFrequency(s.frequencyHours),
      telegramLinked: !!user.telegramChatId,
      panelUrl: `${config.appUrl}/searches/${s.id}`,
      firstRun: "En los próximos minutos (el despachador pasa cada 15 minutos).",
    };
  },
});
