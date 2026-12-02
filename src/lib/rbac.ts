export const PLATFORM_ROLES = ["super_admin","platform_admin","finance_admin","compliance_admin","risk_analyst","verification_agent","dispute_agent","support_agent","marketing_manager","developer_admin","security_admin","auditor"] as const;
export const MERCHANT_ROLES = ["owner","administrator","finance_manager","accountant","developer","customer_support","marketing_manager","employee","read_only"] as const;
export type Perm = "payments:read"|"payments:create"|"payments:refund"|"admin:access"|"merchants:review"|"flags:manage"|"audit:read"|"ledger:read"|"team:manage"|"orders:manage"|"settlements:request"|"settlements:confirm"|"disputes:respond"|"disputes:resolve"|"sandbox:tools"|"developers:manage"|"kyb:submit"|"kyb:review"|"kyb:configure"|"commerce:manage"|"risk:review"|"risk:configure"|"compliance:review"|"privacy:handle"|"email:manage"|"marketing:manage"|"banking:read"|"banking:manage"|"transfers:create"|"transfers:approve"|"cards:request"|"cards:manage"|"cards:approve"|"banking:admin"|"support:handle"|"support:manage"|"support:sensitive"|"support:org"|"reports:view"|"reports:export"|"reports:pii"|"reports:schedule"|"analytics:view"|"analytics:export"|"site:manage"|"workflows:manage";

const ALL_MERCHANT: Perm[] = ["payments:read","payments:create","payments:refund","team:manage","orders:manage","settlements:request","disputes:respond","developers:manage","kyb:submit","commerce:manage","marketing:manage","banking:read","banking:manage","transfers:create","transfers:approve","cards:request","cards:manage","cards:approve","support:org","reports:view","reports:export","reports:pii","reports:schedule"];
const MAP: Record<string, Perm[]> = {
  super_admin: ["workflows:manage","site:manage","analytics:view","analytics:export","support:handle","support:manage","support:sensitive","banking:admin","email:manage","risk:review","risk:configure","compliance:review","privacy:handle","kyb:review","kyb:configure","settlements:confirm","disputes:resolve","sandbox:tools","admin:access","merchants:review","audit:read","ledger:read","payments:read","flags:manage"],
  platform_admin: ["workflows:manage","site:manage","analytics:view","support:handle","support:manage","support:sensitive","banking:admin","email:manage","risk:review","kyb:review","kyb:configure","disputes:resolve","sandbox:tools","admin:access","merchants:review","payments:read","audit:read"],
  finance_admin: ["analytics:view","analytics:export","banking:admin","settlements:confirm","admin:access","payments:read","ledger:read"],
  compliance_admin: ["support:sensitive","risk:review","risk:configure","compliance:review","privacy:handle","kyb:review","kyb:configure","admin:access","merchants:review","audit:read"],
  dispute_agent: ["admin:access","disputes:resolve","payments:read"],
  support_agent: ["admin:access","support:handle","payments:read"],
  risk_analyst: ["analytics:view","admin:access","risk:review","compliance:review","payments:read"],
  verification_agent: ["kyb:review","admin:access","merchants:review"],
  auditor: ["analytics:view","analytics:export","admin:access","audit:read","ledger:read","payments:read"],
  security_admin: ["admin:access","audit:read","flags:manage"],
  marketing_manager: ["payments:read","marketing:manage"],
  developer_admin: ["admin:access","email:manage","audit:read"],
  owner: ALL_MERCHANT, administrator: ALL_MERCHANT,
  finance_manager: ["payments:read","payments:refund","settlements:request","commerce:manage","banking:read","banking:manage","transfers:create","transfers:approve","cards:request","cards:manage","cards:approve","reports:view","reports:export","reports:schedule"], accountant: ["payments:read","banking:read","reports:view","reports:export"],
  developer: ["payments:read","payments:create","developers:manage"], customer_support: ["payments:read","disputes:respond","support:org"],
  employee: ["payments:read","payments:create","orders:manage","cards:request"], read_only: ["payments:read","reports:view"],
};
export const can = (role: string, p: Perm) => (MAP[role] ?? []).includes(p);
