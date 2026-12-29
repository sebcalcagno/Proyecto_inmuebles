import { z } from "zod";

export const OPERATIONS = ["venta", "alquiler"] as const;
export const PROPERTY_TYPES = ["casa", "ph", "departamento"] as const;
export const CURRENCIES = ["USD", "ARS"] as const;

export type Operation = (typeof OPERATIONS)[number];
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type Currency = (typeof CURRENCIES)[number];

export const MIN_FREQUENCY_HOURS = 6;
export const DEFAULT_FREQUENCY_HOURS = 24;

export const budgetSchema = z.object({
  max: z.number().positive().describe("Precio máximo"),
  min: z.number().nonnegative().optional().describe("Precio mínimo, si lo dijo"),
  currency: z.enum(CURRENCIES).describe("USD para compras, ARS para alquileres salvo que diga otra cosa"),
});

/** Full, saved search criteria. The four required fields match the doc's "mínimo". */
export const searchCriteriaSchema = z.object({
  operation: z.enum(OPERATIONS).describe("venta (compra) o alquiler"),
  zones: z.array(z.string().min(2)).min(1).describe("Barrios o localidades"),
  budget: budgetSchema,
  propertyTypes: z.array(z.enum(PROPERTY_TYPES)).min(1).describe("casa, ph o departamento"),
  minRooms: z.number().int().positive().optional().describe("Ambientes mínimos"),
  minAreaM2: z.number().positive().optional().describe("Metros cuadrados mínimos"),
  garage: z.boolean().optional().describe("true si pide cochera"),
  maxExpenses: z.number().nonnegative().optional().describe("Expensas máximas en ARS"),
  creditEligible: z.boolean().optional().describe("true si pide apto crédito"),
  photoAttributes: z
    .array(z.string().min(2))
    .optional()
    .describe('Atributos sacados de las fotos o del pedido: "luminoso", "patio", "estilo PH"…'),
  notes: z.string().optional().describe("Otros deseos en texto libre"),
});

export type SearchCriteria = z.infer<typeof searchCriteriaSchema>;

/** What the agent proposes mid-conversation: anything may still be missing. */
export const searchCriteriaDraftSchema = searchCriteriaSchema
  .extend({
    budget: budgetSchema.partial().optional(),
  })
  .partial();

export type SearchCriteriaDraft = z.infer<typeof searchCriteriaDraftSchema>;

const REQUIRED_LABELS = {
  operation: "operación (compra o alquiler)",
  zones: "zona",
  budget: "presupuesto y moneda",
  propertyTypes: "tipo de propiedad",
} as const;

/** Returns the human labels of the required criteria still missing from a draft. */
export function missingRequired(draft: SearchCriteriaDraft): string[] {
  const missing: string[] = [];
  if (!draft.operation) missing.push(REQUIRED_LABELS.operation);
  if (!draft.zones || draft.zones.length === 0) missing.push(REQUIRED_LABELS.zones);
  if (!draft.budget?.max || !draft.budget.currency) missing.push(REQUIRED_LABELS.budget);
  if (!draft.propertyTypes || draft.propertyTypes.length === 0) missing.push(REQUIRED_LABELS.propertyTypes);
  return missing;
}

export function normalizeCriteria(criteria: SearchCriteria): SearchCriteria {
  return {
    ...criteria,
    zones: [...new Set(criteria.zones.map((z) => z.trim()).filter(Boolean))],
    propertyTypes: [...new Set(criteria.propertyTypes)],
    photoAttributes: criteria.photoAttributes
      ? [...new Set(criteria.photoAttributes.map((a) => a.trim().toLowerCase()).filter(Boolean))]
      : undefined,
  };
}

export function clampFrequency(hours: number | undefined): number {
  if (!hours || !Number.isFinite(hours)) return DEFAULT_FREQUENCY_HOURS;
  return Math.max(MIN_FREQUENCY_HOURS, Math.round(hours));
}

const fmt = new Intl.NumberFormat("es-AR");

export function formatMoney(amount: number, currency: string): string {
  return `${currency} ${fmt.format(Math.round(amount))}`;
}

/** One-paragraph Spanish summary used by the agent to confirm and by the panel. */
export function describeCriteria(c: SearchCriteriaDraft): string {
  const parts: string[] = [];
  if (c.operation) parts.push(c.operation === "venta" ? "Compra" : "Alquiler");
  if (c.propertyTypes?.length) parts.push(c.propertyTypes.map(typeLabel).join(", "));
  if (c.zones?.length) parts.push(`en ${c.zones.join(", ")}`);
  if (c.budget?.max && c.budget.currency) {
    parts.push(
      c.budget.min
        ? `entre ${formatMoney(c.budget.min, c.budget.currency)} y ${formatMoney(c.budget.max, c.budget.currency)}`
        : `hasta ${formatMoney(c.budget.max, c.budget.currency)}`,
    );
  }
  const extras: string[] = [];
  if (c.minRooms) extras.push(`${c.minRooms}+ ambientes`);
  if (c.minAreaM2) extras.push(`${c.minAreaM2}+ m²`);
  if (c.garage) extras.push("con cochera");
  if (c.maxExpenses !== undefined) extras.push(`expensas hasta ${formatMoney(c.maxExpenses, "ARS")}`);
  if (c.creditEligible) extras.push("apto crédito");
  if (c.photoAttributes?.length) extras.push(c.photoAttributes.join(", "));
  const head = parts.join(" ");
  const tail = extras.length ? ` · ${extras.join(" · ")}` : "";
  const notes = c.notes ? ` · ${c.notes}` : "";
  return `${head}${tail}${notes}`.trim();
}

export function typeLabel(t: PropertyType | string): string {
  return t === "ph" ? "PH" : t === "departamento" ? "departamento" : t;
}

/** Short name for a saved search, e.g. "PH en Palermo". */
export function defaultSearchName(c: SearchCriteria): string {
  const types = c.propertyTypes.map(typeLabel).join("/");
  const zones = c.zones.slice(0, 2).join(", ") + (c.zones.length > 2 ? "…" : "");
  return `${types.charAt(0).toUpperCase()}${types.slice(1)} en ${zones}`;
}
