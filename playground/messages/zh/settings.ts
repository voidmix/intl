import type { LocaleMessages } from "../../../src/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  title: "工作区设置",
  billing: {
    plan: "当前方案：{plan}（{price, number, ::currency/USD}/月）",
    seats: "{count, plural, =0 {暂无活跃席位} other {# 个活跃席位}}",
    renewsOn: "将于 {date, date, medium} 续费",
  },
  dangerZone: "永久删除工作区 <name>{workspace}</name>。",
} as const satisfies LocaleMessages<typeof enSettings>;
