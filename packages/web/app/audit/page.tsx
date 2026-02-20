import { listAudit } from "../../lib/gateway-api";
import { RealtimeRefresh } from "../../components/realtime-refresh";
import { getGatewayTokenFromCookies, getGatewayWsBaseUrl } from "../../lib/gateway-auth";

interface AuditPageProps {
  searchParams?: Promise<{
    status?: string;
    action?: string;
    traceId?: string;
  }>;
}

export default async function AuditPage({ searchParams }: AuditPageProps) {
  const params = (await searchParams) ?? {};
  const auditQuery = {
    ...(params.status ? { status: params.status } : {}),
    ...(params.action ? { action: params.action } : {}),
    ...(params.traceId ? { traceId: params.traceId } : {}),
    limit: 100
  };
  const gatewayToken = await getGatewayTokenFromCookies();
  const wsBaseUrl = getGatewayWsBaseUrl();
  const { records } = await listAudit(auditQuery);
  const exportQuery = new URLSearchParams({
    ...(params.status ? { status: params.status } : {}),
    ...(params.action ? { action: params.action } : {}),
    ...(params.traceId ? { traceId: params.traceId } : {}),
    limit: "100"
  }).toString();

  return (
    <main className="container">
      <h1>Audit Explorer</h1>
      <p>Search and export immutable audit entries.</p>

      <section className="card">
        <form method="get" className="form-inline">
          <select name="status" defaultValue={params.status ?? ""}>
            <option value="">all statuses</option>
            <option value="success">success</option>
            <option value="pending">pending</option>
            <option value="denied">denied</option>
            <option value="error">error</option>
            <option value="timeout">timeout</option>
          </select>
          <input name="action" placeholder="Action" defaultValue={params.action ?? ""} />
          <input name="traceId" placeholder="Trace ID" defaultValue={params.traceId ?? ""} />
          <button type="submit">Filter</button>
          <a className="button-link" href={`/api/audit/export?${exportQuery}`}>
            Export JSONL
          </a>
        </form>
      </section>

      <section className="card">
        {records.length === 0 ? (
          <p>No audit records found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Status</th>
                  <th>Trace ID</th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.id}>
                    <td>{new Date(record.createdAtMs).toLocaleString()}</td>
                    <td>{record.action}</td>
                    <td>{record.status}</td>
                    <td>{record.traceId}</td>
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
