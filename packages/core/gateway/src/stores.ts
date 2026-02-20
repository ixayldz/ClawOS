/**
 * Store factory — creates InMemory or PostgreSQL store instances
 * based on the application config. Centralises the dual-backend
 * pattern that was previously duplicated in app.ts.
 */

import {
    FileMemoryStore,
    InMemorySemanticStore,
    PostgresMemoryStore,
    PostgresSemanticStore,
    SemanticMemoryManager,
    MemoryManager
} from "@clawos/memory";
import type { MemoryStore, SemanticStore } from "@clawos/memory";
import {
    InMemoryCheckpointStore,
    InMemoryDeadLetterQueue,
    InMemoryWal,
    PostgresCheckpointStore,
    PostgresDeadLetterQueue,
    PostgresWalStore,
    RecoveryService
} from "@clawos/recovery";

import {
    type ApprovalStore,
    InMemoryApprovalStore,
    PostgresApprovalStore
} from "./approval/store.js";
import {
    type AgentStore,
    InMemoryAgentStore,
    PostgresAgentStore
} from "./agents/store.js";
import { InMemoryAuditRetentionPolicyStore } from "./audit/retention-store.js";
import { InMemoryChannelHealthStore } from "./channel-health/store.js";
import { InMemoryEdgeNodeStore } from "./edge/store.js";
import { InMemoryEdgeOtaStore } from "./edge/ota-store.js";
import { InMemoryGraphMemoryStore } from "./graph-memory/store.js";
import { InMemoryMarketplaceStore } from "./marketplace/store.js";
import { InMemoryLdapStore } from "./identity/ldap/store.js";
import { InMemoryMfaStore } from "./identity/mfa/store.js";
import { InMemorySamlStore } from "./identity/saml/store.js";
import { InMemoryScimStore } from "./identity/scim/store.js";
import { InMemoryOTelStore } from "./observability/otel/store.js";
import { InMemorySiemStore } from "./observability/siem/store.js";
import {
    type PolicyRuleStore,
    InMemoryPolicyRuleStore,
    PostgresPolicyRuleStore
} from "./policy/store.js";
import { InMemoryDlpRuleStore } from "./security/dlp/store.js";
import { InMemorySessionStore } from "./session/store.js";
import {
    type ChannelSettingsStore,
    InMemoryChannelSettingsStore,
    PostgresChannelSettingsStore
} from "./settings/store.js";
import { InMemoryWorkflowDebugStore } from "./workflow/debug-store.js";
import {
    type WorkspaceStore,
    InMemoryWorkspaceStore,
    PostgresWorkspaceStore
} from "./workspaces/store.js";
import type { AppConfig } from "./types.js";

export interface AppStores {
    memoryStore: MemoryStore;
    semanticStore: SemanticStore;
    memoryManager: MemoryManager;
    semanticMemoryManager: SemanticMemoryManager;
    approvalStore: ApprovalStore;
    agentStore: AgentStore;
    policyRuleStore: PolicyRuleStore;
    dlpRuleStore: InMemoryDlpRuleStore;
    settingsStore: ChannelSettingsStore;
    workspaceStore: WorkspaceStore;
    channelHealthStore: InMemoryChannelHealthStore;
    edgeNodeStore: InMemoryEdgeNodeStore;
    edgeOtaStore: InMemoryEdgeOtaStore;
    graphMemoryStore: InMemoryGraphMemoryStore;
    marketplaceStore: InMemoryMarketplaceStore;
    workflowDebugStore: InMemoryWorkflowDebugStore;
    auditRetentionPolicyStore: InMemoryAuditRetentionPolicyStore;
    siemStore: InMemorySiemStore;
    otelStore: InMemoryOTelStore;
    samlStore: InMemorySamlStore;
    scimStore: InMemoryScimStore;
    ldapStore: InMemoryLdapStore;
    mfaStore: InMemoryMfaStore;
    sessionStore: InMemorySessionStore;
    recoveryService: RecoveryService;
    closers: Array<() => Promise<void>>;
}

