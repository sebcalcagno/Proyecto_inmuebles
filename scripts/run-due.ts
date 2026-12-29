/** Runs the due searches once, like the eve schedule does every 15 minutes. */
import "./env";
import { runDueSearches } from "../core/run";
import { runDeps } from "../lib/deps";

const runs = await runDueSearches(runDeps(), 50);
for (const r of runs) console.log(r.searchId, JSON.stringify(r.stats), r.errors.length ? r.errors : "");
console.log(`${runs.length} corridas`);
process.exit(0);
