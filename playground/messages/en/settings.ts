export const settings = {
  title: "Workspace Settings",
  billing: {
    plan: "Current plan: {plan} ({price, number, ::currency/USD}/mo)",
    seats: "{count, plural, =0 {No active seats} one {# active seat} other {# active seats}}",
    renewsOn: "Renews on {date, date, medium}",
  },
  dangerZone: "Delete workspace <name>{workspace}</name> permanently.",
} as const;
