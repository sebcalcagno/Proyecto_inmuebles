import { NextResponse, type NextRequest } from "next/server";
import { getOrCreateDevUser } from "@/db/repo";
import { sessionCookie } from "@/lib/auth";
import { appContext } from "@/lib/deps";

/** Development-only login, so the panel can be tried without a Telegram bot. */
export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV === "production") return new NextResponse("Not found", { status: 404 });
  const user = await getOrCreateDevUser(appContext().db);
  const res = NextResponse.redirect(new URL("/searches", request.url), 303);
  res.cookies.set(await sessionCookie(user.id));
  return res;
}
