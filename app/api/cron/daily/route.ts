import { NextResponse, type NextRequest } from "next/server";
import { runDaily } from "@/lib/server/maintenance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Cron 會帶 Authorization: Bearer $CRON_SECRET
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  return NextResponse.json(await runDaily());
}
