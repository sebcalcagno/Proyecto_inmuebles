import type { PropertyType } from "../../criteria";

export type ZoneData = {
  name: string;
  /** USD per m² for sale. */
  saleUsdM2: number;
  /** ARS per m² per month for rent. */
  rentArsM2: number;
  /** Probability weights for casa / ph / departamento. */
  typeWeights: [number, number, number];
  streets: string[];
};

export const ZONES: ZoneData[] = [
  { name: "Palermo", saleUsdM2: 3100, rentArsM2: 14500, typeWeights: [0.05, 0.3, 0.65], streets: ["Gurruchaga", "Thames", "Honduras", "El Salvador", "Av. Córdoba", "Charcas", "Soler"] },
  { name: "Belgrano", saleUsdM2: 3000, rentArsM2: 13800, typeWeights: [0.1, 0.2, 0.7], streets: ["Av. Cabildo", "Juramento", "Echeverría", "Mendoza", "Arcos", "Vuelta de Obligado"] },
  { name: "Colegiales", saleUsdM2: 2700, rentArsM2: 12500, typeWeights: [0.1, 0.4, 0.5], streets: ["Conde", "Zapiola", "Virrey Loreto", "Teodoro García", "Av. Federico Lacroze"] },
  { name: "Villa Crespo", saleUsdM2: 2350, rentArsM2: 11500, typeWeights: [0.08, 0.42, 0.5], streets: ["Thames", "Murillo", "Acevedo", "Av. Corrientes", "Padilla", "Velasco"] },
  { name: "Caballito", saleUsdM2: 2300, rentArsM2: 11000, typeWeights: [0.08, 0.32, 0.6], streets: ["Av. Rivadavia", "Rojas", "Pedro Goyena", "Valle", "Senillosa", "Av. La Plata"] },
  { name: "Almagro", saleUsdM2: 2050, rentArsM2: 10200, typeWeights: [0.05, 0.4, 0.55], streets: ["Bulnes", "Mario Bravo", "Billinghurst", "Av. Díaz Vélez", "Medrano"] },
  { name: "Núñez", saleUsdM2: 2900, rentArsM2: 13200, typeWeights: [0.12, 0.23, 0.65], streets: ["Av. del Libertador", "Crisólogo Larralde", "Manuela Pedraza", "Grecia", "Ramallo"] },
  { name: "Villa Urquiza", saleUsdM2: 2500, rentArsM2: 11800, typeWeights: [0.2, 0.35, 0.45], streets: ["Av. Triunvirato", "Bauness", "Mendoza", "Monroe", "Valdenegro", "Av. Congreso"] },
  { name: "Saavedra", saleUsdM2: 2300, rentArsM2: 10800, typeWeights: [0.35, 0.35, 0.3], streets: ["Av. García del Río", "Vilela", "Pinto", "Plaza", "Ruiz Huidobro"] },
  { name: "Recoleta", saleUsdM2: 3200, rentArsM2: 15000, typeWeights: [0.02, 0.08, 0.9], streets: ["Av. Santa Fe", "Ayacucho", "Juncal", "Arenales", "Vicente López", "Av. Callao"] },
  { name: "Vicente López", saleUsdM2: 2800, rentArsM2: 12800, typeWeights: [0.35, 0.25, 0.4], streets: ["Av. Maipú", "Laprida", "Carlos Villate", "Paraná", "Azcuénaga"] },
  { name: "Olivos", saleUsdM2: 2750, rentArsM2: 12500, typeWeights: [0.45, 0.2, 0.35], streets: ["Corrientes", "Juan B. Alberdi", "Ugarte", "Rosales", "Av. Maipú"] },
  { name: "San Isidro", saleUsdM2: 2900, rentArsM2: 13000, typeWeights: [0.55, 0.15, 0.3], streets: ["Belgrano", "Chacabuco", "Av. Centenario", "Primera Junta", "Alsina"] },
  { name: "Martínez", saleUsdM2: 2800, rentArsM2: 12700, typeWeights: [0.5, 0.15, 0.35], streets: ["Av. Santa Fe", "Alvear", "Ladislao Martínez", "Arenales", "Paraná"] },
];

export const PHOTO_TAGS = [
  "luminoso",
  "patio",
  "terraza",
  "balcón",
  "parrilla",
  "estilo PH",
  "moderno",
  "a reciclar",
  "vista abierta",
  "jardín",
  "pileta",
  "cocina integrada",
] as const;

export type PhotoTag = (typeof PHOTO_TAGS)[number];

export type MockPhoto = { file: string; type: PropertyType; tags: PhotoTag[] };

const POOL: Record<PropertyType, PhotoTag[][]> = {
  casa: [
    ["jardín", "parrilla", "luminoso"],
    ["pileta", "jardín"],
    ["a reciclar", "patio"],
    ["moderno", "luminoso", "terraza"],
    ["patio", "parrilla"],
    ["cocina integrada", "moderno"],
    ["jardín", "luminoso", "vista abierta"],
    ["a reciclar"],
  ],
  ph: [
    ["patio", "estilo PH", "luminoso"],
    ["terraza", "parrilla", "estilo PH"],
    ["estilo PH", "a reciclar"],
    ["patio", "estilo PH", "moderno"],
    ["luminoso", "terraza"],
    ["estilo PH", "cocina integrada"],
    ["patio", "parrilla"],
    ["estilo PH", "luminoso"],
  ],
  departamento: [
    ["balcón", "luminoso", "vista abierta"],
    ["moderno", "cocina integrada"],
    ["balcón", "moderno"],
    ["a reciclar"],
    ["vista abierta", "luminoso"],
    ["pileta"],
    ["balcón", "parrilla"],
    ["cocina integrada"],
  ],
};

export const MOCK_PHOTOS: MockPhoto[] = (Object.keys(POOL) as PropertyType[]).flatMap((type) =>
  POOL[type].map((tags, i) => ({ file: `/mock/photos/${type}-${i}.jpg`, type, tags })),
);

export const MOCK_SOURCES = {
  norte: { id: "mock-norte", label: "Portal Norte (mock)" },
  sur: { id: "mock-sur", label: "Portal Sur (mock)" },
} as const;
