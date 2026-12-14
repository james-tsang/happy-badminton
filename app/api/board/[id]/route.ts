import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { boardOpSchema } from "@/lib/board/op-schema";
import { UserError } from "@/lib/errors";
import { applyBoardOp, boardAccess, loadBoard, searchGroupMembers, type BoardOp } from "@/lib/server/board";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const userId = session?.user?.id ?? null;
  const q = req.nextUrl.searchParams.get("q");
  if (q != null) {
    if (!userId) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    try {
      return NextResponse.json({ results: await searchGroupMembers(id, userId, q) });
    } catch (e) {
      if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 403 });
      throw e;
    }
  }
  const access = await boardAccess(id, userId, req.nextUrl.searchParams.get("t"));
  if (!access.session || !access.canView) return NextResponse.json({ error: "沒有權限查看排點" }, { status: 403 });
  return NextResponse.json(await loadBoard(id, access));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: "請先登入" }, { status: 401 });
  const parsed = boardOpSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "操作格式不正確" }, { status: 400 });
  const op = parsed.data as BoardOp;
  try {
    await applyBoardOp(id, userId, op);
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const access = await boardAccess(id, userId);
  return NextResponse.json(await loadBoard(id, access));
}
