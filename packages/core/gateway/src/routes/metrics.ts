import type { AuditLogger } from "@clawos/audit";
import type { AuditStatus, MetricsStatusResponse } from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";

function countByStatus(statuses: AuditStatus[], wanted: AuditStatus): number {
  return statuses.filter((status) => status === wanted).length;
}

function buildMetricsSnapshot(auditLogger: AuditLogger): MetricsStatusResponse {
  const generatedAtMs = Date.now();
  const cpuUsage = process.cpuUsage();
  const memoryUsage = process.memoryUsage();
  const records = auditLogger.list();
  const statuses = records.map((record) => record.status);

  return {
    generatedAtMs,
    processUptimeSeconds: process.uptime(),
    processResidentMemoryBytes: memoryUsage.rss,
    processHeapUsedBytes: memoryUsage.heapUsed,
    processCpuUserSeconds: cpuUsage.user / 1_000_000,
    processCpuSystemSeconds: cpuUsage.system / 1_000_000,
    auditTotal: statuses.length,
    auditSuccess: countByStatus(statuses, "success"),
    auditDenied: countByStatus(statuses, "denied"),
    auditError: countByStatus(statuses, "error"),
    auditTimeout: countByStatus(statuses, "timeout"),
    auditPending: countByStatus(statuses, "pending")
  };
}

function toPrometheus(snapshot: MetricsStatusResponse): string {
  const lines: string[] = [
    "# HELP clawos_process_uptime_seconds Node.js process uptime in seconds",
    "# TYPE clawos_process_uptime_seconds gauge",
    `clawos_process_uptime_seconds ${snapshot.processUptimeSeconds.toFixed(3)}`,
    "# HELP clawos_process_resident_memory_bytes Resident set size in bytes",
    "# TYPE clawos_process_resident_memory_bytes gauge",
    `clawos_process_resident_memory_bytes ${snapshot.processResidentMemoryBytes}`,
    "# HELP clawos_process_heap_used_bytes Heap used in bytes",
    "# TYPE clawos_process_heap_used_bytes gauge",
    `clawos_process_heap_used_bytes ${snapshot.processHeapUsedBytes}`,
    "# HELP clawos_process_cpu_user_seconds_total User CPU seconds",
    "# TYPE clawos_process_cpu_user_seconds_total counter",
    `clawos_process_cpu_user_seconds_total ${snapshot.processCpuUserSeconds.toFixed(6)}`,
    "# HELP clawos_process_cpu_system_seconds_total System CPU seconds",
    "# TYPE clawos_process_cpu_system_seconds_total counter",
    `clawos_process_cpu_system_seconds_total ${snapshot.processCpuSystemSeconds.toFixed(6)}`,
    "# HELP clawos_audit_records_total Total audit records grouped by status",
    "# TYPE clawos_audit_records_total gauge",
    `clawos_audit_records_total{status="all"} ${snapshot.auditTotal}`,
    `clawos_audit_records_total{status="success"} ${snapshot.auditSuccess}`,
    `clawos_audit_records_total{status="denied"} ${snapshot.auditDenied}`,
    `clawos_audit_records_total{status="error"} ${snapshot.auditError}`,
    `clawos_audit_records_total{status="timeout"} ${snapshot.auditTimeout}`,
    `clawos_audit_records_total{status="pending"} ${snapshot.auditPending}`,
    "# HELP clawos_metrics_generated_at_ms Metrics generation timestamp in milliseconds",
    "# TYPE clawos_metrics_generated_at_ms gauge",
    `clawos_metrics_generated_at_ms ${snapshot.generatedAtMs}`
  ];

  return `${lines.join("\n")}\n`;
}

export function registerMetricsRoutes(
  app: FastifyInstance,
  auditLogger: AuditLogger,
  internalToken?: string
): void {
  app.get(
    "/metrics",
    {
      config: {
        auth: false,
        csrf: false,
        rateLimit: false
      }
    },
    async (request, reply) => {
      if (!internalToken) {
        return reply.code(503).send({
          error: "metrics_disabled",
          message: "METRICS_INTERNAL_TOKEN is not configured"
        });
      }

      const headerToken = request.headers["x-internal-token"];
      const provided =
        typeof headerToken === "string"
          ? headerToken
          : Array.isArray(headerToken)
            ? headerToken[0]
            : undefined;

      if (provided !== internalToken) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Invalid internal metrics token"
        });
      }

      const snapshot = buildMetricsSnapshot(auditLogger);
      return reply
        .header("content-type", "text/plain; version=0.0.4")
        .send(toPrometheus(snapshot));
    }
  );
}
