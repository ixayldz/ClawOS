import type { Channel, PolicyEditorAction, PolicyRuleRecord, Role } from "@clawos/shared-types";
import type { UpsertPolicyRuleRequest } from "@clawos/shared-types";
import postgres, { type Sql } from "postgres";

function createId(): string {
  return `pr_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

export interface PolicyRuleMatchInput {
  toolName: string;
  content: string;
  channel: Channel;
  role: Role;
  dataClass?: "public" | "internal" | "confidential" | "pii";
  outsideBusinessHours?: boolean;
}

export interface PolicyRuleDecision {
  action: PolicyEditorAction;
  reason: string;
  ruleId: string;
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

function isRuleMatch(rule: PolicyRuleRecord, input: PolicyRuleMatchInput): boolean {
  if (!rule.enabled) {
    return false;
  }

  const match = rule.match;
  const outsideBusinessHoursMatch = (
    match as {
      outsideBusinessHours?: boolean;
    }
  ).outsideBusinessHours;
  if (match.toolNameContains) {
    if (!input.toolName.toLowerCase().includes(match.toolNameContains.toLowerCase())) {
      return false;
    }
  }

  if (match.contentPattern) {
    const regex = safeRegex(match.contentPattern);
    if (!regex) {
      return false;
    }
    if (!regex.test(input.content)) {
      return false;
    }
  }

  if (match.channel && match.channel !== input.channel) {
    return false;
  }
  if (match.role && match.role !== input.role) {
    return false;
  }
  if (match.dataClass && match.dataClass !== input.dataClass) {
    return false;
  }
  if (
    typeof outsideBusinessHoursMatch === "boolean" &&
    outsideBusinessHoursMatch !== input.outsideBusinessHours
  ) {
    return false;
  }

  return true;
}

export interface PolicyRuleStore {
  list(): Promise<PolicyRuleRecord[]>;
  upsert(input: UpsertPolicyRuleRequest, ruleId?: string): Promise<PolicyRuleRecord>;
  remove(ruleId: string): Promise<boolean>;
  evaluate(input: PolicyRuleMatchInput): Promise<PolicyRuleDecision | null>;
}

interface StoredRulePayload {
  action: PolicyEditorAction;
  reason: string;
  match?: PolicyRuleRecord["match"];
  updatedAtMs?: number;
}

type PolicyRuleRow = {
  id: string;
  name: string;
  rule: string;
  priority: number | string;
  enabled: boolean;
  created_at_ms: number | string;
};

function toNumber(value: number | string): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseStoredRule(raw: string): StoredRulePayload {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as StoredRulePayload;
    }
  } catch {
    return {
      action: "deny",
      reason: "Invalid stored policy payload"
    };
  }

  return {
    action: "deny",
    reason: "Invalid stored policy payload"
  };
}

function toPolicyRuleRecord(row: PolicyRuleRow): PolicyRuleRecord {
  const payload = parseStoredRule(row.rule);
  const createdAtMs = toNumber(row.created_at_ms);
  const updatedAtMs =
    typeof payload.updatedAtMs === "number" ? payload.updatedAtMs : createdAtMs;

  return {
    id: row.id,
    name: row.name,
    enabled: Boolean(row.enabled),
    priority: toNumber(row.priority),
    action: payload.action,
    reason: payload.reason,
    match: payload.match ?? {},
    createdAtMs,
    updatedAtMs
  };
}

function toStoredPayload(record: PolicyRuleRecord): StoredRulePayload {
  return {
    action: record.action,
    reason: record.reason,
    match: record.match,
    updatedAtMs: record.updatedAtMs
  };
}

export class InMemoryPolicyRuleStore implements PolicyRuleStore {
  private readonly rules = new Map<string, PolicyRuleRecord>();

  async list(): Promise<PolicyRuleRecord[]> {
    return [...this.rules.values()].sort((a, b) => {
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }

      return a.createdAtMs - b.createdAtMs;
    });
  }

  async upsert(input: UpsertPolicyRuleRequest, ruleId?: string): Promise<PolicyRuleRecord> {
    const now = Date.now();
    const id = ruleId ?? createId();
    const existing = this.rules.get(id);

    const outsideBusinessHoursMatch = (
      input.match as {
        outsideBusinessHours?: boolean;
      } | null | undefined
    )?.outsideBusinessHours;

    const record: PolicyRuleRecord = {
      id,
      name: input.name,
      enabled: input.enabled ?? true,
      priority: input.priority ?? 100,
      action: input.action,
      reason: input.reason,
      match: {
        ...(input.match?.toolNameContains
          ? { toolNameContains: input.match.toolNameContains }
          : {}),
        ...(input.match?.contentPattern ? { contentPattern: input.match.contentPattern } : {}),
        ...(input.match?.channel ? { channel: input.match.channel } : {}),
        ...(input.match?.role ? { role: input.match.role } : {}),
        ...(input.match?.dataClass ? { dataClass: input.match.dataClass } : {}),
        ...(typeof outsideBusinessHoursMatch === "boolean"
          ? { outsideBusinessHours: outsideBusinessHoursMatch }
          : {})
      },
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };

    this.rules.set(id, record);
    return record;
  }

  async remove(ruleId: string): Promise<boolean> {
    return this.rules.delete(ruleId);
  }

  async evaluate(input: PolicyRuleMatchInput): Promise<PolicyRuleDecision | null> {
    for (const rule of await this.list()) {
      if (!isRuleMatch(rule, input)) {
        continue;
      }

      return {
        action: rule.action,
        reason: rule.reason,
        ruleId: rule.id
      };
    }

    return null;
  }
}

export interface PostgresPolicyRuleStoreOptions {
  connectionString?: string;
  sql?: Sql;
  maxConnections?: number;
}

export class PostgresPolicyRuleStore implements PolicyRuleStore {
  private readonly sql: Sql;
  private readonly ownsClient: boolean;
  private readonly initializePromise: Promise<void>;
  private readonly tableName = "clawos_policy_rules";

  constructor(options: PostgresPolicyRuleStoreOptions) {
    if (options.sql) {
      this.sql = options.sql;
      this.ownsClient = false;
    } else if (options.connectionString) {
      this.sql = postgres(options.connectionString, {
        max: options.maxConnections ?? 2,
        onnotice: () => {}
      });
      this.ownsClient = true;
    } else {
      throw new Error("PostgresPolicyRuleStore requires sql client or connectionString");
    }

    this.initializePromise = this.initialize();
    void this.initializePromise.catch(() => {});
  }

  async list(): Promise<PolicyRuleRecord[]> {
    await this.ensureInitialized();
    const rows = await this.sql<PolicyRuleRow[]>`
      select
        id,
        name,
        rule,
        priority,
        enabled,
        created_at_ms
      from ${this.sql(this.tableName)}
      order by priority asc, created_at_ms asc
    `;
    return rows.map((row) => toPolicyRuleRecord(row));
  }

  async upsert(input: UpsertPolicyRuleRequest, ruleId?: string): Promise<PolicyRuleRecord> {
    await this.ensureInitialized();
    const now = Date.now();
    const id = ruleId ?? createId();
    const existingRows = await this.sql<PolicyRuleRow[]>`
      select
        id,
        name,
        rule,
        priority,
        enabled,
        created_at_ms
      from ${this.sql(this.tableName)}
      where id = ${id}
      limit 1
    `;
    const existing = existingRows[0];
    const existingRecord = existing ? toPolicyRuleRecord(existing) : null;
    const createdAtMs = existingRecord?.createdAtMs ?? now;
    const outsideBusinessHoursMatch = (
      input.match as {
        outsideBusinessHours?: boolean;
      } | null | undefined
    )?.outsideBusinessHours;
    const record: PolicyRuleRecord = {
      id,
      name: input.name,
      enabled: input.enabled ?? true,
      priority: input.priority ?? 100,
      action: input.action,
      reason: input.reason,
      match: {
        ...(input.match?.toolNameContains
          ? { toolNameContains: input.match.toolNameContains }
          : {}),
        ...(input.match?.contentPattern ? { contentPattern: input.match.contentPattern } : {}),
        ...(input.match?.channel ? { channel: input.match.channel } : {}),
        ...(input.match?.role ? { role: input.match.role } : {}),
        ...(input.match?.dataClass ? { dataClass: input.match.dataClass } : {}),
        ...(typeof outsideBusinessHoursMatch === "boolean"
          ? { outsideBusinessHours: outsideBusinessHoursMatch }
          : {})
      },
      createdAtMs,
      updatedAtMs: now
    };

    const ruleJson = JSON.stringify(toStoredPayload(record));
    await this.sql`
      insert into ${this.sql(this.tableName)} (
        id,
        name,
        rule,
        priority,
        enabled,
        created_at_ms
      )
      values (
        ${record.id},
        ${record.name},
        ${ruleJson},
        ${record.priority},
        ${record.enabled},
        ${record.createdAtMs}
      )
      on conflict (id)
      do update set
        name = excluded.name,
        rule = excluded.rule,
        priority = excluded.priority,
        enabled = excluded.enabled
    `;

    return record;
  }

  async remove(ruleId: string): Promise<boolean> {
    await this.ensureInitialized();
    const result = await this.sql`
      delete from ${this.sql(this.tableName)}
      where id = ${ruleId}
    `;
    return Number(result.count ?? 0) > 0;
  }

  async evaluate(input: PolicyRuleMatchInput): Promise<PolicyRuleDecision | null> {
    const rules = await this.list();
    for (const rule of rules) {
      if (!isRuleMatch(rule, input)) {
        continue;
      }

      return {
        action: rule.action,
        reason: rule.reason,
        ruleId: rule.id
      };
    }

    return null;
  }

  async close(): Promise<void> {
    if (!this.ownsClient) {
      return;
    }

    await this.sql.end({ timeout: 5 });
  }

  private async ensureInitialized(): Promise<void> {
    await this.initializePromise;
  }

  private async initialize(): Promise<void> {
    await this.sql`
      create table if not exists ${this.sql(this.tableName)} (
        id text primary key,
        name text not null,
        rule text not null,
        priority integer not null default 100,
        enabled boolean not null default true,
        created_at_ms bigint not null
      )
    `;
    await this.sql`
      create index if not exists clawos_policy_rules_priority_idx
      on ${this.sql(this.tableName)} (priority, created_at_ms)
    `;
  }
}
