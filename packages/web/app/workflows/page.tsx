import {
  abortWorkflowDebugSession,
  createWorkflowDebugSession,
  dryRunWorkflow,
  stepWorkflowDebugSession,
  visualizeWorkflow,
  validateWorkflow
} from "../../lib/gateway-api";
import type { WorkflowVisualizationGraph } from "@clawos/shared-types";

const sampleYaml = `name: invoice-workflow
version: v1
steps:
  - id: fetch
    tool: http.get
    input:
      url: https://api.example.internal/invoices
  - id: summarize
    tool: notes.echo
    when: steps.fetch.success == true`;

function toMermaidNodeId(stepId: string, index: number): string {
  const normalized = stepId.replace(/[^a-zA-Z0-9_]/g, "_");
  return normalized.length > 0 ? `s_${normalized}_${index}` : `s_step_${index}`;
}

function escapeMermaidLabel(value: string): string {
  return value.replace(/"/g, '\\"');
}

function renderWorkflowMermaid(graph: WorkflowVisualizationGraph): string {
  const lines = ["flowchart TD"];
  const nodeIds = new Map<string, string>();

  graph.nodes.forEach((node, index) => {
    const nodeId = toMermaidNodeId(node.stepId, index);
    nodeIds.set(node.stepId, nodeId);
    lines.push(`  ${nodeId}["${escapeMermaidLabel(`${node.stepId}\\n${node.tool}`)}"]`);
  });

  graph.edges.forEach((edge) => {
    const from = nodeIds.get(edge.fromStepId);
    const to = nodeIds.get(edge.toStepId);
    if (!from || !to) {
      return;
    }

    if (edge.type === "conditional") {
      lines.push(`  ${from} -- "${escapeMermaidLabel(edge.condition ?? "when")}" --> ${to}`);
      return;
    }

    lines.push(`  ${from} --> ${to}`);
  });

  return lines.join("\n");
}

function pickString(
  source: string | string[] | undefined,
  fallback: string
): string {
  if (typeof source === "string") {
    const value = source.trim();
    return value.length > 0 ? value : fallback;
  }
  if (Array.isArray(source)) {
    const first = source[0];
    if (typeof first === "string" && first.trim().length > 0) {
      return first;
    }
  }

  return fallback;
}

export default async function WorkflowsPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const format = pickString(resolved.format, "yaml") === "json" ? "json" : "yaml";
  const source = pickString(resolved.source, sampleYaml);
  const mode = pickString(resolved.mode, "validate");
  const breakpointsCsv = pickString(resolved.breakpoints, "");
  const sessionId = pickString(resolved.sessionId, "");

  const validationResult = await validateWorkflow({
    format,
    source
  });
  const visualizationResult =
    mode === "visualize"
      ? await visualizeWorkflow({
          format,
          source
        })
      : null;
  const dryRunResult =
    mode === "dryrun"
      ? await dryRunWorkflow({
          format,
          source
        })
      : null;
  const createdSession =
    mode === "debug-start"
      ? await createWorkflowDebugSession({
          format,
          source,
          ...(breakpointsCsv
            ? {
                breakpoints: breakpointsCsv
                  .split(",")
                  .map((entry) => entry.trim())
                  .filter((entry) => entry.length > 0)
              }
            : {})
        })
      : null;
  const steppedSession =
    mode === "debug-step" && sessionId ? await stepWorkflowDebugSession(sessionId) : null;
  const abortedSession =
    mode === "debug-abort" && sessionId ? await abortWorkflowDebugSession(sessionId) : null;
  const activeSession = steppedSession?.session ?? abortedSession?.session ?? createdSession?.session ?? null;
  const activeEvent = steppedSession?.event;

  return (
    <main className="container">
      <h1>Workflow DSL</h1>
      <p>Validate, dry-run, and debug versioned YAML/JSON workflow definitions.</p>

      <section className="card">
        <h2>Validate / Dry-Run / Debug</h2>
        <form method="GET" className="settings-form">
          <label>
            Mode
            <select name="mode" defaultValue={mode}>
              <option value="validate">validate</option>
              <option value="visualize">visualize</option>
              <option value="dryrun">dryrun</option>
              <option value="debug-start">debug-start</option>
            </select>
          </label>
          <label>
            Format
            <select name="format" defaultValue={format}>
              <option value="yaml">yaml</option>
              <option value="json">json</option>
            </select>
          </label>
          <label>
            Breakpoints (CSV, debug-start only)
            <input name="breakpoints" defaultValue={breakpointsCsv} placeholder="fetch,summarize" />
          </label>
          <label>
            Source
            <textarea
              name="source"
              defaultValue={source}
              rows={16}
              placeholder="Workflow definition"
            />
          </label>
          <button type="submit">Run workflow tooling</button>
        </form>
      </section>

      <section className="card">
        <h2>Validation Result</h2>
        {!validationResult ? (
          <p className="error-text">Workflow validation endpoint is unavailable.</p>
        ) : validationResult.valid ? (
          <>
            <p>Validation status: valid</p>
            <pre className="code-block">{JSON.stringify(validationResult.workflow, null, 2)}</pre>
          </>
        ) : (
          <>
            <p>Validation status: invalid</p>
            <ul className="settings-list">
              {(validationResult.issues ?? []).map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h2>Visualizer</h2>
        {!visualizationResult ? (
          <p className="muted-text">Run mode `visualize` to generate a workflow graph.</p>
        ) : visualizationResult.valid && visualizationResult.graph ? (
          <>
            <p>
              Nodes: <strong>{visualizationResult.graph.nodes.length}</strong> | Edges:{" "}
              <strong>{visualizationResult.graph.edges.length}</strong>
            </p>
            <pre className="code-block">{renderWorkflowMermaid(visualizationResult.graph)}</pre>
            <pre className="code-block">{JSON.stringify(visualizationResult.graph, null, 2)}</pre>
          </>
        ) : (
          <>
            <p>Visualization status: invalid</p>
            <ul className="settings-list">
              {(visualizationResult.issues ?? []).map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card">
        <h2>Dry-Run Result</h2>
        {!dryRunResult ? (
          <p className="muted-text">Run mode `dryrun` to simulate workflow steps.</p>
        ) : (
          <>
            <p>Status: {dryRunResult.valid ? "valid" : "invalid"}</p>
            {dryRunResult.issues && dryRunResult.issues.length > 0 ? (
              <ul className="settings-list">
                {dryRunResult.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            ) : null}
            <pre className="code-block">{JSON.stringify(dryRunResult.steps, null, 2)}</pre>
          </>
        )}
      </section>

      <section className="card">
        <h2>Debug Session</h2>
        {!activeSession ? (
          <p className="muted-text">Run mode `debug-start` to create a debug session.</p>
        ) : (
          <>
            <p>
              Session: <code>{activeSession.id}</code>
            </p>
            <p>
              Status: <strong>{activeSession.status}</strong> | Current Step Index:{" "}
              <strong>{activeSession.currentStepIndex}</strong>
            </p>
            {activeEvent ? (
              <pre className="code-block">{JSON.stringify(activeEvent, null, 2)}</pre>
            ) : null}
            <form method="GET" className="form-inline">
              <input type="hidden" name="mode" value="debug-step" />
              <input type="hidden" name="format" value={format} />
              <input type="hidden" name="source" value={source} />
              <input type="hidden" name="sessionId" value={activeSession.id} />
              <button type="submit">Step</button>
            </form>
            <form method="GET" className="form-inline">
              <input type="hidden" name="mode" value="debug-abort" />
              <input type="hidden" name="format" value={format} />
              <input type="hidden" name="source" value={source} />
              <input type="hidden" name="sessionId" value={activeSession.id} />
              <button type="submit" className="danger">
                Abort
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
