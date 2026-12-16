import Link from "next/link";
import { requireUser } from "@/lib/server/current-user";
import NewGroupForm from "./NewGroupForm";

export const metadata = { title: "開團" };

export default async function NewGroupPage() {
  const me = await requireUser("/groups/new");
  return (
    <main className="page">
      <Link href="/groups" className="back">
        ‹ 我的團
      </Link>
      <h1>開一個團</h1>
      <NewGroupForm needCode={me.platformRole !== "super_admin"} />
    </main>
  );
}
