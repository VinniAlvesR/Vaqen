import { NextRequest, NextResponse } from "next/server"
import { landingPages, safeLoginDestination } from "@/lib/account-settings"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"

export async function GET(request: NextRequest) {
  const callback = safeLoginDestination(request.nextUrl.searchParams.get("callbackURL"))
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    const login = new URL("/auth/login", request.url)
    if (callback) login.searchParams.set("callbackURL", callback)
    return NextResponse.redirect(login)
  }
  const preference = callback ? null : await prisma.userPreference.findUnique({
    where: { userId: session.user.id }, select: { landingPage: true },
  }).catch(() => null)
  const landing = landingPages.find((page) => page === preference?.landingPage) ?? "today"
  const response = NextResponse.redirect(new URL(callback ?? `/${landing}`, request.url))
  response.headers.set("Cache-Control", "private, no-store")
  return response
}
