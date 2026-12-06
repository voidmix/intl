import type { LocaleMessages } from "../../../src/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "Kipivo",
  hero: {
    title: "コンパイル不要で {count} 言語に対応",
    subtitle: "ICU MessageFormat、遅延チャンク読み込み、完全な TypeScript 型推論。",
  },
  greeting: "おかえりなさい、{name}さん！",
  files:
    "{count, plural, =0 {{repo} に変更されたファイルはありません} other {{repo} で # 件のファイルが変更されました}}",
  roleBadge: "{role, select, admin {ワークスペース管理者} member {チームメンバー} other {ゲスト}}",
  rank: "総合 {place, number} 位",
  tos: "続行すると、<terms>利用規約</terms>と<privacy>プライバシーポリシー</privacy>に同意したことになります。",
  literalBraces: "{env} のテンプレートでは '{variable}' 構文を使用します。",
  switchLanguage: "言語",
  openSettings: "設定を開く（遅延名前空間）",
  closeSettings: "設定を閉じる",
} as const satisfies LocaleMessages<typeof enCommon>;
