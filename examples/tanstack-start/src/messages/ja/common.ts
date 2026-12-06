import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "@voidmix/intl × TanStack Start",
  nav: {
    home: "ホーム",
    settings: "設定（遅延名前空間）",
    about: "概要（多言語 URL）",
  },
  language: "言語",
  hero: {
    title: "コンパイル不要の SSR 国際化",
    subtitle: "サーバー側で解決（{source}）、言語別チャンク分割と CDN キャッシュ分離に対応。",
  },
  files:
    "{count, plural, =0 {<code>{repo}</code> に保留中の変更はありません} other {<code>{repo}</code> に <strong>#</strong> 件の保留中の変更があります}}",
  about: {
    heading: "CDN キャッシュ可能な多言語ページ",
    body: "このページは URL パス（/{locale}/about）のみから言語を決定し、Cookie に依存せず CDN キャッシュを維持します。",
    switchPublicUrl: "公開 URL の言語を切り替え：",
  },
} as const satisfies LocaleMessages<typeof enCommon>;
