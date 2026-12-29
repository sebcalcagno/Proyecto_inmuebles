import { defineTool } from "eve/tools";
import { describeCriteria, missingRequired, searchCriteriaDraftSchema, searchCriteriaSchema } from "../../core/criteria";

export default defineTool({
  description:
    "Valida los criterios que vas armando con el usuario. Devuelve qué datos obligatorios faltan y un resumen en limpio para confirmar. No guarda nada.",
  inputSchema: searchCriteriaDraftSchema,
  label: { start: () => "Revisando los criterios" },
  async execute(draft) {
    const missing = missingRequired(draft);
    const full = searchCriteriaSchema.safeParse(draft);
    return {
      complete: missing.length === 0 && full.success,
      missing,
      summary: describeCriteria(draft),
      problems: missing.length === 0 && !full.success ? full.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) : [],
    };
  },
});
