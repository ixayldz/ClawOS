CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"created_at_ms" integer NOT NULL,
	"updated_at_ms" integer NOT NULL
);
--> statement-breakpoint
INSERT INTO "workspaces" ("id", "name", "created_at_ms", "updated_at_ms")
VALUES ('legacy-default-workspace', 'Legacy Default Workspace', 0, 0)
ON CONFLICT ("id") DO NOTHING;
--> statement-breakpoint
CREATE TABLE "workspace_members" (
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at_ms" integer NOT NULL,
	"updated_at_ms" integer NOT NULL,
	PRIMARY KEY("workspace_id", "user_id")
);
--> statement-breakpoint
CREATE TABLE "workspace_invites" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"status" text NOT NULL,
	"created_at_ms" integer NOT NULL,
	"expires_at_ms" integer NOT NULL,
	"accepted_at_ms" integer,
	"accepted_by_user_id" text
);
--> statement-breakpoint
CREATE TABLE "workspace_agent_configs" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"config" text NOT NULL,
	"updated_at_ms" integer NOT NULL,
	"updated_by_user_id" text
);
--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "workspace_id" text NOT NULL DEFAULT 'legacy-default-workspace';
--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "workspace_id" text NOT NULL DEFAULT 'legacy-default-workspace';
--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "workspace_id" text NOT NULL DEFAULT 'legacy-default-workspace';
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN "workspace_id" text;
--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_accepted_by_user_id_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_agent_configs" ADD CONSTRAINT "workspace_agent_configs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "workspace_agent_configs" ADD CONSTRAINT "workspace_agent_configs_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "workspace_invites_workspace_status_created_idx" ON "workspace_invites" ("workspace_id", "status", "created_at_ms");
--> statement-breakpoint
CREATE INDEX "agents_workspace_created_idx" ON "agents" ("workspace_id", "created_at_ms");
--> statement-breakpoint
CREATE INDEX "agents_workspace_status_idx" ON "agents" ("workspace_id", "status");
--> statement-breakpoint
CREATE INDEX "sessions_workspace_created_idx" ON "sessions" ("workspace_id", "created_at_ms");
--> statement-breakpoint
CREATE INDEX "sessions_workspace_last_active_idx" ON "sessions" ("workspace_id", "last_active_at_ms");
--> statement-breakpoint
CREATE INDEX "audit_logs_workspace_created_idx" ON "audit_logs" ("workspace_id", "created_at_ms");
--> statement-breakpoint
CREATE INDEX "approvals_workspace_status_created_idx" ON "approvals" ("workspace_id", "status", "created_at_ms");
