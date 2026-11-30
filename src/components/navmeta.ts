// Icon + group per route for the sidebar (Material Symbols names). Unknown routes fall into the last group.
export const ICONS: Record<string, string> = {
  "/dashboard": "grid_view", "/dashboard/analytics": "monitoring", "/dashboard/reports": "summarize", "/dashboard/payments": "payments", "/dashboard/transactions": "swap_horiz", "/dashboard/finance": "monitoring", "/dashboard/customers": "group", "/dashboard/balances": "account_balance_wallet", "/dashboard/payouts": "sync_alt", "/dashboard/products": "inventory_2",
  "/dashboard/links": "link", "/dashboard/accounts": "account_balance", "/dashboard/cards": "credit_card", "/dashboard/transfers": "sync_alt", "/dashboard/banking": "account_balance_wallet",
  "/dashboard/invoices": "receipt_long", "/dashboard/subscriptions": "autorenew", "/dashboard/orders": "shopping_bag", "/dashboard/onboarding": "verified_user", "/dashboard/marketing": "campaign",
  "/dashboard/support": "support_agent", "/dashboard/developers": "code", "/notifications": "notifications", "/security": "security",
  "/admin": "grid_view", "/admin/analytics": "monitoring", "/admin/merchants": "storefront", "/admin/kyb": "verified_user", "/admin/forms": "dynamic_form", "/admin/support": "support_agent",
  "/admin/banking": "account_balance", "/admin/risk": "gpp_maybe", "/admin/compliance": "policy", "/admin/orders": "local_shipping", "/admin/disputes": "gavel", "/admin/settlements": "payments",
  "/admin/ledger": "menu_book", "/admin/audit": "history", "/admin/flags": "flag", "/admin/email": "mail",
};
export const GROUPS: { key: string; hrefs: string[] }[] = [
  { key: "g.overview", hrefs: ["/dashboard", "/dashboard/finance", "/dashboard/analytics", "/dashboard/reports", "/admin", "/admin/analytics", "/admin/merchants"] },
  { key: "g.engine", hrefs: ["/dashboard/transactions", "/dashboard/payments", "/dashboard/customers", "/dashboard/balances", "/dashboard/payouts", "/dashboard/products", "/dashboard/links", "/dashboard/invoices", "/dashboard/subscriptions", "/dashboard/orders", "/admin/orders", "/admin/disputes", "/admin/settlements", "/admin/ledger"] },
  { key: "g.banking", hrefs: ["/dashboard/banking", "/dashboard/accounts", "/dashboard/cards", "/dashboard/transfers", "/admin/banking"] },
  { key: "g.gov", hrefs: [] },
];
export function groupNav(nav: [string, string][]) {
  const out = GROUPS.map((g) => ({ key: g.key, items: [] as [string, string][] }));
  for (const it of nav) { const i = GROUPS.findIndex((g) => g.hrefs.includes(it[0])); out[i === -1 ? GROUPS.length - 1 : i].items.push(it); }
  return out.filter((g) => g.items.length);
}
