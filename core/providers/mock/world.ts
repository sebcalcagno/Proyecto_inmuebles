import type { Currency, Operation, PropertyType } from "../../criteria";
import type { RawListing } from "../types";
import { MOCK_PHOTOS, MOCK_SOURCES, ZONES, type PhotoTag } from "./data";

/**
 * Deterministic fake market. Every property is a pure function of (seed, index), and
 * what is visible at a given tick follows from its lifecycle:
 *   - 300 properties exist from tick 0, then one new property appears every tick;
 *   - some are removed after a while, and some of those are relisted later;
 *   - some drop their price once or twice.
 * Each property is listed on "Portal Norte", "Portal Sur" or both; the second copy
 * has a differently written address and a price up to 2% off, so dedup has work to do.
 */

export const MOCK_EPOCH = Date.UTC(2026, 10, 1); // 2026-11-01
export const BASE_INVENTORY = 300;
export const ARRIVALS_PER_TICK = 1;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function tickAt(now: Date, tickMinutes: number): number {
  return Math.max(0, Math.floor((now.getTime() - MOCK_EPOCH) / (tickMinutes * 60_000)));
}

type Lifecycle = {
  appearTick: number;
  /** Ticks [start, end) during which the property is off the market. */
  gaps: Array<[number, number]>;
  /** Permanent removal tick, if any. */
  removeTick: number | null;
  drops: Array<{ tick: number; pct: number }>;
};

export type MockProperty = {
  index: number;
  operation: Operation;
  propertyType: PropertyType;
  zone: string;
  street: string;
  number: number;
  floor: string | null;
  rooms: number;
  areaM2: number;
  basePrice: number;
  currency: Currency;
  expenses: number | null;
  garage: boolean;
  creditEligible: boolean;
  photos: string[];
  photoTags: PhotoTag[];
  onNorte: boolean;
  onSur: boolean;
  surPriceFactor: number;
  lifecycle: Lifecycle;
};

