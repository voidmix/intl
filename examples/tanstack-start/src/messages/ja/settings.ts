import type { LocaleMessages } from "@voidmix/intl/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  heading: "ワークスペース設定（ルート事前読み込み名前空間）",
  plan: "現在のプラン：{plan}（月額 {price, number, ::currency/USD}）",
  renewsOn: "更新日：{date, date, medium}",
  seats: "{count, plural, =0 {アクティブなシートはありません} other {アクティブなシート：#}}",
} as const satisfies LocaleMessages<typeof enSettings>;
