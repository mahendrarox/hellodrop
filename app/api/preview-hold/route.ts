import { previewRequest } from "../../../lib/commerce/preview-holds";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET(request: Request) { return previewRequest(request, process.env); }
export function POST(request: Request) { return previewRequest(request, process.env); }
