import { expect, test, type APIRequestContext } from "@playwright/test";

import { createJwt } from "./helpers/auth";

interface MessageAcceptedPayload {
  traceId: string;
  status: "processing" | "pending_approval";
  approvalId?: string;
}

interface ApprovalRecord {
  id: string;
  status: "pending" | "approved" | "rejected" | "expired";
  traceId: string;
}

interface AuditRecord {
  traceId: string;
  status: "success" | "pending" | "denied" | "error" | "timeout";
}

const jwtSecret = process.env.JWT_SECRET ?? "playwright-jwt-secret";
const csrfSecret = process.env.CSRF_SECRET ?? "playwright-csrf-secret";
const authToken = createJwt(jwtSecret, {
  sub: "e2e-user",
  role: "operator",
  ttlSeconds: 60 * 60
});

function authHeaders(withCsrf = false): Record<string, string> {
  return {
    authorization: `Bearer ${authToken}`,
    ...(withCsrf ? { "x-csrf-token": csrfSecret } : {})
  };
}

async function postMessage(request: APIRequestContext, content: string): Promise<MessageAcceptedPayload> {
  const response = await request.post("/api/v1/messages", {
    headers: authHeaders(true),
    data: {
      channel: "webchat",
      content
    }
  });

  expect(response.ok()).toBeTruthy();
  return (await response.json()) as MessageAcceptedPayload;
}

async function listApprovals(
  request: APIRequestContext,
  status: "pending" | "approved" | "rejected" | "expired"
): Promise<ApprovalRecord[]> {
  const response = await request.get(`/api/v1/approvals?status=${status}&limit=100`, {
    headers: authHeaders()
  });
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { approvals: ApprovalRecord[] };
  return payload.approvals;
}

async function listAudit(request: APIRequestContext, traceId: string): Promise<AuditRecord[]> {
  const response = await request.get(`/api/v1/audit?traceId=${encodeURIComponent(traceId)}&limit=20`, {
    headers: authHeaders()
  });
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as { records: AuditRecord[] };
  return payload.records;
}

test("T1 message -> action -> receipt is stored in audit", async ({ request }) => {
  const payload = await postMessage(request, "Fetch latest release notes and summarize");
  expect(payload.status).toBe("processing");

  const records = await listAudit(request, payload.traceId);
  const hasSuccessReceipt = records.some(
    (record) => record.traceId === payload.traceId && record.status === "success"
  );
  expect(hasSuccessReceipt).toBeTruthy();
});

test("T2 critical action -> approval -> approve", async ({ request }) => {
  const payload = await postMessage(request, "Delete the obsolete temp file");
  expect(payload.status).toBe("pending_approval");
  expect(payload.approvalId).toBeTruthy();

  const approvalId = payload.approvalId!;
  const pendingApprovals = await listApprovals(request, "pending");
  expect(pendingApprovals.some((approval) => approval.id === approvalId)).toBeTruthy();

  const decisionResponse = await request.post(`/api/v1/approvals/${encodeURIComponent(approvalId)}`, {
    headers: authHeaders(true),
    data: {
      decision: "approved"
    }
  });
  expect(decisionResponse.ok()).toBeTruthy();
  const decisionPayload = (await decisionResponse.json()) as ApprovalRecord;
  expect(decisionPayload.status).toBe("approved");

  const approvedApprovals = await listApprovals(request, "approved");
  expect(approvedApprovals.some((approval) => approval.id === approvalId)).toBeTruthy();
});

test("T3 critical action -> approval -> reject", async ({ request }) => {
  const payload = await postMessage(request, "Delete the archived draft report");
  expect(payload.status).toBe("pending_approval");
  expect(payload.approvalId).toBeTruthy();

  const approvalId = payload.approvalId!;
  const decisionResponse = await request.post(`/api/v1/approvals/${encodeURIComponent(approvalId)}`, {
    headers: authHeaders(true),
    data: {
      decision: "rejected"
    }
  });
  expect(decisionResponse.ok()).toBeTruthy();
  const decisionPayload = (await decisionResponse.json()) as ApprovalRecord;
  expect(decisionPayload.status).toBe("rejected");

  const rejectedApprovals = await listApprovals(request, "rejected");
  expect(rejectedApprovals.some((approval) => approval.id === approvalId)).toBeTruthy();

  const records = await listAudit(request, payload.traceId);
  const hasUnexpectedSuccess = records.some(
    (record) => record.traceId === payload.traceId && record.status === "success"
  );
  expect(hasUnexpectedSuccess).toBeFalsy();
});

test("T4 approval timeout -> auto expires", async ({ request }) => {
  test.setTimeout(95_000);

  const payload = await postMessage(request, "Delete the stale cache snapshot");
  expect(payload.status).toBe("pending_approval");
  expect(payload.approvalId).toBeTruthy();

  const approvalId = payload.approvalId!;
  await expect
    .poll(
      async () => {
        const expiredApprovals = await listApprovals(request, "expired");
        return expiredApprovals.some((approval) => approval.id === approvalId);
      },
      {
        timeout: 80_000,
        intervals: [1000, 2000, 5000]
      }
    )
    .toBeTruthy();

  const lateDecision = await request.post(`/api/v1/approvals/${encodeURIComponent(approvalId)}`, {
    headers: authHeaders(true),
    data: {
      decision: "approved"
    }
  });
  expect(lateDecision.ok()).toBeTruthy();
  const lateDecisionPayload = (await lateDecision.json()) as ApprovalRecord;
  expect(lateDecisionPayload.status).toBe("expired");
});
