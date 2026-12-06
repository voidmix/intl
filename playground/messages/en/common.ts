export const common = {
  brand: "Kipivo",
  hero: {
    title: "Ship faster with {count} zero-compile languages",
    subtitle: "Powered by ICU MessageFormat, lazy chunks, and full TypeScript inference.",
  },
  greeting: "Welcome back, {name}!",
  files:
    "{count, plural, =0 {No files changed in {repo}} one {# file changed in {repo}} other {# files changed in {repo}}}",
  roleBadge: "{role, select, admin {Workspace Admin} member {Team Member} other {Guest}}",
  rank: "Ranked {place, selectordinal, one {#st} two {#nd} few {#rd} other {#th}} overall",
  tos: "By continuing, you agree to the <terms>Terms of Service</terms> and <privacy>Privacy Policy</privacy>.",
  literalBraces: "Use '{variable}' syntax in templates for {env}.",
  switchLanguage: "Language",
  openSettings: "Open Settings (lazy namespace)",
  closeSettings: "Hide Settings",
} as const;
