import { NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/feed-preview/hellodrop.jpg") return NextResponse.next();
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}

export const config = { matcher: ["/studio/:path*", "/d/:path*", "/confirm/:path*", "/discover/:path*", "/drops/:path*", "/r/:path*", "/rehearsal-runtime/:path*", "/p1a-fixtures/:path*", "/approved-video/:path*", "/feed-preview/:path*"] };
