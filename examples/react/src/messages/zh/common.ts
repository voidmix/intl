import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  title: "@voidmix/intl + React",
  subtitle: "零编译 ICU MessageFormat，按语言与命名空间懒加载拆包。",
  language: "语言",
  greeting: "欢迎回来，{name}！",
  role: "{role, select, admin {工作区管理员} member {团队成员} other {访客}}",
  rank: "排行榜第 {place, number} 名",
  files:
    "{count, plural, =0 {<code>{repo}</code> 中暂无文件变更} other {<code>{repo}</code> 中有 <strong>#</strong> 个文件变更}}",
  tos: "继续即表示同意我们的<terms>服务条款</terms>与<privacy>隐私政策</privacy>。",
  openSettings: "加载设置命名空间",
  hideSettings: "收起设置",
  loading: "加载中…",
} as const satisfies LocaleMessages<typeof enCommon>;
