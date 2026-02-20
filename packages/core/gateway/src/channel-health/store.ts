import type {
  Channel,
  ChannelHealthRecord,
  ChannelHealthResponse,
  ChannelHealthStatus
} from "@clawos/shared-types";
import type { AuditStatus } from "@clawos/shared-types";

interface ChannelStats {
  messageCount: number;
  errorCount: number;
  totalLatencyMs: number;
  updatedAtMs: number;
  detail?: string;
}

export class InMemoryChannelHealthStore {
  private readonly stats = new Map<Channel, ChannelStats>();

  record(input: {
    channel: Channel;
    status: AuditStatus;
    latencyMs?: number;
    detail?: string;
  }): ChannelStats {
    const current = this.stats.get(input.channel) ?? {
      messageCount: 0,
      errorCount: 0,
      totalLatencyMs: 0,
      updatedAtMs: 0
    };

    const hasLatency = typeof input.latencyMs === "number" && Number.isFinite(input.latencyMs);
    current.messageCount += 1;
    current.errorCount += input.status === "error" || input.status === "timeout" ? 1 : 0;
    current.totalLatencyMs += hasLatency ? input.latencyMs ?? 0 : 0;
    current.updatedAtMs = Date.now();
    if (input.detail) {
      current.detail = input.detail;
    }

    this.stats.set(input.channel, current);
    return { ...current };
  }

  list(input: {
    channels: Array<{
      channel: Channel;
      enabled: boolean;
    }>;
  }): ChannelHealthResponse {
    return {
      channels: input.channels.map((item) => this.toRecord(item.channel, item.enabled))
    };
  }

  private toRecord(channel: Channel, enabled: boolean): ChannelHealthRecord {
    const stat = this.stats.get(channel);
    const messageCount = stat?.messageCount ?? 0;
    const errorCount = stat?.errorCount ?? 0;
    const errorRate = messageCount > 0 ? errorCount / messageCount : 0;
    const averageLatencyMs =
      messageCount > 0 ? Math.round((stat?.totalLatencyMs ?? 0) / messageCount) : 0;
    const status: ChannelHealthStatus = !enabled
      ? "down"
      : errorRate >= 0.5
        ? "down"
        : errorRate >= 0.2
          ? "degraded"
          : "healthy";

    return {
      channel,
      status,
      enabled,
      messageCount,
      errorCount,
      errorRate: Number(errorRate.toFixed(3)),
      averageLatencyMs,
      updatedAtMs: stat?.updatedAtMs ?? 0,
      ...(stat?.detail ? { detail: stat.detail } : {})
    };
  }
}
