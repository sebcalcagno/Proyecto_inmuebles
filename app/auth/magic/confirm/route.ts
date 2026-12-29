import { NextResponse, type NextRequest } from "next/server";
import { consumeMagicLink } from "@/db/repo";
import { sessionCookie } from "@/lib/auth";
import { appContext } from "@/lib/deps";

/** Exchanges a one-time link sent by the bot for a 30-day session cookie. */
export async function POST(request: NextRequest) {
  const token = (await request.formData()).get("token");
  const userId = typeof token === "string" && token ? await consumeMagicLink(appContext().db, token) : null;
  if (!userId) return NextResponse.redirect(new URL("/login?error=link", request.url), 303);
  const res = NextResponse.redirect(new URL("/searches", request.url), 303);
  res.cookies.set(await sessionCookie(userId));
  return res;
}
