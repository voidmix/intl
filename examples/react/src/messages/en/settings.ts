export const settings = {
  heading: "Billing & Seats (lazy namespace)",
  plan: "Current plan: {plan} ({price, number, ::currency/USD}/month)",
  renewsOn: "Next renewal: {date, date, medium}",
  seats: "{count, plural, =0 {No active seats} one {# active seat} other {# active seats}}",
} as const;
