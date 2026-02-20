import { listMemory, searchSemanticMemory } from "../../lib/gateway-api";

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short"
});

type Channel = "webchat" | "slack" | "whatsapp" | "telegram" | "discord";

function formatTimestamp(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "-";
  }

  return dateTimeFormatter.format(new Date(ms));
}

function pickString(value: string | string[] | undefined, fallback = ""): string {
  if (typeof value === "string") {
    return value;
  }

  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }

  return fallback;
}

function parseChannel(value: string): Channel | undefined {
  if (
    value === "webchat" ||
    value === "slack" ||
    value === "whatsapp" ||
    value === "telegram" ||
    value === "discord"
  ) {
    return value;
  }

  return undefined;
}

export default async function MemoryExplorerPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const query = pickString(resolved.query).trim();
  const selectedChannel = parseChannel(pickString(resolved.channel));

  const [memory, semantic] = await Promise.all([
    listMemory({
      limit: 50
    }),
    query.length > 0
      ? searchSemanticMemory({
          query,
          ...(selectedChannel ? { channel: selectedChannel } : {}),
          topK: 8
        })
      : Promise.resolve(null)
  ]);

  return (
    <main className="container">
      <h1>Memory Explorer</h1>
      <p>Workspace-scoped session memory with channel isolation and overflow summaries.</p>

      <section className="card">
        <h2>Semantic Search (Cross-Channel)</h2>
        <form method="GET" className="form-inline">
          <input name="query" placeholder="Search semantic memory..." defaultValue={query} />
          <select name="channel" defaultValue={selectedChannel ?? ""}>
            <option value="">all channels</option>
            <option value="webchat">webchat</option>
            <option value="slack">slack</option>
            <option value="whatsapp">whatsapp</option>
            <option value="telegram">telegram</option>
            <option value="discord">discord</option>
          </select>
          <button type="submit">Search</button>
        </form>

        {semantic ? (
          <div className="semantic-results">
            <p>
              <strong>RAG Context</strong>
            </p>
            <pre className="code-block">{semantic.ragContext || "(empty)"}</pre>
            {semantic.memories.length === 0 ? (
              <p className="muted-text">No semantic matches.</p>
            ) : (
              <ul className="memory-entry-list">
                {semantic.memories.map((entry) => (
                  <li key={entry.id}>
                    <div className="memory-entry-heading">
                      <span className="memory-entry-role">{entry.channel ?? "shared"}</span>
                      <span>score: {typeof entry.score === "number" ? entry.score.toFixed(3) : "-"}</span>
                    </div>
                    <p>{entry.content}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="muted-text">Submit a query to search semantic memory across channels.</p>
        )}
      </section>

      <section className="card">
        {memory.sessions.length === 0 ? (
          <p className="muted-text">No memory sessions found for this workspace.</p>
        ) : (
          <div className="memory-grid">
            {memory.sessions.map((session) => (
              <article
                key={`${session.workspaceId}:${session.channel}:${session.userId}:${session.sessionId}`}
                className="memory-session"
              >
                <header className="memory-session-header">
                  <h2>{session.sessionId}</h2>
                  <p className="memory-meta">
                    <span>{session.channel}</span>
                    <span>{session.workspaceId}</span>
                    <span>{session.userId}</span>
                    <span>{formatTimestamp(session.updatedAtMs)}</span>
                  </p>
                </header>

                {session.summary ? (
                  <p className="memory-summary">{session.summary}</p>
                ) : (
                  <p className="muted-text">No summary for this session yet.</p>
                )}

                {session.entries.length === 0 ? (
                  <p className="muted-text">No entries.</p>
                ) : (
                  <ul className="memory-entry-list">
                    {session.entries.slice(-8).map((entry) => (
                      <li key={entry.id}>
                        <div className="memory-entry-heading">
                          <span className="memory-entry-role">{entry.role}</span>
                          <time dateTime={new Date(entry.createdAtMs).toISOString()}>
                            {formatTimestamp(entry.createdAtMs)}
                          </time>
                        </div>
                        <p>{entry.content}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
