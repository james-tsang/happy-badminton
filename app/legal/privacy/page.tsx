export const metadata = { title: "隱私權政策" };

export default function PrivacyPage() {
  return (
    <main className="page no-nav">
      <h1>隱私權政策（草稿）</h1>
      <div className="card stack small">
        <p className="notice warn">此為草稿，上線前請法律專業人士確認。</p>
        <p>我們蒐集：暱稱、自評等級、生理性別、Email、選填的真實姓名、手機、生日、頭像、球齡、擅長位置、常打地區。</p>
        <p>可見範圍：真實姓名與生理性別只有你所屬團的團主與幹部看得到；手機只有你自己看得到；生日與年紀由你自選公開範圍。</p>
        <p>刪除帳號：申請後有 30 天反悔期。期滿後姓名、手機、Email、生日等個資全部刪除；出席、比賽、繳費紀錄改為匿名，顯示為「已刪除的使用者」。</p>
        <p>
          為避免以刪除帳號洗掉信用紀錄，系統會保留登入帳號的加密指紋（無法還原成原本的帳號），僅用於接回信用紀錄，並於紀錄失效（一年）後一併刪除。
        </p>
        <p>Facebook 登入的資料刪除：到「我的 → 刪除帳號」即可申請，流程同上。</p>
      </div>
    </main>
  );
}
