import Link from "next/link";
import { getCurrentUser } from "@/lib/server/current-user";
import { boardAccess, loadBoard } from "@/lib/server/board";
import Board from "./Board";

export const metadata = { title: "排點" };

export default async function BoardPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t } = await searchParams;
  const me = await getCurrentUser();
  const access = await boardAccess(id, me?.id ?? null, t);
  if (!access.session || !access.canView) {
    return (
      <main className="page no-nav">
        <div className="card empty">
          {access.session ? "只有這一場的正取與幹部看得到排點，或連結已失效。" : "找不到場次"}
        </div>
        {!me && (
          <Link href={`/login?next=/sessions/${id}/board`} className="btn">
            登入
          </Link>
        )}
      </main>
    );
  }
  const initial = await loadBoard(id, access);
  return (
    <Board
      initial={initial}
      token={t ?? null}
      realtime={{ url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? null, anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? null }}
    />
  );
}
