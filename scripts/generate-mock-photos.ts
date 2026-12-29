/**
 * Draws the mock photo library (public/mock/photos/*.jpg): one illustration per entry in
 * MOCK_PHOTOS, whose visual cues follow its tags (sun for "luminoso", grass for "jardín",
 * tiles for "patio", a pool, a rooftop railing...). They are clearly illustrations, not
 * photos, so nobody mistakes the mock for real listings.
 */
import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { MOCK_PHOTOS, type MockPhoto } from "../core/providers/mock/data";
import { mulberry32 } from "../core/providers/mock/world";

const W = 960;
const H = 640;
const GROUND = 500;

function svgFor(photo: MockPhoto, index: number): string {
  const rng = mulberry32(1000 + index);
  const has = (t: string) => photo.tags.includes(t as never);
  const bright = has("luminoso");
  const worn = has("a reciclar");
  const modern = has("moderno");
  const sky = bright ? ["#7cc8ff", "#e8f6ff"] : worn ? ["#9aa5b1", "#d5d9de"] : ["#8fb3d9", "#dfe9f3"];
  const wallPalette = worn ? ["#b9ad9a", "#a99f8f"] : modern ? ["#f4f4f2", "#e9e7e2", "#3d4650"] : ["#f2d7b6", "#e9c9a8", "#d9e4dc", "#f1e3c8"];
  const wall = wallPalette[Math.floor(rng() * wallPalette.length)]!;
  const trim = modern ? "#2b3138" : worn ? "#6d6457" : "#7a4a32";
  const parts: string[] = [];

  parts.push(`<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#sky)"/>`);
  if (bright) parts.push(`<circle cx="${780 + rng() * 80}" cy="110" r="58" fill="#ffd54a"/><circle cx="${800}" cy="110" r="90" fill="#ffd54a" opacity="0.18"/>`);
  if (has("vista abierta")) {
    for (let i = 0; i < 14; i++) {
      const bw = 30 + rng() * 40;
      const bh = 60 + rng() * 140;
      parts.push(`<rect x="${i * 70}" y="${GROUND - 120 - bh}" width="${bw}" height="${bh + 120}" fill="#a9b8c8" opacity="0.6"/>`);
    }
  }
  // Ground
  const groundColor = has("jardín") ? "#6fae5b" : has("patio") ? "#c9b29a" : "#9c9c94";
  parts.push(`<rect y="${GROUND}" width="${W}" height="${H - GROUND}" fill="${groundColor}"/>`);
  if (has("patio")) {
    for (let x = 0; x < W; x += 48) for (let y = GROUND; y < H; y += 28) parts.push(`<rect x="${x + ((y / 28) % 2) * 24}" y="${y}" width="46" height="26" fill="none" stroke="#a8907a" stroke-width="2"/>`);
  }
  if (has("jardín")) {
    parts.push(`<rect x="110" y="${GROUND - 120}" width="18" height="120" fill="#6b4a2f"/><circle cx="119" cy="${GROUND - 150}" r="62" fill="#3f8a3a"/>`);
  }
  if (has("pileta")) parts.push(`<rect x="560" y="${GROUND + 40}" width="300" height="70" rx="10" fill="#4fb6e8" stroke="#eaf6fb" stroke-width="8"/>`);
  if (has("parrilla")) parts.push(`<rect x="80" y="${GROUND - 60}" width="70" height="60" fill="#8c3b2a"/><rect x="72" y="${GROUND - 70}" width="86" height="12" fill="#5a2a1f"/><rect x="104" y="${GROUND - 120}" width="20" height="50" fill="#8c3b2a"/>`);

  if (photo.type === "casa") {
    const x = 260;
    const w = 440;
    const h = 210;
    parts.push(`<rect x="${x}" y="${GROUND - h}" width="${w}" height="${h}" fill="${wall}" stroke="${trim}" stroke-width="3"/>`);
    if (modern) parts.push(`<rect x="${x - 20}" y="${GROUND - h - 18}" width="${w + 40}" height="18" fill="${trim}"/>`);
    else parts.push(`<polygon points="${x - 30},${GROUND - h} ${x + w / 2},${GROUND - h - 130} ${x + w + 30},${GROUND - h}" fill="${worn ? "#7d6b5c" : "#b5523b"}"/>`);
    parts.push(`<rect x="${x + 190}" y="${GROUND - 120}" width="60" height="120" fill="${trim}"/>`);
    for (const wx of [x + 50, x + 310]) parts.push(window(wx, GROUND - 160, 80, 70, modern, worn));
    if (has("terraza")) parts.push(railing(x, GROUND - h - 40, w));
  } else if (photo.type === "ph") {
    const x = 220;
    const w = 520;
    parts.push(`<rect x="${x}" y="${GROUND - 260}" width="${w}" height="260" fill="${wall}" stroke="${trim}" stroke-width="3"/>`);
    parts.push(`<rect x="${x - 10}" y="${GROUND - 272}" width="${w + 20}" height="14" fill="${trim}"/>`);
    // Long passage door typical of a PH
    parts.push(`<rect x="${x + 40}" y="${GROUND - 170}" width="70" height="170" fill="${trim}"/><rect x="${x + 48}" y="${GROUND - 160}" width="54" height="70" fill="#d9c9a0" opacity="0.6"/>`);
    for (const wx of [x + 170, x + 300, x + 420]) parts.push(window(wx, GROUND - 200, 70, 110, modern, worn));
    if (has("terraza")) parts.push(railing(x, GROUND - 312, w));
    if (has("estilo PH")) parts.push(`<rect x="${x}" y="${GROUND - 60}" width="${w}" height="8" fill="${trim}" opacity="0.5"/>`);
  } else {
    const x = 330;
    const w = 300;
    const floors = 7;
    const fh = 58;
    parts.push(`<rect x="${x}" y="${GROUND - floors * fh}" width="${w}" height="${floors * fh}" fill="${wall}" stroke="${trim}" stroke-width="3"/>`);
    for (let f = 0; f < floors; f++) {
      const y = GROUND - (f + 1) * fh + 10;
      for (const wx of [x + 25, x + 115, x + 205]) parts.push(window(wx, y, 70, 38, modern, worn));
      if (has("balcón") && f > 0) parts.push(`<rect x="${x - 14}" y="${y + 36}" width="${w + 28}" height="6" fill="${trim}"/><rect x="${x - 14}" y="${y + 16}" width="${w + 28}" height="22" fill="none" stroke="${trim}" stroke-width="2"/>`);
    }
    parts.push(`<rect x="${x + 120}" y="${GROUND - 50}" width="60" height="50" fill="${trim}"/>`);
  }
  if (has("cocina integrada")) {
    parts.push(`<rect x="24" y="24" width="210" height="130" rx="10" fill="#ffffff" opacity="0.92"/><rect x="44" y="96" width="170" height="40" fill="#c7b299"/><rect x="44" y="50" width="70" height="34" fill="#e4e4e4"/><circle cx="160" cy="66" r="14" fill="#555"/><text x="129" y="148" font-family="Helvetica, Arial" font-size="13" text-anchor="middle" fill="#333">cocina integrada</text>`);
  }
  if (worn) parts.push(`<path d="M 300 ${GROUND - 200} l 30 40 l -20 30 l 25 45" stroke="#5e554a" stroke-width="3" fill="none"/>`);

  const label = `${photo.type === "ph" ? "PH" : photo.type} · ${photo.tags.join(" · ")}`;
  parts.push(`<rect x="0" y="${H - 44}" width="${W}" height="44" fill="#000" opacity="0.45"/>`);
  parts.push(`<text x="20" y="${H - 16}" font-family="Helvetica, Arial" font-size="20" fill="#fff">Imagen ilustrativa (datos de prueba) — ${escapeXml(label)}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${parts.join("")}</svg>`;
}

function window(x: number, y: number, w: number, h: number, modern: boolean, worn: boolean) {
  const glass = worn ? "#7b8794" : modern ? "#9fd3f0" : "#bfe1f5";
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${glass}" stroke="${modern ? "#2b3138" : "#ffffff"}" stroke-width="${modern ? 2 : 5}"/>`;
}

function railing(x: number, y: number, w: number) {
  const bars = Array.from({ length: Math.floor(w / 20) }, (_, i) => `<rect x="${x + i * 20}" y="${y}" width="3" height="40" fill="#444"/>`).join("");
  return `<rect x="${x}" y="${y}" width="${w}" height="4" fill="#444"/>${bars}<rect x="${x + w - 120}" y="${y + 10}" width="60" height="30" fill="#2e7d32" opacity="0.8"/>`;
}

function escapeXml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

const outDir = path.join(process.cwd(), "public");
await mkdir(path.join(outDir, "mock/photos"), { recursive: true });
for (const [i, photo] of MOCK_PHOTOS.entries()) {
  await sharp(Buffer.from(svgFor(photo, i))).jpeg({ quality: 82 }).toFile(path.join(outDir, photo.file));
}
console.log(`${MOCK_PHOTOS.length} fotos en public/mock/photos`);
