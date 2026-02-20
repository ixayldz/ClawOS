import { revalidatePath } from "next/cache";

import { RealtimeRefresh } from "../../components/realtime-refresh";
import { getGatewayTokenFromCookies, getGatewayWsBaseUrl } from "../../lib/gateway-auth";
import { decideApproval, listApprovals } from "../../lib/gateway-api";

async function decideApprovalAction(formData: FormData): Promise<void> {
  "use server";

  const approvalId = String(formData.get("approvalId") ?? "");
  const decision = String(formData.get("decision") ?? "") as "approved" | "rejected";
  if (!approvalId || (decision !== "approved" && decision !== "rejected")) {
    return;
  }

  await decideApproval(approvalId, decision);
  revalidatePath("/approvals");
  revalidatePath("/");
}

export default async function ApprovalsPage() {
  const gatewayToken = await getGatewayTokenFromCookies();
  const { approvals } = await listApprovals("pending", 50);
  const wsBaseUrl = getGatewayWsBaseUrl();

  return (
    <main className="container">
      <h1>Approvals Inbox</h1>
      <p>Pending approvals requiring manual confirmation.</p>

      <section className="card">
        {approvals.length === 0 ? (
          <p>No pending approvals.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Reason</th>
                  <th>Trace ID</th>
                  <th>Controls</th>
                </tr>
              </thead>
              <tbody>
                {approvals.map((approval) => (
                  <tr key={approval.id}>
                    <td>{approval.action}</td>
                    <td>{approval.reason}</td>
                    <td>{approval.traceId}</td>
                    <td className="controls">
                      <form action={decideApprovalAction}>
                        <input type="hidden" name="approvalId" value={approval.id} />
                        <input type="hidden" name="decision" value="approved" />
                        <button type="submit">Approve</button>
                      </form>
                      <form action={decideApprovalAction}>
                        <input type="hidden" name="approvalId" value={approval.id} />
                        <input type="hidden" name="decision" value="rejected" />
                        <button type="submit" className="danger">
                          Reject
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {gatewayToken ? <RealtimeRefresh wsBaseUrl={wsBaseUrl} token={gatewayToken} /> : null}
    </main>
  );
}
