import type { LocaleMessages } from "@voidmix/intl/core";
import type { settings as enSettings } from "../en/settings";

export const settings = {
  heading: "工作区设置（路由预加载命名空间）",
  plan: "当前方案：{plan}（{price, number, ::currency/USD}/月）",
  renewsOn: "将于 {date, date, medium} 续费",
  seats: "{count, plural, =0 {暂无活跃席位} other {# 个活跃席位}}",
} as const satisfies LocaleMessages<typeof enSettings>;
