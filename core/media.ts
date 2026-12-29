import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Turns an app-relative photo ("/mock/photos/ph-0.jpg") into an absolute URL when the app
 * has a public https URL. On Vercel, /public is served by the CDN but isn't on the
 * functions' disk, so photos must travel by URL there.
 */
export function publicPhotoUrl(photo: string, appUrl: string): string {
  if (/^https?:\/\//.test(photo) || !appUrl.startsWith("https://")) return photo;
  return `${appUrl}${photo.startsWith("/") ? "" : "/"}${photo}`;
}

/** Photo bytes: URLs are fetched, app-relative paths are read from /public (local dev). */
export async function loadPhoto(photo: string, signal?: AbortSignal): Promise<{ data: Uint8Array; mediaType: string }> {
  if (/^https?:\/\//.test(photo)) {
    const res = await fetch(photo, { signal });
    if (!res.ok) throw new Error(`No se pudo bajar la foto (${res.status})`);
    return { data: new Uint8Array(await res.arrayBuffer()), mediaType: res.headers.get("content-type") ?? "image/jpeg" };
  }
  const rel = path.posix.normalize(photo).replace(/^\/+/, "");
  if (rel.startsWith("..")) throw new Error("Ruta de foto inválida");
  const file = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", rel);
  const ext = path.extname(file).toLowerCase();
  const mediaType = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
  return { data: new Uint8Array(await readFile(file)), mediaType };
}
