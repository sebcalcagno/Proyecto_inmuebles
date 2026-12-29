import { after, NextResponse, type NextRequest } from "next/server";
import { runDueSearches } from "@/core/run";
import { runDeps } from "@/lib/deps";

export const maxDuration = 300;

/**
 * Dispatcher for every saved search: each one keeps its own next_run_at in Postgres and
 * this runs the due ones. An external cron calls it every 15 minutes (Vercel Hobby only
 * allows daily crons) with Authorization: Bearer <CRON_SECRET>. It answers right away and
 * runs afterwards, because those services time out after a few seconds.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  after(async () => {
    try {
      const runs = await runDueSearches(runDeps(), 10);
      const failed = runs.filter((r) => r.errors.length > 0);
      if (runs.length) console.log(`[cron/runs] ${runs.length} corridas, ${failed.length} con errores`);
      for (const r of failed) console.error(`[cron/runs] búsqueda ${r.searchId}:`, JSON.stringify(r.errors));
    } catch (error) {
      console.error("[cron/runs] falló el despachador:", error);
    }
  });
  return NextResponse.json({ accepted: true }, { status: 202 });
}
