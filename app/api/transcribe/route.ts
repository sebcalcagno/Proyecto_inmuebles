import { NextResponse, type NextRequest } from "next/server";
import { transcribeAudio } from "@/core/transcribe";
import { logUsage } from "@/db/repo";
import { getCurrentUser } from "@/lib/auth";
import { appContext } from "@/lib/deps";

/** Voice notes recorded in the panel chat: returns the text, which goes into the message box. */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const form = await request.formData();
  const file = form.get("audio");
  if (!(file instanceof Blob) || file.size === 0) return NextResponse.json({ error: "Falta el audio" }, { status: 400 });
  if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "El audio es muy largo" }, { status: 413 });
  const { db, config } = appContext();
  try {
    const text = await transcribeAudio(new Uint8Array(await file.arrayBuffer()), config, (e) => logUsage(db, e));
    return NextResponse.json({ text });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 502 });
  }
}
