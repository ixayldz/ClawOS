import { listChannelHealth } from "../../lib/gateway-api";

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short"
});

function formatTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "-";
  }

  return dateTimeFormatter.format(new Date(ms));
}

export default async function ChannelsPage() {
  const health = await listChannelHealth();

  return (
    <main className="container">
      <h1>Channel Health</h1>
      <p>Live channel status, delivery error ratio, and latency baseline.</p>

      <section className="card">
        {health.length === 0 ? (
          <p className="muted-text">No channel health data available yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Enabled</th>
                  <th>Messages</th>
                  <th>Errors</th>
                  <th>Error Rate</th>
                  <th>Avg Latency</th>
                  <th>Updated</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {health.map((entry) => (
                  <tr key={entry.channel}>
                    <td>{entry.channel}</td>
                    <td>{entry.status}</td>
                    <td>{entry.enabled ? "yes" : "no"}</td>
                    <td>{entry.messageCount}</td>
                    <td>{entry.errorCount}</td>
                    <td>{(entry.errorRate * 100).toFixed(1)}%</td>
                    <td>{entry.averageLatencyMs}ms</td>
                    <td>{formatTimestamp(entry.updatedAtMs)}</td>
                    <td>{entry.detail ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