export async function buildStores(config: AppConfig): Promise<AppStores> {
    const closers: Array<() => Promise<void>> = [];

    // --- Memory ---
    let memoryStore: MemoryStore = new FileMemoryStore(config.memoryDataDir);
    let semanticStore: SemanticStore = new InMemorySemanticStore();

    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pgMem = new PostgresMemoryStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        memoryStore = pgMem;
        closers.push(() => pgMem.close());

        const pgSem = new PostgresSemanticStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        semanticStore = pgSem;
        closers.push(() => pgSem.close());
    }

    const memoryManager = new MemoryManager(memoryStore, {
        maxEntriesPerSession: config.memoryMaxEntries,
        maxCharsPerSession: config.memoryMaxChars,
        maxSummaryChars: config.memoryMaxSummaryChars
    });
    const semanticMemoryManager = new SemanticMemoryManager(semanticStore, {
        defaultTopK: 5,
        ragMaxChars: 1800
    });

    // --- Approval ---
    let approvalStore: ApprovalStore = new InMemoryApprovalStore();
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pg = new PostgresApprovalStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        approvalStore = pg;
        closers.push(() => pg.close());
    }

    // --- Policy Rules ---
    let policyRuleStore: PolicyRuleStore = new InMemoryPolicyRuleStore();
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pg = new PostgresPolicyRuleStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        policyRuleStore = pg;
        closers.push(() => pg.close());
    }

    // --- Agents ---
    let agentStore: AgentStore = new InMemoryAgentStore();
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pg = new PostgresAgentStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        agentStore = pg;
        closers.push(() => pg.close());
    }

    // --- Workspaces ---
    let workspaceStore: WorkspaceStore = new InMemoryWorkspaceStore();
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pg = new PostgresWorkspaceStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        workspaceStore = pg;
        closers.push(() => pg.close());
    }

    // --- Channel Settings ---
    let settingsStore: ChannelSettingsStore = new InMemoryChannelSettingsStore();
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const pg = new PostgresChannelSettingsStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        settingsStore = pg;
        closers.push(() => pg.close());
    }

    // --- Recovery ---
    let recoveryService = new RecoveryService(
        new InMemoryWal(),
        new InMemoryCheckpointStore(),
        new InMemoryDeadLetterQueue()
    );
    if (config.dbDialect === "postgresql" && config.databaseUrl) {
        const walStore = new PostgresWalStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        const checkpointStore = new PostgresCheckpointStore({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        const dlq = new PostgresDeadLetterQueue({
            connectionString: config.databaseUrl,
            maxConnections: 2
        });
        recoveryService = new RecoveryService(walStore, checkpointStore, dlq);
        closers.push(() => recoveryService.close());
    }

    return {
        memoryStore,
        semanticStore,
        memoryManager,
        semanticMemoryManager,
        approvalStore,
        agentStore,
        policyRuleStore,
        dlpRuleStore: new InMemoryDlpRuleStore(),
        settingsStore,
        workspaceStore,
        channelHealthStore: new InMemoryChannelHealthStore(),
        edgeNodeStore: new InMemoryEdgeNodeStore(),
        edgeOtaStore: new InMemoryEdgeOtaStore(),
        graphMemoryStore: new InMemoryGraphMemoryStore(),
        marketplaceStore: new InMemoryMarketplaceStore(),
        workflowDebugStore: new InMemoryWorkflowDebugStore(),
        auditRetentionPolicyStore: new InMemoryAuditRetentionPolicyStore(),
        siemStore: new InMemorySiemStore(),
        otelStore: new InMemoryOTelStore(),
        samlStore: new InMemorySamlStore({ publicUrl: config.publicUrl }),
        scimStore: new InMemoryScimStore(),
        ldapStore: new InMemoryLdapStore(),
        mfaStore: new InMemoryMfaStore(),
        sessionStore: new InMemorySessionStore(),
        recoveryService,
        closers
    };
}
