import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  title: "@voidmix/intl + React",
  subtitle: "コンパイル不要の ICU MessageFormat、言語・名前空間ごとの遅延チャンク読み込み。",
  language: "言語",
  greeting: "おかえりなさい、{name}さん！",
  role: "{role, select, admin {ワークスペース管理者} member {チームメンバー} other {ゲスト}}",
  rank: "リーダーボード {place, number} 位",
  files:
    "{count, plural, =0 {<code>{repo}</code> に変更されたファイルはありません} other {<code>{repo}</code> で <strong>#</strong> 件のファイルが変更されました}}",
  tos: "続行すると、<terms>利用規約</terms>と<privacy>プライバシーポリシー</privacy>に同意したことになります。",
  openSettings: "設定名前空間を読み込む",
  hideSettings: "設定を隠す",
  loading: "読み込み中…",
} as const satisfies LocaleMessages<typeof enCommon>;
