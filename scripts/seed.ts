/** Creates the dev user with two sample searches, so the panel has something to show without Telegram or a model key. */
import "./env";
import { createSearch, getOrCreateDevUser, listSearches } from "../db/repo";
import { getDb } from "../db/client";

const db = getDb();
const user = await getOrCreateDevUser(db);
if ((await listSearches(db, user.id)).length === 0) {
  await createSearch(db, user.id, {
    operation: "venta",
    zones: ["Palermo", "Villa Crespo", "Colegiales"],
    budget: { max: 260_000, currency: "USD" },
    propertyTypes: ["ph"],
    minRooms: 3,
    photoAttributes: ["luminoso", "patio"],
  }, { name: "PH luminoso con patio" });
  await createSearch(db, user.id, {
    operation: "alquiler",
    zones: ["Belgrano", "Núñez"],
    budget: { max: 1_300_000, currency: "ARS" },
    propertyTypes: ["departamento"],
    minRooms: 2,
    maxExpenses: 200_000,
  }, { name: "Depto en alquiler zona norte" });
}
console.log(`Usuario de prueba ${user.id} con ${(await listSearches(db, user.id)).length} búsquedas`);
process.exit(0);
