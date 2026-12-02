// Navigation lives here (not in components/ui.tsx) so feature work doesn't collide with the theme layer.
export const merchantNav: [string, string][] = [
  ["/dashboard", "nav.overview"], ["/dashboard/analytics", "nav.analytics"], ["/dashboard/reports", "nav.reports"], ["/dashboard/transactions", "nav.transactions"], ["/dashboard/finance", "nav.finance"], ["/dashboard/payments", "nav.payments"], ["/dashboard/balances", "nav.balances"], ["/dashboard/payouts", "nav.payouts"], ["/dashboard/customers", "nav.customers"], ["/dashboard/products", "nav.products"], ["/dashboard/links", "nav.links"], ["/dashboard/banking", "nav.banking"], ["/dashboard/accounts", "nav.accounts"], ["/dashboard/transfers", "nav.transfers"], ["/dashboard/cards", "nav.cards"],
  ["/dashboard/invoices", "nav.invoices"], ["/dashboard/subscriptions", "nav.subscriptions"], ["/dashboard/orders", "nav.orders"],
  ["/dashboard/onboarding", "nav.onboarding"], ["/dashboard/marketing", "nav.marketing"], ["/dashboard/support", "nav.support"], ["/dashboard/developers", "nav.developers"], ["/dashboard/team", "nav.team"], ["/dashboard/integrations", "nav.integrations"], ["/notifications", "nav.notifications"], ["/security", "nav.security"],
];

export const adminNav: [string, string][] = [
  ["/admin", "nav.overview"], ["/admin/analytics", "nav.analytics"], ["/admin/merchants", "nav.merchants"], ["/admin/kyb", "nav.kyb"], ["/admin/forms", "nav.forms"],
  ["/admin/support", "nav.support"], ["/admin/banking", "nav.banking"], ["/admin/risk", "nav.risk"], ["/admin/compliance", "nav.compliance"], ["/admin/payments", "nav.payments"], ["/admin/orders", "nav.ordersSandbox"], ["/admin/disputes", "nav.disputes"],
  ["/admin/settlements", "nav.settlements"], ["/admin/ledger", "nav.ledger"], ["/admin/audit", "nav.audit"], ["/admin/flags", "nav.flags"], ["/admin/status", "nav.status"], ["/admin/workflows", "nav.workflows"], ["/admin/email", "nav.email"], ["/notifications", "nav.notifications"], ["/security", "nav.security"],
];

export const customerNav: [string, string][] = [["/account", "nav.account"], ["/security", "nav.security"]];
