import Link from "next/link";
import { CHANGELOG } from "@/lib/changelog";

export const metadata = { title: "使用說明" };

type Topic = { q: string; a: React.ReactNode };

const MEMBER: Topic[] = [
  {
    q: "怎麼加入一個團？",
    a: "向團主或幹部要「邀請連結」，打開後按加入。不公開的團只能用邀請連結加入；公開的團也可以直接從團的頁面報名。",
  },
  {
    q: "第一次報名要做什麼？",
    a: "報名前要先填完暱稱、生理性別、自評等級（1–18 級）。到「我的」頁就能填，之後隨時可以改。",
  },
  {
    q: "正取、候補是什麼？",
    a: "名額內的是正取；額滿後報名的排候補。有人取消時，第一位候補會自動轉正取並收到通知（有些團設定由幹部手動確認）。",
  },
  {
    q: "可以取消報名嗎？",
    a: "可以，在場次頁按「取消報名」。有些團設了取消截止時間，超過還是能取消，但會被標記為晚取消。",
  },
  {
    q: "我是固定成員，這週不能去怎麼辦？",
    a: "在場次頁按「請假」，名額會釋出給候補。改變主意可以取消請假，但名額已經被補走的話會排到候補。",
  },
  {
    q: "當天怎麼報到？",
    a: "打開首頁「今天的場次」→「打開排點」，在右上角按「報到」。報到在開打前一段時間才開放（預設 1 小時）。之後想休息或先走，也在右上角切換「休息」「離開」。",
  },
  {
    q: "個人代碼是做什麼的？",
    a: "6 碼的代碼在「我的」頁。幹部排點時可以用代碼找到你、幫你報到。",
  },
];

const OWNER: Topic[] = [
  {
    q: "怎麼開團？",
    a: (
      <>
        到「我的團」→「開一個團」。目前開團需要邀請碼，向管理員索取。表單分成「團的資料、時段與場地、收費、報名設定」幾頁；不知道怎麼填可以先按「填入範例」再修改。
      </>
    ),
  },
  {
    q: "固定時段跟場次的關係？",
    a: "每個固定時段（例如每週六 14:00–17:00）會自動產生未來 4 週的場次。修改固定時段只影響還沒開放報名的場次；收費例外，會同步到所有還沒開始的場次（單場改過收費的除外），並通知已報名的人。",
  },
  {
    q: "只想改某一場怎麼辦？",
    a: "到那一場的場次頁，下方有「調整這一場」（場數、人數）、「改這一場的收費」、「變更時間或取消場次」。臨時多打一場可以用管理頁的「加開一場」。",
  },
  {
    q: "怎麼邀請別人？",
    a: "到「管理」→「團設定」產生邀請連結，複製後傳到 LINE 群組即可。",
  },
  {
    q: "幹部可以做什麼？",
    a: "團主在「成員管理」把人設成幹部，並逐項開放權限，例如排點、管理報名、核准程度、收款、編輯時段。",
  },
  {
    q: "固定成員和收費怎麼管？",
    a: "到「收費管理」，每個固定時段一張卡片：勾選固定成員、設定統一的「已繳至」日期。固定成員自動佔位、不列入單次收款；快到期前 7 天系統會提醒幹部。",
  },
  {
    q: "收款怎麼記？",
    a: "「收款」頁只列單次臨打的正取。可以多選、全選標記已付，標錯也能改回未付，每次變更都有紀錄。",
  },
];

const BOARD: Topic[] = [
  {
    q: "排點畫面怎麼看？",
    a: "由上到下是：進行中（各面場地）→ 預排區（接下來要上場的組）→ 名牌池（已報到、等待中的人）。最下面是幹部的「簽到與加人」。",
  },
  {
    q: "怎麼排人？",
    a: "直接用手指拖名牌：拖到預排組的空位、拖到「＋ 空白組」、或拖回名牌池。也可以先點一下名牌，再點要放的位置。「自動補一組」會依等待時間和程度自動湊一組加在最後。",
  },
  {
    q: "上場、下場",
    a: "把預排組拖到空的場地就上場。打完按「結束」可以記比分（不記也行），預排第 1 組會自動上場。按錯了可以按「退回預排」，那組會回到預排第 1 組。「換場」可以把整組移到另一面場。",
  },
  {
    q: "場地位置和名稱",
    a: "拖「⠿ 場地名稱」可以照球館實際位置排；「排法」可以選幾排×每排幾面；「改場地名稱」可以改成 5–8 號場或 A–D 場。同一團、同一場館下次會自動沿用。",
  },
  {
    q: "沒帳號的人怎麼看排點？",
    a: "場次頁有「分享給沒帳號的人」的連結，只能看不能改，場次結束 24 小時後失效。",
  },
  {
    q: "手機上拖不動或畫面不能捲？",
    a: "手指一碰名牌就是拖拉；要捲動畫面請滑名牌以外的地方（標題、空白處）。",
  },
];

function Section({ id, title, topics }: { id: string; title: string; topics: Topic[] }) {
  return (
    <section id={id} className="stack help-section">
      <h2>{title}</h2>
      <div className="list help-list">
        {topics.map((t) => (
          <details key={t.q}>
            <summary>{t.q}</summary>
            <p>{t.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export default function HelpPage() {
  return (
    <main className="page has-split">
      <Link href="/me" className="back">
        ‹ 我的
      </Link>
      <h1>使用說明</h1>
      <nav className="row" aria-label="說明目錄">
        <a href="#member" className="chip">成員</a>
        <a href="#owner" className="chip">團主與幹部</a>
        <a href="#board" className="chip">排點白板</a>
        <a href="#updates" className="chip">更新紀錄</a>
      </nav>
      <div className="split">
        <div className="col">
          <Section id="member" title="成員" topics={MEMBER} />
          <Section id="board" title="排點白板" topics={BOARD} />
        </div>
        <div className="col">
          <Section id="owner" title="團主與幹部" topics={OWNER} />
          <section id="updates" className="stack help-section">
            <h2>更新紀錄</h2>
            {CHANGELOG.map((r) => (
              <div key={r.version} className="card">
                <div className="spread">
                  <b>v{r.version}</b>
                  <span className="small muted">{r.date}</span>
                </div>
                <ul className="changelog">
                  {r.items.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>
      </div>
    </main>
  );
}
