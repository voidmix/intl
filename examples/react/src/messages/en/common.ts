export const common = {
  title: "@voidmix/intl + React",
  subtitle: "Zero-compile ICU MessageFormat with lazy per-locale & per-namespace chunks.",
  language: "Language",
  greeting: "Welcome back, {name}!",
  role: "{role, select, admin {Workspace Admin} member {Team Member} other {Guest}}",
  rank: "Ranked {place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} on the leaderboard",
  files:
    "{count, plural, =0 {No files changed in <code>{repo}</code>} one {<strong>#</strong> file changed in <code>{repo}</code>} other {<strong>#</strong> files changed in <code>{repo}</code>}}",
  tos: "By continuing, you agree to our <terms>Terms</terms> and <privacy>Privacy Policy</privacy>.",
  openSettings: "Load Settings Namespace",
  hideSettings: "Hide Settings",
  loading: "Loading…",
} as const;
