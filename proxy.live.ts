import { NextResponse } from "next/server";

export function proxy() {
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/studio/:path*", "/d/:path*", "/confirm/:path*", "/discover/:path*", "/drops/:path*", "/r/:path*"] };
