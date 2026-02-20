import Link from "next/link";

import { RealtimeRefresh } from "../components/realtime-refresh";
import { getGatewayTokenFromCookies, getGatewayWsBaseUrl } from "../lib/gateway-auth";
import {
  getCostSummary,
  getGeneralSettings,
  getHealth,
  getRecoveryStatus,
  listAgents,
  listApprovals,
  listAudit,
  listChannelHealth
} from "../lib/gateway-api";

export default async function DashboardPage() {
  const [health, agents, approvals, audit, recovery, generalSettings, channelHealth, cost, gatewayToken] =
    await Promise.all([
      getHealth(),
      listAgents(20),
      listApprovals("pending", 20),
      listAudit({ limit: 20 }),
      getRecoveryStatus(),
      getGeneralSettings(),
      listChannelHealth(),
      getCostSummary(),
      getGatewayTokenFromCookies()
    ]);
  const wsBaseUrl = getGatewayWsBaseUrl();
  const degradedChannels = channelHealth.filter((entry) => entry.status !== "healthy").length;
  const isHealthy = health?.status === "ok";

  return (
    <>
      <div className="page-header animate-in">
        <div className="page-title">
          <span className="page-title-icon">📊</span>
          <h1>Dashboard</h1>
        </div>
        <p className="page-subtitle">Real-time operational overview of your ClawOS instance.</p>
      </div>

      {/* Health Banner */}
      <div className={`health-banner ${isHealthy ? "ok" : "error"} animate-in`} style={{ animationDelay: "0.05s" }}>
        <span className="health-banner-icon">{isHealthy ? "🟢" : "🔴"}</span>
        <div className="health-banner-content">
          <p className="health-banner-title">
            Gateway {isHealthy ? "Operational" : "Unreachable"}
          </p>
          <p className="health-banner-detail">
            {health ? (
              <>
                <span>Version: <strong>{health.version}</strong></span>
                <span>Uptime: <strong>{Math.floor((health.uptime ?? 0) / 60)}m</strong></span>
                <span>Status: <strong>{health.status}</strong></span>
              </>
            ) : (
              <span>Start <code>@clawos/gateway</code> to see live status.</span>
            )}
          </p>
        </div>
        {isHealthy && <span className="badge badge-success">Live</span>}
      </div>

      {/* Metric Cards */}
      <div className="grid-cards">
        <article className="metric-card animate-in" style={{ animationDelay: "0.1s" }}>
          <div className="metric-card-icon">🤖</div>
          <div className="metric-card-label">Active Agents</div>
          <div className="metric-card-value">{agents.agents.length}</div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.15s" }}>
          <div className="metric-card-icon">✅</div>
          <div className="metric-card-label">Pending Approvals</div>
          <div className={`metric-card-value ${approvals.approvals.length > 0 ? "degraded" : ""}`}>
            {approvals.approvals.length}
          </div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.2s" }}>
          <div className="metric-card-icon">📋</div>
          <div className="metric-card-label">Audit Events</div>
          <div className="metric-card-value">{audit.records.length}</div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.25s" }}>
          <div className="metric-card-icon">💚</div>
          <div className="metric-card-label">Recovery</div>
          <div className={`metric-card-value ${recovery?.healthy ? "healthy" : "danger"}`}>
            {recovery?.healthy ? "Healthy" : "Degraded"}
          </div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.3s" }}>
          <div className="metric-card-icon">🔧</div>
          <div className="metric-card-label">Maintenance</div>
          <div className={`metric-card-value ${generalSettings?.maintenanceMode ? "degraded" : ""}`}>
            {generalSettings?.maintenanceMode ? "Enabled" : "Disabled"}
          </div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.35s" }}>
          <div className="metric-card-icon">📡</div>
          <div className="metric-card-label">Channel Alerts</div>
          <div className={`metric-card-value ${degradedChannels > 0 ? "danger" : "healthy"}`}>
            {degradedChannels}
          </div>
        </article>

        <article className="metric-card animate-in" style={{ animationDelay: "0.4s" }}>
          <div className="metric-card-icon">💰</div>
          <div className="metric-card-label">Budget State</div>
          <div className="metric-card-value">{cost?.budgetAction ?? "N/A"}</div>
        </article>
      </div>

      {/* Quick Links */}
      <div className="quick-links animate-in" style={{ animationDelay: "0.45s" }}>
        <Link href="/agents" className="quick-link">
          <span className="quick-link-icon">🤖</span>
          Agent Manager
        </Link>
        <Link href="/approvals" className="quick-link">
          <span className="quick-link-icon">✅</span>
          Approvals Inbox
        </Link>
        <Link href="/audit" className="quick-link">
          <span className="quick-link-icon">📋</span>
          Audit Explorer
        </Link>
        <Link href="/policies" className="quick-link">
          <span className="quick-link-icon">🛡️</span>
          Policy Editor
        </Link>
        <Link href="/costs" className="quick-link">
          <span className="quick-link-icon">💰</span>
          Cost Dashboard
        </Link>
        <Link href="/workflows" className="quick-link">
          <span className="quick-link-icon">⚡</span>
          Workflow DSL
        </Link>
        <Link href="/channels" className="quick-link">
          <span className="quick-link-icon">📡</span>
          Channel Health
        </Link>
        <Link href="/memory" className="quick-link">
          <span className="quick-link-icon">🧠</span>
          Memory Explorer
        </Link>
        <Link href="/settings" className="quick-link">
          <span className="quick-link-icon">⚙️</span>
          Settings
        </Link>
        <Link href="/settings/identity" className="quick-link">
          <span className="quick-link-icon">🔑</span>
          Identity & SSO
        </Link>
      </div>

      {gatewayToken ? <RealtimeRefresh wsBaseUrl={wsBaseUrl} token={gatewayToken} /> : null}
    </>
  );
}
