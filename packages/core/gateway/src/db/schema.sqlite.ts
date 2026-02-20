import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const roleValues = ["owner", "admin", "operator", "viewer"] as const;
const sessionStatusValues = ["active", "closed"] as const;
const agentStatusValues = ["active", "paused", "error"] as const;
const auditStatusValues = ["success", "denied", "error", "timeout"] as const;
const approvalStatusValues = ["pending", "approved", "rejected", "expired"] as const;
const workspaceInviteStatusValues = ["pending", "accepted", "expired", "revoked"] as const;

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  role: text("role", { enum: roleValues }).notNull(),
  createdAtMs: integer("created_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull()
});

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAtMs: integer("created_at_ms").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull()
});

export const workspaceMembers = sqliteTable(
  "workspace_members",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: roleValues }).notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    updatedAtMs: integer("updated_at_ms").notNull()
  },
  (table) => ({
    pk: primaryKey({
      columns: [table.workspaceId, table.userId]
    })
  })
);

export const workspaceInvites = sqliteTable(
  "workspace_invites",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    email: text("email").notNull(),
    role: text("role", { enum: roleValues }).notNull(),
    status: text("status", { enum: workspaceInviteStatusValues }).notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    expiresAtMs: integer("expires_at_ms").notNull(),
    acceptedAtMs: integer("accepted_at_ms"),
    acceptedByUserId: text("accepted_by_user_id").references(() => users.id)
  },
  (table) => ({
    workspaceStatusCreatedIdx: index("workspace_invites_workspace_status_created_idx").on(
      table.workspaceId,
      table.status,
      table.createdAtMs
    )
  })
);

export const workspaceAgentConfigs = sqliteTable("workspace_agent_configs", {
  workspaceId: text("workspace_id")
    .primaryKey()
    .references(() => workspaces.id),
  config: text("config").notNull(),
  updatedAtMs: integer("updated_at_ms").notNull(),
  updatedByUserId: text("updated_by_user_id").references(() => users.id)
});

export const agents = sqliteTable(
  "agents",
  {
    id: text("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    name: text("name").notNull(),
    model: text("model").notNull(),
    status: text("status", { enum: agentStatusValues }).notNull(),
    config: text("config"),
    createdAtMs: integer("created_at_ms").notNull()
  },
  (table) => ({
    workspaceCreatedIdx: index("agents_workspace_created_idx").on(table.workspaceId, table.createdAtMs),
    workspaceStatusIdx: index("agents_workspace_status_idx").on(table.workspaceId, table.status)
  })
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    agentId: text("agent_id").references(() => agents.id),
    channel: text("channel").notNull(),
    status: text("status", { enum: sessionStatusValues }).notNull(),
    createdAtMs: integer("created_at_ms").notNull(),
    lastActiveAtMs: integer("last_active_at_ms").notNull()
  },
  (table) => ({
    workspaceCreatedIdx: index("sessions_workspace_created_idx").on(table.workspaceId, table.createdAtMs),
    workspaceLastActiveIdx: index("sessions_workspace_last_active_idx").on(
      table.workspaceId,
      table.lastActiveAtMs
    )
  })
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    traceId: text("trace_id").notNull(),
    userId: text("user_id").references(() => users.id),
    workspaceId: text("workspace_id").references(() => workspaces.id),
    agentId: text("agent_id").references(() => agents.id),
    action: text("action").notNull(),
    status: text("status", { enum: auditStatusValues }).notNull(),
    tool: text("tool"),
    input: text("input"),
    output: text("output"),
    modelTokens: integer("model_tokens"),
    cost: real("cost"),
    latencyMs: integer("latency_ms"),
    createdAtMs: integer("created_at_ms").notNull()
  },
  (table) => ({
    workspaceCreatedIdx: index("audit_logs_workspace_created_idx").on(
      table.workspaceId,
      table.createdAtMs
    )
  })
);

export const approvals = sqliteTable(
  "approvals",
  {
    id: text("id").primaryKey(),
    traceId: text("trace_id").notNull(),
    userId: text("user_id").notNull().references(() => users.id),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    agentId: text("agent_id").references(() => agents.id),
    action: text("action").notNull(),
    reason: text("reason").notNull(),
    plan: text("plan").notNull(),
    status: text("status", { enum: approvalStatusValues }).notNull().default("pending"),
    decidedBy: text("decided_by"),
    decidedAtMs: integer("decided_at_ms"),
    expiresAtMs: integer("expires_at_ms").notNull(),
    createdAtMs: integer("created_at_ms").notNull()
  },
  (table) => ({
    workspaceStatusCreatedIdx: index("approvals_workspace_status_created_idx").on(
      table.workspaceId,
      table.status,
      table.createdAtMs
    )
  })
);

export const policyRules = sqliteTable("policy_rules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  rule: text("rule").notNull(),
  priority: integer("priority").notNull().default(100),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAtMs: integer("created_at_ms").notNull()
});
