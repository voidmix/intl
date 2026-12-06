import type { LocaleMessages } from "../../../src/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  title: "ワークスペース設定",
  billing: {
    plan: "現在のプラン：{plan}（月額 {price, number, ::currency/USD}）",
    seats: "{count, plural, =0 {アクティブな席はありません} other {アクティブな席数：#}}",
    renewsOn: "更新日：{date, date, medium}",
  },
  dangerZone: "ワークスペース <name>{workspace}</name> を完全に削除します。",
} as const satisfies LocaleMessages<typeof enSettings>;
