import type { LocaleMessages } from "../../../src/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "Kipivo",
  hero: {
    title: "零编译支持 {count} 种语言，交付更快",
    subtitle: "基于 ICU MessageFormat、按需拆包与全自动 TypeScript 类型推导。",
  },
  greeting: "欢迎回来，{name}！",
  files: "{count, plural, =0 {{repo} 中没有文件变更} other {{repo} 中有 # 个文件变更}}",
  roleBadge: "{role, select, admin {工作区管理员} member {团队成员} other {访客}}",
  rank: "综合排名第 {place, number} 位",
  tos: "继续即表示同意<terms>服务条款</terms>与<privacy>隐私政策</privacy>。",
  literalBraces: "在 {env} 模板中请使用 '{variable}' 语法。",
  switchLanguage: "切换语言",
  openSettings: "打开设置（懒加载命名空间）",
  closeSettings: "收起设置",
} as const satisfies LocaleMessages<typeof enCommon>;
