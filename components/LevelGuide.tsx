import { LEVEL_BANDS } from "@/lib/level";

const DESCRIPTIONS: Record<string, string> = {
  新手階: "剛開始打球，還在練習發球與基本擊球",
  初階: "能來回對打，開始學步法與雙打站位",
  初中階: "高遠球穩定，能打完整一局雙打",
  中階: "殺球、切球、網前都會，懂基本輪轉",
  中進階: "球路有變化，比賽經驗豐富",
  高階: "校隊、社會組比賽選手程度",
  職業級: "甲組、職業選手程度",
};

export default function LevelGuide() {
  return (
    <details className="advanced">
      <summary>等級說明（參考台灣羽球推廣協會）</summary>
      <ul className="stack small" style={{ paddingLeft: 18, margin: 0 }}>
        {LEVEL_BANDS.map((b) => (
          <li key={b.name}>
            <b>
              {b.min}–{b.max} 級 {b.name}
            </b>
            ：{DESCRIPTIONS[b.name]}
          </li>
        ))}
      </ul>
    </details>
  );
}
