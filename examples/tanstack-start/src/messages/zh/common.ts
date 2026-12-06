import type { LocaleMessages } from "@voidmix/intl/core";
import type { common as enCommon } from "../en/common";

export const common = {
  brand: "@voidmix/intl × TanStack Start",
  nav: {
    home: "首页",
    settings: "设置（懒加载命名空间）",
    about: "关于（多语言 URL）",
  },
  language: "语言",
  hero: {
    title: "零编译的 SSR 国际化方案",
    subtitle: "服务端协商来源：{source}，支持按语言拆包与公开页 CDN 缓存隔离。",
  },
  files:
    "{count, plural, =0 {<code>{repo}</code> 中没有待处理变更} other {<code>{repo}</code> 中有 <strong>#</strong> 项待处理变更}}",
  about: {
    heading: "可 CDN 缓存的多语言公开页",
    body: "本页面仅从 URL 路径（/{locale}/about）决定语言，不读取 Cookie 也不输出 Vary: Cookie，可安全缓存在 CDN。",
    switchPublicUrl: "切换多语言公开链接：",
  },
} as const satisfies LocaleMessages<typeof enCommon>;
