import { getCostSummary } from "../../lib/gateway-api";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium"
});

function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4
  }).format(value);
}

export default async function CostsPage() {
  const summary = await getCostSummary();

  if (!summary) {
    return (
      <main className="container">
        <h1>Cost Dashboard</h1>
        <p className="error-text">Gateway cost summary is unavailable.</p>
      </main>
    );
  }

  return (
    <main className="container">
      <h1>Cost Dashboard</h1>
      <p>Token usage, cost trend, and budget policy state.</p>

      <section className="card grid-cards">
        <article>
          <h2>Budget Limit</h2>
          <p className="metric">{formatCurrency(summary.budgetLimitUsd)}</p>
        </article>
        <article>
          <h2>Total Cost</h2>
          <p className="metric">{formatCurrency(summary.totalCostUsd)}</p>
        </article>
        <article>
          <h2>Token Count</h2>
          <p className="metric">{summary.totalTokens.toLocaleString("en-US")}</p>
        </article>
        <article>
          <h2>Request Count</h2>
          <p className="metric">{summary.requestCount.toLocaleString("en-US")}</p>
        </article>
        <article>
          <h2>Budget Usage</h2>
          <p className="metric">{summary.budgetUsagePercent.toFixed(2)}%</p>
        </article>
        <article>
          <h2>Policy Action</h2>
          <p className="metric">{summary.budgetAction}</p>
        </article>
      </section>

      <section className="card">
        <h2>Daily Timeline</h2>
        {summary.timeline.length === 0 ? (
          <p className="muted-text">No cost records in the configured window.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Requests</th>
                  <th>Tokens</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {summary.timeline.map((point) => (
                  <tr key={point.day}>
                    <td>{dateFormatter.format(new Date(point.day))}</td>
                    <td>{point.requestCount.toLocaleString("en-US")}</td>
                    <td>{point.totalTokens.toLocaleString("en-US")}</td>
                    <td>{formatCurrency(point.totalCost)}</td>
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
