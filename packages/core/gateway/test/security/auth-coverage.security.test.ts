import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp } from "../helpers/test-app.js";

interface RouteCase {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  payload?: unknown;
  csrf?: boolean;
}

describe("api authentication coverage", () => {
  let app: Awaited<ReturnType<typeof createTestApp>>["app"];
  let csrfSecret: string;

  beforeAll(async () => {
    const setup = await createTestApp();
    app = setup.app;
    csrfSecret = setup.config.csrfSecret;
  });

  afterAll(async () => {
    await app.close();
  });

  const protectedRoutes: RouteCase[] = [
    {
      method: "POST",
      url: "/api/v1/messages",
      csrf: true,
      payload: {
        channel: "webchat",
        content: "hello"
      }
    },
    {
      method: "POST",
      url: "/api/v1/agent/execute",
      csrf: true,
      payload: {
        channel: "webchat",
        content: "hello"
      }
    },
    {
      method: "GET",
      url: "/api/v1/agents"
    },
    {
      method: "POST",
      url: "/api/v1/agents",
      csrf: true,
      payload: {
        name: "NoAuth",
        model: "openai/gpt-4o-mini"
      }
    },
    {
      method: "PATCH",
      url: "/api/v1/agents/unknown",
      csrf: true,
      payload: {
        status: "paused"
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/agents/unknown",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/approvals"
    },
    {
      method: "POST",
      url: "/api/v1/approvals/unknown",
      csrf: true,
      payload: {
        decision: "approved"
      }
    },
    {
      method: "GET",
      url: "/api/v1/audit"
    },
    {
      method: "GET",
      url: "/api/v1/audit/export"
    },
    {
      method: "GET",
      url: "/api/v1/audit/retention"
    },
    {
      method: "PUT",
      url: "/api/v1/audit/retention",
      csrf: true,
      payload: {
        mode: "limited",
        retentionDays: 30
      }
    },
    {
      method: "GET",
      url: "/api/v1/recovery/status"
    },
    {
      method: "POST",
      url: "/api/v1/recovery/replay/unknown",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/settings/channels"
    },
    {
      method: "PUT",
      url: "/api/v1/settings/channels/slack",
      csrf: true,
      payload: {
        enabled: false
      }
    },
    {
      method: "GET",
      url: "/api/v1/settings/general"
    },
    {
      method: "GET",
      url: "/api/v1/channels/health"
    },
    {
      method: "GET",
      url: "/api/v1/cost/summary"
    },
    {
      method: "GET",
      url: "/api/v1/policy/rules"
    },
    {
      method: "POST",
      url: "/api/v1/policy/rules",
      csrf: true,
      payload: {
        name: "deny-delete",
        action: "deny",
        reason: "no delete",
        match: {
          toolNameContains: "delete"
        }
      }
    },
    {
      method: "PUT",
      url: "/api/v1/policy/rules/rule-1",
      csrf: true,
      payload: {
        name: "require-approval-write",
        action: "require_approval",
        reason: "approval required",
        match: {
          toolNameContains: "write"
        }
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/policy/rules/rule-1",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/security/dlp/rules"
    },
    {
      method: "POST",
      url: "/api/v1/security/dlp/rules",
      csrf: true,
      payload: {
        name: "mask-email",
        action: "mask",
        pattern: "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+",
        replaceWith: "[EMAIL]"
      }
    },
    {
      method: "PUT",
      url: "/api/v1/security/dlp/rules/rule-1",
      csrf: true,
      payload: {
        name: "deny-ssn",
        action: "deny",
        pattern: "\\b\\d{3}-\\d{2}-\\d{4}\\b"
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/security/dlp/rules/rule-1",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/observability/siem"
    },
    {
      method: "PUT",
      url: "/api/v1/observability/siem",
      csrf: true,
      payload: {
        enabled: true,
        provider: "datadog",
        endpoint: "https://siem.example.com/events"
      }
    },
    {
      method: "GET",
      url: "/api/v1/observability/otel"
    },
    {
      method: "PUT",
      url: "/api/v1/observability/otel",
      csrf: true,
      payload: {
        enabled: true,
        endpoint: "https://otel.example.com/v1/traces",
        sampleRate: 0.5
      }
    },
    {
      method: "POST",
      url: "/api/v1/workflows/validate",
      csrf: true,
      payload: {
        format: "yaml",
        source: "name: sample\nversion: v1\nsteps:\n  - id: step1\n    tool: notes.echo"
      }
    },
    {
      method: "GET",
      url: "/api/v1/memory"
    },
    {
      method: "GET",
      url: "/api/v1/memory/semantic/search?query=test"
    },
    {
      method: "POST",
      url: "/api/v1/memory/semantic",
      csrf: true,
      payload: {
        content: "remember this semantic note"
      }
    },
    {
      method: "GET",
      url: "/api/v1/workspaces"
    },
    {
      method: "POST",
      url: "/api/v1/workspaces",
      csrf: true,
      payload: {
        name: "NoAuth Workspace"
      }
    },
    {
      method: "GET",
      url: "/api/v1/workspaces/workspace-1/members"
    },
    {
      method: "POST",
      url: "/api/v1/workspaces/workspace-1/invites",
      csrf: true,
      payload: {
        email: "member@example.com",
        role: "viewer"
      }
    },
    {
      method: "PATCH",
      url: "/api/v1/workspaces/workspace-1/members/user-1",
      csrf: true,
      payload: {
        role: "admin"
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/workspaces/workspace-1/members/user-1",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/workspaces/workspace-1/agent-config"
    },
    {
      method: "PUT",
      url: "/api/v1/workspaces/workspace-1/agent-config",
      csrf: true,
      payload: {
        config: {}
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/memory?channel=webchat",
      csrf: true
    },
    {
      method: "PUT",
      url: "/api/v1/settings/general",
      csrf: true,
      payload: {
        maintenanceMode: true
      }
    },
    {
      method: "GET",
      url: "/api/v1/identity/saml"
    },
    {
      method: "PUT",
      url: "/api/v1/identity/saml",
      csrf: true,
      payload: {
        enabled: true
      }
    },
    {
      method: "GET",
      url: "/api/v1/identity/scim/tokens"
    },
    {
      method: "POST",
      url: "/api/v1/identity/scim/tokens",
      csrf: true,
      payload: {
        name: "scim-token"
      }
    },
    {
      method: "DELETE",
      url: "/api/v1/identity/scim/tokens/token-1",
      csrf: true
    },
    {
      method: "GET",
      url: "/api/v1/identity/scim/mappings"
    },
    {
      method: "PUT",
      url: "/api/v1/identity/scim/mappings",
      csrf: true,
      payload: {
        externalGroup: "ops",
        role: "admin",
        workspaceId: "default-user-test"
      }
    },
    {
      method: "GET",
      url: "/api/v1/identity/ldap"
    },
    {
      method: "PUT",
      url: "/api/v1/identity/ldap",
      csrf: true,
      payload: {
        enabled: true,
        host: "ldap.example.com"
      }
    },
    {
      method: "POST",
      url: "/api/v1/identity/ldap/sync",
      csrf: true,
      payload: {
        dryRun: true
      }
    },
    {
      method: "GET",
      url: "/api/v1/identity/mfa/policy"
    },
    {
      method: "PUT",
      url: "/api/v1/identity/mfa/policy",
      csrf: true,
      payload: {
        enabled: true
      }
    },
    {
      method: "POST",
      url: "/api/v1/identity/mfa/enroll",
      csrf: true,
      payload: {}
    },
    {
      method: "POST",
      url: "/api/v1/identity/mfa/enroll/verify",
      csrf: true,
      payload: {
        enrollmentId: "mfaenr_1",
        code: "123456"
      }
    },
    {
      method: "POST",
      url: "/api/v1/identity/mfa/challenge",
      csrf: true,
      payload: {
        intent: "POST /agents"
      }
    },
    {
      method: "POST",
      url: "/api/v1/identity/mfa/verify",
      csrf: true,
      payload: {
        challengeId: "mfachl_1",
        code: "123456"
      }
    },
    {
      method: "GET",
      url: "/api/v1/edge/nodes"
    },
    {
      method: "POST",
      url: "/api/v1/edge/nodes/register",
      csrf: true,
      payload: {
        name: "edge-node-1",
        platform: "linux",
        arch: "x64"
      }
    },
    {
      method: "POST",
      url: "/api/v1/edge/nodes/edge-node-1/heartbeat",
      csrf: true,
      payload: {
        version: "1.0.0"
      }
    },
    {
      method: "POST",
      url: "/api/v1/edge/nodes/edge-node-1/drain",
      csrf: true,
      payload: {
        reason: "maintenance"
      }
    },
    {
      method: "POST",
      url: "/api/v1/edge/ota/releases",
      csrf: true,
      payload: {
        channel: "stable",
        version: "1.0.1",
        artifactUrl: "https://cdn.example.com/edge-1.0.1.tgz",
        manifestSignature: "sig",
        checksum: "sha256:abc"
      }
    },
    {
      method: "GET",
      url: "/api/v1/edge/ota/manifest/stable"
    },
    {
      method: "POST",
      url: "/api/v1/edge/nodes/edge-node-1/ota/report",
      csrf: true,
      payload: {
        releaseId: "otar_1",
        status: "applied"
      }
    },
    {
      method: "GET",
      url: "/api/v1/edge/ota/reports"
    },
    {
      method: "POST",
      url: "/api/v1/memory/graph/ingest",
      csrf: true,
      payload: {
        content: "invoice policy references finance owner"
      }
    },
    {
      method: "GET",
      url: "/api/v1/memory/graph/search?query=invoice"
    },
    {
      method: "GET",
      url: "/api/v1/memory/graph/subgraph/entity-1"
    },
    {
      method: "POST",
      url: "/api/v1/voice/stt",
      csrf: true,
      payload: {
        text: "hello world"
      }
    },
    {
      method: "POST",
      url: "/api/v1/voice/tts",
      csrf: true,
      payload: {
        text: "hello world"
      }
    },
    {
      method: "POST",
      url: "/api/v1/talk-mode/vision/analyze",
      csrf: true,
      payload: {
        imageBase64: Buffer.from("fake-image", "utf8").toString("base64"),
        prompt: "invoice screenshot"
      }
    }
  ];

  for (const route of protectedRoutes) {
    it(`rejects missing auth for ${route.method} ${route.url}`, async () => {
      const response = await app.inject({
        method: route.method,
        url: route.url,
        headers: route.csrf
          ? {
              "x-csrf-token": csrfSecret
            }
          : undefined,
        payload: route.payload
      });

      expect(response.statusCode).toBe(401);
      const payload = response.json();
      expect(payload.error).toBe("unauthorized");
    });
  }
});