const pick = <T>(rng: () => number, xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;
const between = (rng: () => number, lo: number, hi: number) => lo + rng() * (hi - lo);
const intBetween = (rng: () => number, lo: number, hi: number) => Math.floor(between(rng, lo, hi + 1));

function weighted<T>(rng: () => number, items: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

export function generateProperty(seed: number, index: number): MockProperty {
  const rng = mulberry32(seed * 100_003 + index * 7_919 + 17);
  const zone = pick(rng, ZONES);
  const propertyType = weighted<PropertyType>(rng, ["casa", "ph", "departamento"], zone.typeWeights);
  const operation: Operation = rng() < 0.65 ? "venta" : "alquiler";

  const rooms =
    propertyType === "departamento" ? intBetween(rng, 1, 4) : propertyType === "ph" ? intBetween(rng, 2, 5) : intBetween(rng, 3, 6);
  const areaM2 = Math.round(rooms * between(rng, 18, 27) + (propertyType === "casa" ? between(rng, 40, 140) : propertyType === "ph" ? between(rng, 5, 35) : 0));

  const currency: Currency = operation === "venta" ? "USD" : "ARS";
  const rate = operation === "venta" ? zone.saleUsdM2 : zone.rentArsM2;
  const typeFactor = propertyType === "casa" ? 0.85 : propertyType === "ph" ? 0.92 : 1;
  const raw = areaM2 * rate * typeFactor * between(rng, 0.82, 1.2);
  const basePrice = operation === "venta" ? Math.round(raw / 1000) * 1000 : Math.round(raw / 10_000) * 10_000;

  const expenses =
    propertyType === "departamento"
      ? Math.round(between(rng, 60_000, 260_000) / 1000) * 1000
      : propertyType === "ph" && rng() < 0.4
        ? Math.round(between(rng, 10_000, 45_000) / 1000) * 1000
        : null;
  const garage = rng() < (propertyType === "casa" ? 0.7 : propertyType === "departamento" ? 0.4 : 0.2);
  const creditEligible = operation === "venta" && rng() < 0.35;

  const pool = MOCK_PHOTOS.filter((p) => p.type === propertyType);
  const chosen = new Set<number>();
  while (chosen.size < 3) chosen.add(Math.floor(rng() * pool.length));
  const photos = [...chosen].map((i) => pool[i]!);
  const photoTags = [...new Set(photos.flatMap((p) => p.tags))];

  const onNorte = rng() < 0.85;
  const onSur = !onNorte || rng() < 0.45;
  const surPriceFactor = 1 + between(rng, -0.02, 0.02);

  const appearTick = index < BASE_INVENTORY ? 0 : Math.floor((index - BASE_INVENTORY) / ARRIVALS_PER_TICK);
  const lifecycle: Lifecycle = { appearTick, gaps: [], removeTick: null, drops: [] };
  if (rng() < 0.12) {
    const off = appearTick + intBetween(rng, 24, 240);
    if (rng() < 0.35) lifecycle.gaps.push([off, off + intBetween(rng, 6, 48)]);
    else lifecycle.removeTick = off;
  }
  if (rng() < 0.25) {
    const t1 = appearTick + intBetween(rng, 6, 120);
    lifecycle.drops.push({ tick: t1, pct: between(rng, 0.03, 0.1) });
    if (rng() < 0.3) lifecycle.drops.push({ tick: t1 + intBetween(rng, 24, 120), pct: between(rng, 0.03, 0.08) });
  }

  return {
    index,
    operation,
    propertyType,
    zone: zone.name,
    street: pick(rng, zone.streets),
    number: intBetween(rng, 100, 5900),
    floor: propertyType === "departamento" ? `${intBetween(rng, 1, 12)}° ${pick(rng, ["A", "B", "C", "D"])}` : propertyType === "ph" ? `PH ${intBetween(rng, 1, 4)}` : null,
    rooms,
    areaM2,
    basePrice,
    currency,
    expenses,
    garage,
    creditEligible,
    photos: photos.map((p) => p.file),
    photoTags,
    onNorte,
    onSur,
    surPriceFactor,
    lifecycle,
  };
}

export function isVisible(p: MockProperty, tick: number): boolean {
  const lc = p.lifecycle;
  if (tick < lc.appearTick) return false;
  if (lc.removeTick !== null && tick >= lc.removeTick) return false;
  return !lc.gaps.some(([a, b]) => tick >= a && tick < b);
}

export function priceAt(p: MockProperty, tick: number): number {
  let price = p.basePrice;
  for (const d of p.lifecycle.drops) if (tick >= d.tick) price *= 1 - d.pct;
  return p.operation === "venta" ? Math.round(price / 500) * 500 : Math.round(price / 5_000) * 5_000;
}

const TYPE_TITLE: Record<PropertyType, string> = { casa: "Casa", ph: "PH", departamento: "Departamento" };

function describe(p: MockProperty): string {
  const bits = [
    `${TYPE_TITLE[p.propertyType]} de ${p.rooms} ambientes y ${p.areaM2} m² en ${p.zone}.`,
    p.photoTags.length ? `Destacado: ${p.photoTags.join(", ")}.` : "",
    p.garage ? "Con cochera." : "",
    p.creditEligible ? "Apto crédito." : "",
  ];
  return bits.filter(Boolean).join(" ");
}

export function toRawListings(p: MockProperty, tick: number, appUrl = ""): RawListing[] {
  const price = priceAt(p, tick);
  const base = {
    title: "",
    description: describe(p),
    operation: p.operation,
    propertyType: p.propertyType,
    currency: p.currency,
    expenses: p.expenses,
    zone: p.zone,
    rooms: p.rooms,
    areaM2: p.areaM2,
    garage: p.garage,
    creditEligible: p.creditEligible,
    photos: p.photos,
    photoAttributes: p.photoTags,
  } satisfies Partial<RawListing>;
  const out: RawListing[] = [];
  if (p.onNorte) {
    const externalId = `N${p.index.toString().padStart(6, "0")}`;
    out.push({
      ...base,
      source: MOCK_SOURCES.norte.id,
      externalId,
      url: `${appUrl}/mock/aviso/${MOCK_SOURCES.norte.id}/${externalId}`,
      title: `${TYPE_TITLE[p.propertyType]} ${p.rooms} amb. en ${p.zone}`,
      price,
      address: `${p.street} ${p.number}${p.floor ? `, ${p.floor}` : ""}`,
    });
  }
  if (p.onSur) {
    const externalId = `sur-${(p.index * 31 + 7).toString(36)}`;
    // Same property written differently: no street prefix, thousands dot, unit in other words.
    const street = p.street.replace(/^Av\.\s*/, "Avenida ");
    const number = p.number >= 1000 ? `${Math.floor(p.number / 1000)}.${String(p.number % 1000).padStart(3, "0")}` : String(p.number);
    out.push({
      ...base,
      source: MOCK_SOURCES.sur.id,
      externalId,
      url: `${appUrl}/mock/aviso/${MOCK_SOURCES.sur.id}/${externalId}`,
      title: `${p.zone}: ${TYPE_TITLE[p.propertyType].toLowerCase()} ${p.areaM2} m²`,
      price: p.operation === "venta" ? Math.round((price * p.surPriceFactor) / 500) * 500 : Math.round((price * p.surPriceFactor) / 5_000) * 5_000,
      address: `${street} ${number}${p.floor ? ` (${p.floor.replace("°", "º piso")})` : ""}, ${p.zone}`,
    });
  }
  return out;
}

/** All listings visible at a tick, across both mock portals. */
export function marketAt(seed: number, tick: number, appUrl = ""): RawListing[] {
  const total = BASE_INVENTORY + tick * ARRIVALS_PER_TICK;
  const out: RawListing[] = [];
  for (let i = 0; i < total; i++) {
    const p = generateProperty(seed, i);
    if (isVisible(p, tick)) out.push(...toRawListings(p, tick, appUrl));
  }
  return out;
}

/** Looks up one listing by source and external id, for the mock listing page. */
export function findMockListing(seed: number, tick: number, source: string, externalId: string, appUrl = ""): RawListing | null {
  let index: number | null = null;
  if (externalId.startsWith("N")) index = Number(externalId.slice(1));
  else if (externalId.startsWith("sur-")) index = (parseInt(externalId.slice(4), 36) - 7) / 31;
  if (index === null || !Number.isInteger(index) || index < 0) return null;
  const p = generateProperty(seed, index);
  return toRawListings(p, tick, appUrl).find((l) => l.source === source && l.externalId === externalId) ?? null;
}
