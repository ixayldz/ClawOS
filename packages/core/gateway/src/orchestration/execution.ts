import { createDelegationPlan, ModelRouter } from "@clawos/agent";
import type { AgentExecutionEvent } from "@clawos/agent";
import type { AuditStatus, ApiError, Channel, PolicyAction, Role } from "@clawos/shared-types";
import { PermissionDeniedError } from "@clawos/sandbox";
import type { ToolCall } from "@clawos/sandbox";
import { redactSensitiveValue } from "@clawos/vault";

import { deriveToolIntentFromContent } from "./tool-intent.js";
import type { GatewayRuntime } from "../router.js";
import type {
  ExecutionStage,
  ExecutionStageStatus,
  ExecutionTerminalStatus
} from "../realtime/execution-stream-bus.js";

const TIMEOUT_REASON_PREFIX = "__tool_timeout__:";
const PROMPT_BLOCK_CODE = "prompt_injection_blocked";
const POLICY_DENY_CODE = "policy_denied";
const POLICY_APPROVAL_CODE = "policy_require_approval";
const FIREWALL_DENY_CODE = "firewall_denied";
const FIREWALL_APPROVAL_CODE = "firewall_require_approval";
const DLP_DENY_CODE = "dlp_blocked";
const EXECUTION_ERROR_CODE = "execution_error";
const TOOL_TIMEOUT_CODE = "tool_timeout";

export interface ExecuteMessageInput {
  traceId: string;
  workspaceId: string;
  userId: string;
  role: Role;
  channel: Channel;
  content: string;
  sessionId?: string;
  approvalTtlMinutes: number;
  action: "messages.execute" | "agent.execute";
  requestPayload: unknown;
}

export interface ExecuteMessageSuccess {
  ok: true;
  status: "processing" | "pending_approval";
  policyAction: "allow" | "require_approval";
  sessionId: string;
  approvalId?: string;
  events: AgentExecutionEvent[];
}

export interface ExecuteMessageFailure {
  ok: false;
  statusCode: number;
  error: ApiError;
  events: AgentExecutionEvent[];
}

export type ExecuteMessageResult = ExecuteMessageSuccess | ExecuteMessageFailure;

interface BuildAuditInput {
  traceId: string;
  workspaceId: string;
  action: string;
  status: AuditStatus;
  userId: string;
  channel: Channel;
  tool?: string;
  details?: string[];
  latencyMs: number;
  toolCalls?: number;
  modelTokens?: number;
  cost?: number;
  input?: unknown;
  output?: unknown;
}

function toApiError(error: string, message: string, details?: string[]): ApiError {
  return {
    error,
    message,
    ...(details && details.length > 0 ? { details } : {})
  };
}

function buildApprovalReason(reasons: string[]): string {
  return reasons.join(" | ");
}

function isTimeoutReason(reason: string | undefined): boolean {
  return Boolean(reason?.startsWith(TIMEOUT_REASON_PREFIX));
}

function stripTimeoutPrefix(reason: string | undefined): string {
  if (!reason) {
    return "Sandbox execution timed out";
  }

  if (!reason.startsWith(TIMEOUT_REASON_PREFIX)) {
    return reason;
  }

  return reason.slice(TIMEOUT_REASON_PREFIX.length);
}

function buildToolCall(step: { toolName: string; input: Record<string, unknown> }): ToolCall {
  return {
    name: step.toolName,
    input: step.input
  };
}

function maybeGetString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function maybeGetNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function inferDataClass(content: string): "public" | "internal" | "confidential" | "pii" {
  const normalized = content.toLowerCase();

  if (
    /\bssn\b|\bsocial security\b|\bpassport\b|\biban\b|\bcredit card\b|\bcard number\b/.test(
      normalized
    )
  ) {
    return "pii";
  }

  if (/\bsecret\b|\bpassword\b|\btoken\b|\bapi key\b/.test(normalized)) {
    return "confidential";
  }

  if (/\binvoice\b|\bbudget\b|\bfinance\b|\bpayroll\b/.test(normalized)) {
    return "internal";
  }

  return "public";
}

function isOutsideBusinessHours(at: Date): boolean {
  const day = at.getUTCDay();
  if (day === 0 || day === 6) {
    return true;
  }

  const hour = at.getUTCHours();
  return hour < 9 || hour >= 18;
}

function summarizeExecutionEvents(events: AgentExecutionEvent[]): {
  toolCalls?: number;
  modelTokens?: number;
  cost?: number;
} {
  if (events.length === 0) {
    return {};
  }

  const stepIds = new Set<string>();
  let completedCount = 0;
  let modelTokens = 0;
  let hasModelTokens = false;
  let cost = 0;
  let hasCost = false;

  for (const event of events) {
    if (event.type === "step_started") {
      const stepId = maybeGetString(event.payload?.stepId);
      if (stepId) {
        stepIds.add(stepId);
      }
    }

    if (event.type === "step_completed") {
      completedCount += 1;
    }

    const payload = event.payload;
    if (!payload) {
      continue;
    }

    const tokenCandidate =
      maybeGetNumber(payload.modelTokens) ??
      maybeGetNumber(payload.totalTokens) ??
      maybeGetNumber(payload.tokens);
    if (typeof tokenCandidate === "number") {
      modelTokens += tokenCandidate;
      hasModelTokens = true;
    }

    const costCandidate = maybeGetNumber(payload.cost);
    if (typeof costCandidate === "number") {
      cost += costCandidate;
      hasCost = true;
    }
  }

  return {
    ...(stepIds.size > 0
      ? { toolCalls: stepIds.size }
      : completedCount > 0
        ? { toolCalls: completedCount }
        : {}),
    ...(hasModelTokens ? { modelTokens } : {}),
    ...(hasCost ? { cost } : {})
  };
}

export class GatewayExecutionOrchestrator {
  private readonly modelRouter = new ModelRouter();

  constructor(
    private readonly runtime: Pick<
      GatewayRuntime,
      | "agentRuntime"
      | "approvalStore"
      | "auditLogger"
      | "adminEvents"
      | "channelHealthStore"
      | "costManager"
      | "memoryManager"
      | "outputFirewall"
      | "policyEngine"
      | "policyRuleStore"
      | "promptGuard"
      | "recoveryService"
      | "semanticMemoryManager"
      | "sandboxRunner"
      | "sessionManager"
      | "siemStore"
      | "otelStore"
      | "dlpRuleStore"
      | "executionStreams"
    >
  ) {}

  async execute(input: ExecuteMessageInput): Promise<ExecuteMessageResult> {
    const startedAt = Date.now();
    const walEntry = await this.runtime.recoveryService.beginOperation(input.traceId, input.action, {
      channel: input.channel,
      workspaceId: input.workspaceId,
      userId: input.userId
    });
    const otelConfig = this.runtime.otelStore.getConfig(input.workspaceId);
    const otelEnabled = otelConfig.enabled;
    if (otelEnabled) {
      this.runtime.otelStore.startTrace(input.workspaceId, input.traceId, input.action);
    }
    let otelStatus: "success" | "denied" | "error" | "timeout" | "pending" | undefined;
    let otelMetrics: {
      toolCalls?: number;
      modelTokens?: number;
      cost?: number;
    } = {};

    try {

      this.publishStage(input.traceId, "scan", "started");
      const promptScan = this.runtime.promptGuard.scan(input.content);
      if (promptScan.decision === "deny") {
        this.publishStage(input.traceId, "scan", "failed", {
          code: PROMPT_BLOCK_CODE,
          reason: promptScan.reason,
          score: promptScan.score
        });
        await this.runtime.recoveryService.commitOperation(walEntry.id);
        await this.runtime.recoveryService.createCheckpoint({
          traceId: input.traceId,
          status: "denied",
          action: input.action
        });

        await this.logAudit({
          traceId: input.traceId,
          workspaceId: input.workspaceId,
          action: input.action,
          status: "denied",
          userId: input.userId,
          channel: input.channel,
          details: [promptScan.reason, ...promptScan.matchedPatterns],
          latencyMs: Date.now() - startedAt,
          input: input.requestPayload
        });
        this.publishExecution(input.traceId, [], "denied", {
          reason: promptScan.reason
        });
        otelStatus = "denied";

        return {
          ok: false,
          statusCode: 403,
          error: toApiError("prompt_injection_blocked", promptScan.reason, promptScan.matchedPatterns),
          events: []
        };
      }
      this.publishStage(input.traceId, "scan", "passed", {
        decision: promptScan.decision,
        score: promptScan.score,
        matchedPatterns: promptScan.matchedPatterns
      });

      const normalizedContent =
        promptScan.sanitizedInput.length > 0 ? promptScan.sanitizedInput : input.content;
      const budgetSummary = this.runtime.costManager.summarize();
      if (budgetSummary.budgetAction === "stop") {
        this.publishStage(input.traceId, "plan", "failed", {
          code: "budget_exceeded",
          reason: "Budget policy is in stop mode",
          budgetUsagePercent: budgetSummary.budgetUsagePercent
        });
        await this.runtime.recoveryService.commitOperation(walEntry.id);
        await this.runtime.recoveryService.createCheckpoint({
          traceId: input.traceId,
          status: "denied",
          action: input.action
        });
        await this.logAudit({
          traceId: input.traceId,
          workspaceId: input.workspaceId,
          action: input.action,
          status: "denied",
          userId: input.userId,
          channel: input.channel,
          details: [
            `Budget stop mode active (${budgetSummary.budgetUsagePercent.toFixed(2)}% of limit)`
          ],
          latencyMs: Date.now() - startedAt,
          input: input.requestPayload
        });
        this.publishExecution(input.traceId, [], "denied", {
          reason: "Budget limit reached"
        });
        otelStatus = "denied";

        return {
          ok: false,
          statusCode: 429,
          error: toApiError("budget_exceeded", "Budget limit reached. New executions are stopped."),
          events: []
        };
      }

    if (budgetSummary.budgetAction === "notify" || budgetSummary.budgetAction === "degrade") {
      this.runtime.adminEvents.publish("cost.budget_warning", {
        budgetAction: budgetSummary.budgetAction,
        budgetUsagePercent: budgetSummary.budgetUsagePercent,
        totalCostUsd: budgetSummary.totalCostUsd,
        budgetLimitUsd: budgetSummary.budgetLimitUsd
      });
    }

    const routingDecision = this.modelRouter.pick(normalizedContent);
    const routedContent = routingDecision.compressedContent;
    const delegationMaxTasks = budgetSummary.budgetAction === "degrade" ? 4 : 12;
    const delegationPlan = createDelegationPlan(routedContent, {
      maxDepth: 2,
      maxTasks: delegationMaxTasks
    });
    const executableDelegationTasks = delegationPlan.tasks.filter((task) => task.role === "worker");
    const delegatedIntents = executableDelegationTasks.map((task) => ({
      task,
      intent: deriveToolIntentFromContent(task.content)
    }));
    const primaryIntent =
      delegatedIntents[0]?.intent ?? deriveToolIntentFromContent(normalizedContent);
    const toolNames = delegatedIntents.map((entry) => entry.intent.toolCall.name);
    const primaryToolName = toolNames[0] ?? primaryIntent.toolCall.name;
    const toolSummary =
      toolNames.length > 1 ? `${primaryToolName} (+${toolNames.length - 1} delegated)` : primaryToolName;
    const session = await this.runtime.sessionManager.resolveSession({
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel,
      ...(input.sessionId ? { sessionId: input.sessionId } : {})
    });
    await this.appendMemorySafe({
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel,
      sessionId: session.id,
      role: "user",
      content: normalizedContent
    });
    if (routingDecision.compressed) {
      await this.appendMemorySafe({
        workspaceId: input.workspaceId,
        userId: input.userId,
        channel: input.channel,
        sessionId: session.id,
        role: "system",
        content: `Context compressed from ${routingDecision.originalChars} to ${routingDecision.compressedChars} chars`
      });
    }
    await this.rememberSemanticSafe({
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel,
      content: normalizedContent,
      metadata: {
        traceId: input.traceId,
        source: "user_message"
      }
    });
    const sessionMemory = await this.runtime.memoryManager.getSession({
      workspaceId: input.workspaceId,
      userId: input.userId,
      channel: input.channel,
      sessionId: session.id
    });
    const semanticContext = await this.buildSemanticContextSafe({
      workspaceId: input.workspaceId,
      userId: input.userId,
      query: normalizedContent,
      topK: 5
    });
    const memorySummary = sessionMemory.summary;
    const memoryRecentEntries = sessionMemory.entries.slice(-5).map((entry) => ({
      role: entry.role,
      content: entry.content
    }));
    const outsideBusinessHours = isOutsideBusinessHours(new Date());

    let selectedPolicyAction: PolicyAction = "allow";
    let createdApprovalId: string | undefined;
    let planStageSettled = false;

    try {
      this.publishStage(input.traceId, "plan", "started", {
        toolName: primaryToolName,
        delegatedTaskCount: delegatedIntents.length,
        coordinatorTaskCount: delegationPlan.hierarchy.coordinatorCount,
        workerTaskCount: delegationPlan.hierarchy.workerCount,
        hierarchyRootCount: delegationPlan.hierarchy.rootTaskIds.length,
        hierarchyDepth: delegationPlan.hierarchy.maxDepthObserved,
        droppedLoops: delegationPlan.droppedLoops,
        reachedDepthLimit: delegationPlan.reachedDepthLimit,
        model: routingDecision.model,
        compressed: routingDecision.compressed,
        originalChars: routingDecision.originalChars,
        compressedChars: routingDecision.compressedChars,
        budgetAction: budgetSummary.budgetAction,
        budgetUsagePercent: budgetSummary.budgetUsagePercent
      });
      const runtimeOutput = await this.runtime.agentRuntime.execute(
        {
          traceId: input.traceId,
          content: routedContent
        },
        {
          stepFactory: () =>
            delegatedIntents.map((entry) => ({
              toolName: entry.intent.toolCall.name,
              input: entry.intent.toolCall.input,
              metadata: {
                destructive: entry.intent.destructive,
                ...(memorySummary ? { memorySummary } : {}),
                ...(memoryRecentEntries.length > 0 ? { memoryRecentEntries } : {}),
                ...(semanticContext.context ? { semanticRagContext: semanticContext.context } : {}),
                ...(semanticContext.matches.length > 0
                  ? {
                      semanticMatches: semanticContext.matches.map((match) => ({
                        id: match.id,
                        channel: match.channel,
                        content: match.content,
                        score: Number(match.score.toFixed(3))
                      }))
                    }
                  : {}),
                ...(entry.intent.targetDomain ? { targetDomain: entry.intent.targetDomain } : {}),
                subAgentId: entry.task.id,
                subAgentDepth: entry.task.depth,
                ...(entry.task.parentId ? { parentSubAgentId: entry.task.parentId } : {}),
                ...(entry.task.parallelGroup ? { parallelGroup: entry.task.parallelGroup } : {}),
                delegatedTaskContent: entry.task.content
              }
            })),
          stepExecutor: async (step) => {
            const toolCall = buildToolCall(step);
            const metadata = step.metadata ?? {};
            const destructive = metadata.destructive === true;
            const targetDomain = maybeGetString(metadata.targetDomain);
            const delegatedTaskContent =
              maybeGetString(metadata.delegatedTaskContent) ?? normalizedContent;
            const dataClass = inferDataClass(delegatedTaskContent);

            this.publishStage(input.traceId, "policy", "started", {
              toolName: toolCall.name
            });
            const customPolicyDecision = await this.runtime.policyRuleStore.evaluate({
              toolName: toolCall.name,
              content: delegatedTaskContent,
              channel: input.channel,
              role: input.role,
              dataClass,
              outsideBusinessHours
            });
            if (customPolicyDecision?.action === "deny") {
              this.publishStage(input.traceId, "policy", "failed", {
                toolName: toolCall.name,
                code: POLICY_DENY_CODE,
                reason: customPolicyDecision.reason
              });
              selectedPolicyAction = "deny";
              return {
                outcome: "denied",
                reason: customPolicyDecision.reason
              };
            }
            const policyDecision = this.runtime.policyEngine.evaluate({
              userId: input.userId,
              role: input.role,
              channel: input.channel,
              toolName: toolCall.name,
              destructive,
              signals: {
                injectionScore: promptScan.score,
                budgetUsagePercent: budgetSummary.budgetUsagePercent,
                dataClass,
                outsideBusinessHours
              },
              ...(targetDomain ? { targetDomain } : {})
            });

            if (policyDecision.action === "deny") {
              this.publishStage(input.traceId, "policy", "failed", {
                toolName: toolCall.name,
                code: POLICY_DENY_CODE,
                reason: policyDecision.reason
              });
              selectedPolicyAction = "deny";
              return {
                outcome: "denied",
                reason: policyDecision.reason
              };
            }
            const policyRequiresApproval =
              policyDecision.action === "require_approval" ||
              customPolicyDecision?.action === "require_approval";
            if (policyRequiresApproval) {
              this.publishStage(input.traceId, "policy", "failed", {
                toolName: toolCall.name,
                code: POLICY_APPROVAL_CODE,
                reason:
                  customPolicyDecision?.action === "require_approval"
                    ? customPolicyDecision.reason
                    : policyDecision.reason
              });
            } else {
              this.publishStage(input.traceId, "policy", "passed", {
                toolName: toolCall.name
              });
            }

            this.publishStage(input.traceId, "firewall", "started", {
              toolName: toolCall.name
            });
            const outputFirewallDecision = this.runtime.outputFirewall.evaluate(toolCall);
            if (outputFirewallDecision.action === "deny") {
              this.publishStage(input.traceId, "firewall", "failed", {
                toolName: toolCall.name,
                code: FIREWALL_DENY_CODE,
                reason: outputFirewallDecision.reason,
                ...(outputFirewallDecision.violations
                  ? { violations: outputFirewallDecision.violations }
                  : {})
              });
              selectedPolicyAction = "deny";
              return {
                outcome: "denied",
                reason: outputFirewallDecision.reason
              };
            }
            if (outputFirewallDecision.action === "require_approval") {
              this.publishStage(input.traceId, "firewall", "failed", {
                toolName: toolCall.name,
                code: FIREWALL_APPROVAL_CODE,
                reason: outputFirewallDecision.reason
              });
            } else {
              this.publishStage(input.traceId, "firewall", "passed", {
                toolName: toolCall.name
              });
            }

            const approvalReasons: string[] = [];
            if (promptScan.decision === "require_approval") {
              approvalReasons.push(promptScan.reason);
            }
            if (policyDecision.action === "require_approval") {
              approvalReasons.push(policyDecision.reason);
            }
            if (customPolicyDecision?.action === "require_approval") {
              approvalReasons.push(customPolicyDecision.reason);
            }
            if (outputFirewallDecision.action === "require_approval") {
              approvalReasons.push(outputFirewallDecision.reason);
            }
            if (budgetSummary.budgetAction === "degrade" && destructive) {
              approvalReasons.push("Budget degrade mode: destructive actions require approval");
            }

            if (approvalReasons.length > 0) {
              selectedPolicyAction = "require_approval";
              const approval = await this.runtime.approvalStore.create({
                traceId: input.traceId,
                action: toolCall.name,
                reason: buildApprovalReason(approvalReasons),
                workspaceId: input.workspaceId,
                userId: input.userId,
                sessionId: session.id,
                toolCall,
                requestPayload: input.requestPayload,
                ttlMinutes: input.approvalTtlMinutes
              });
              createdApprovalId = approval.id;
              this.runtime.adminEvents.publish("approval.created", {
                approvalId: approval.id,
                traceId: approval.traceId,
                action: approval.action,
                status: approval.status
              });

              return {
                outcome: "approval_required",
                reason: buildApprovalReason(approvalReasons),
                approvalId: approval.id
              };
            }

            selectedPolicyAction = "allow";
            const manifest = policyDecision.manifest ?? {
              allowedTools: [toolCall.name]
            };

            try {
              this.publishStage(input.traceId, "sandbox", "started", {
                toolName: toolCall.name
              });
              const toolResult = await this.runtime.sandboxRunner.execute(toolCall, manifest);
              if (!toolResult.ok) {
                if (toolResult.timedOut) {
                  this.publishStage(input.traceId, "sandbox", "failed", {
                    toolName: toolCall.name,
                    code: TOOL_TIMEOUT_CODE,
                    reason: toolResult.error ?? "Sandbox execution timed out"
                  });
                  return {
                    outcome: "error",
                    reason: `${TIMEOUT_REASON_PREFIX}${toolResult.error ?? "Sandbox execution timed out"}`
                  };
                }

                this.publishStage(input.traceId, "sandbox", "failed", {
                  toolName: toolCall.name,
                  code: EXECUTION_ERROR_CODE,
                  reason: toolResult.error ?? "Tool execution failed"
                });
                return {
                  outcome: "error",
                  reason: toolResult.error ?? "Tool execution failed"
                };
              }
              this.publishStage(input.traceId, "sandbox", "passed", {
                toolName: toolCall.name
              });

              const dlpScan = this.runtime.dlpRuleStore.scan(input.workspaceId, toolResult.output);
              if (dlpScan.blocked) {
                this.publishStage(input.traceId, "firewall", "failed", {
                  toolName: toolCall.name,
                  code: DLP_DENY_CODE,
                  reason: "DLP policy blocked tool output",
                  matchedRules: dlpScan.matchedRules
                });
                selectedPolicyAction = "deny";
                return {
                  outcome: "denied",
                  reason: "DLP policy blocked tool output"
                };
              }

              return {
                outcome: "completed",
                output: dlpScan.redactedOutput
              };
            } catch (error) {
              if (error instanceof PermissionDeniedError) {
                this.publishStage(input.traceId, "sandbox", "failed", {
                  toolName: toolCall.name,
                  code: POLICY_DENY_CODE,
                  reason: error.message
                });
                selectedPolicyAction = "deny";
                return {
                  outcome: "denied",
                  reason: error.message
                };
              }

              this.publishStage(input.traceId, "sandbox", "failed", {
                toolName: toolCall.name,
                code: EXECUTION_ERROR_CODE,
                reason: error instanceof Error ? error.message : "Unexpected sandbox failure"
              });
              return {
                outcome: "error",
                reason: error instanceof Error ? error.message : "Unexpected sandbox failure"
              };
            }
          }
        }
      );
      if (runtimeOutput.result.status === "denied" && runtimeOutput.plan.steps.length === 0) {
        this.publishStage(input.traceId, "plan", "failed", {
          toolName: primaryToolName,
          code: PROMPT_BLOCK_CODE,
          reason: runtimeOutput.result.reason ?? "Plan validation denied"
        });
      } else {
        this.publishStage(input.traceId, "plan", "passed", {
          toolName: primaryToolName,
          stepCount: runtimeOutput.plan.steps.length
        });
      }
      planStageSettled = true;

      const latencyMs = Date.now() - startedAt;
      const executionMetrics = summarizeExecutionEvents(runtimeOutput.result.events);
      if (runtimeOutput.result.status === "processing") {
        await this.runtime.recoveryService.commitOperation(walEntry.id);
        await this.runtime.recoveryService.createCheckpoint({
          traceId: input.traceId,
          status: "processing",
          action: input.action,
          sessionId: session.id
        });

        await this.logAudit({
          traceId: input.traceId,
          workspaceId: input.workspaceId,
          action: input.action,
          status: "success",
          userId: input.userId,
          channel: input.channel,
          tool: primaryToolName,
          latencyMs,
          ...(toolNames.length > 1 || semanticContext.matches.length > 0
            ? {
                details: [
                  ...(toolNames.length > 1 ? [`Delegated tasks: ${toolNames.length}`] : []),
                  ...(delegationPlan.hierarchy.coordinatorCount > 0
                    ? [
                        `Delegation hierarchy: ${delegationPlan.hierarchy.coordinatorCount} coordinators, depth ${delegationPlan.hierarchy.maxDepthObserved}`
                      ]
                    : []),
                  ...(semanticContext.matches.length > 0
                    ? [`Semantic context matches: ${semanticContext.matches.length}`]
                    : [])
                ]
              }
            : {}),
          ...executionMetrics,
          input: input.requestPayload,
          output: runtimeOutput.result.events
        });
        otelStatus = "success";
        otelMetrics = executionMetrics;
        await this.appendMemorySafe({
          workspaceId: input.workspaceId,
          userId: input.userId,
          channel: input.channel,
          sessionId: session.id,
          role: "assistant",
          content: `Execution started for tool '${toolSummary}'`
        });
        this.publishExecution(input.traceId, runtimeOutput.result.events, "processing");

        return {
          ok: true,
          status: "processing",
          policyAction: selectedPolicyAction === "allow" ? "allow" : "require_approval",
          sessionId: session.id,
          events: runtimeOutput.result.events
        };
      }

      if (runtimeOutput.result.status === "pending_approval") {
        const approvalId = runtimeOutput.result.approvalId ?? createdApprovalId;

        await this.runtime.recoveryService.commitOperation(walEntry.id);
        await this.runtime.recoveryService.createCheckpoint({
          traceId: input.traceId,
          status: "pending_approval",
          action: input.action,
          sessionId: session.id
        });

        await this.logAudit({
          traceId: input.traceId,
          workspaceId: input.workspaceId,
          action: input.action,
          status: "pending",
          userId: input.userId,
          channel: input.channel,
          tool: primaryToolName,
          ...(runtimeOutput.result.reason
            ? { details: [runtimeOutput.result.reason] }
            : toolNames.length > 1
              ? {
                  details: [
                    `Delegated tasks: ${toolNames.length}`,
                    ...(delegationPlan.hierarchy.coordinatorCount > 0
                      ? [
                          `Delegation hierarchy: ${delegationPlan.hierarchy.coordinatorCount} coordinators, depth ${delegationPlan.hierarchy.maxDepthObserved}`
                        ]
                      : [])
                  ]
                }
              : {}),
          latencyMs,
          ...executionMetrics,
          input: input.requestPayload,
          output: runtimeOutput.result.events
        });
        await this.appendMemorySafe({
          workspaceId: input.workspaceId,
          userId: input.userId,
          channel: input.channel,
          sessionId: session.id,
          role: "assistant",
          content: runtimeOutput.result.reason
            ? `Approval required for '${toolSummary}': ${runtimeOutput.result.reason}`
            : `Approval required for '${toolSummary}'`
        });
        this.publishExecution(input.traceId, runtimeOutput.result.events, "pending_approval", {
          ...(runtimeOutput.result.reason ? { reason: runtimeOutput.result.reason } : {})
        });
        otelStatus = "pending";
        otelMetrics = executionMetrics;

        return {
          ok: true,
          status: "pending_approval",
          policyAction: "require_approval",
          sessionId: session.id,
          ...(approvalId ? { approvalId } : {}),
          events: runtimeOutput.result.events
        };
      }

      if (runtimeOutput.result.status === "denied") {
        await this.runtime.recoveryService.commitOperation(walEntry.id);
        await this.runtime.recoveryService.createCheckpoint({
          traceId: input.traceId,
          status: "denied",
          action: input.action,
          sessionId: session.id
        });

        await this.logAudit({
          traceId: input.traceId,
          workspaceId: input.workspaceId,
          action: input.action,
          status: "denied",
          userId: input.userId,
          channel: input.channel,
          tool: primaryToolName,
          ...(runtimeOutput.result.reason
            ? { details: [runtimeOutput.result.reason] }
            : toolNames.length > 1
              ? {
                  details: [
                    `Delegated tasks: ${toolNames.length}`,
                    ...(delegationPlan.hierarchy.coordinatorCount > 0
                      ? [
                          `Delegation hierarchy: ${delegationPlan.hierarchy.coordinatorCount} coordinators, depth ${delegationPlan.hierarchy.maxDepthObserved}`
                        ]
                      : [])
                  ]
                }
              : {}),
          latencyMs,
          ...executionMetrics,
          input: input.requestPayload,
          output: runtimeOutput.result.events
        });
        await this.appendMemorySafe({
          workspaceId: input.workspaceId,
          userId: input.userId,
          channel: input.channel,
          sessionId: session.id,
          role: "system",
          content: runtimeOutput.result.reason
            ? `Execution denied: ${runtimeOutput.result.reason}`
            : "Execution denied by policy"
        });
        this.publishExecution(input.traceId, runtimeOutput.result.events, "denied", {
          ...(runtimeOutput.result.reason ? { reason: runtimeOutput.result.reason } : {})
        });
        otelStatus = "denied";
        otelMetrics = executionMetrics;

        return {
          ok: false,
          statusCode: 403,
          error: toApiError("policy_denied", runtimeOutput.result.reason ?? "Request denied by policy"),
          events: runtimeOutput.result.events
        };
      }

      const isTimeout = isTimeoutReason(runtimeOutput.result.reason);
      const message = isTimeout
        ? stripTimeoutPrefix(runtimeOutput.result.reason)
        : runtimeOutput.result.reason ?? "Failed to execute request";

      await this.runtime.recoveryService.failOperation(
        walEntry.id,
        input.traceId,
        input.action,
        message,
        input.requestPayload
      );
      await this.logAudit({
        traceId: input.traceId,
        workspaceId: input.workspaceId,
        action: input.action,
        status: isTimeout ? "timeout" : "error",
        userId: input.userId,
        channel: input.channel,
        tool: primaryToolName,
        details: [message],
        latencyMs,
        ...executionMetrics,
        input: input.requestPayload,
        output: runtimeOutput.result.events
      });
      await this.appendMemorySafe({
        workspaceId: input.workspaceId,
        userId: input.userId,
        channel: input.channel,
        sessionId: session.id,
        role: "system",
        content: isTimeout ? `Execution timeout: ${message}` : `Execution error: ${message}`
      });
      this.publishExecution(input.traceId, runtimeOutput.result.events, isTimeout ? "timeout" : "error", {
        reason: message
      });
      otelStatus = isTimeout ? "timeout" : "error";
      otelMetrics = executionMetrics;

      return {
        ok: false,
        statusCode: isTimeout ? 504 : 500,
        error: toApiError(isTimeout ? "tool_timeout" : "execution_error", message),
        events: runtimeOutput.result.events
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unhandled execution failure";
      if (!planStageSettled) {
        this.publishStage(input.traceId, "plan", "failed", {
          toolName: primaryToolName,
          code: EXECUTION_ERROR_CODE,
          reason: message
        });
      }
      await this.runtime.recoveryService.failOperation(
        walEntry.id,
        input.traceId,
        input.action,
        message,
        input.requestPayload
      );
      await this.logAudit({
        traceId: input.traceId,
        workspaceId: input.workspaceId,
        action: input.action,
        status: "error",
        userId: input.userId,
        channel: input.channel,
        tool: primaryToolName,
        details: [message],
        latencyMs: Date.now() - startedAt,
        input: input.requestPayload
      });
      await this.appendMemorySafe({
        workspaceId: input.workspaceId,
        userId: input.userId,
        channel: input.channel,
        sessionId: session.id,
        role: "system",
        content: `Execution error: ${message}`
      });
      this.publishExecution(input.traceId, [], "error", {
        reason: message
      });
      otelStatus = "error";

      return {
        ok: false,
        statusCode: 500,
        error: toApiError("execution_error", "Failed to execute request"),
        events: []
      };
    }
    } finally {
      if (otelEnabled) {
        if (otelStatus) {
          this.runtime.otelStore.finishExecution(input.workspaceId, {
            status: otelStatus,
            latencyMs: Date.now() - startedAt,
            ...(typeof otelMetrics.toolCalls === "number" ? { toolCalls: otelMetrics.toolCalls } : {}),
            ...(typeof otelMetrics.modelTokens === "number"
              ? { modelTokens: otelMetrics.modelTokens }
              : {}),
            ...(typeof otelMetrics.cost === "number" ? { cost: otelMetrics.cost } : {})
          });
        }
        this.runtime.otelStore.endTrace(input.traceId);
      }
    }
  }

  private publishStage(
    traceId: string,
    stage: ExecutionStage,
    status: ExecutionStageStatus,
    details?: Record<string, unknown>
  ): void {
    this.runtime.executionStreams.publishStage(traceId, {
      stage,
      status,
      ...(details ? details : {})
    });
    this.runtime.otelStore.recordStage(traceId, stage, status);
  }

  private publishExecution(
    traceId: string,
    events: AgentExecutionEvent[],
    status: ExecutionTerminalStatus,
    details?: Record<string, unknown>
  ): void {
    this.runtime.executionStreams.publishAgentEvents(traceId, events);
    this.runtime.executionStreams.publishStatus(traceId, status, details);
  }

  private async logAudit(input: BuildAuditInput): Promise<void> {
    const record = this.runtime.auditLogger.log({
      traceId: input.traceId,
      workspaceId: input.workspaceId,
      action: input.action,
      status: input.status,
      userId: input.userId,
      channel: input.channel,
      ...(input.tool ? { tool: input.tool } : {}),
      ...(input.details ? { details: input.details } : {}),
      latencyMs: input.latencyMs,
      ...(typeof input.toolCalls === "number" ? { toolCalls: input.toolCalls } : {}),
      ...(typeof input.modelTokens === "number" ? { modelTokens: input.modelTokens } : {}),
      ...(typeof input.cost === "number" ? { cost: input.cost } : {}),
      ...(input.input !== undefined ? { input: redactSensitiveValue(input.input) } : {}),
      ...(input.output !== undefined ? { output: redactSensitiveValue(input.output) } : {})
    });

    this.runtime.adminEvents.publish("audit.appended", {
      auditId: record.id,
      traceId: record.traceId,
      action: record.action,
      status: record.status
    });
    this.runtime.adminEvents.publish("message.execution", {
      traceId: input.traceId,
      action: input.action,
      status: input.status
    });
    const channelHealth = this.runtime.channelHealthStore.record({
      channel: input.channel,
      status: input.status,
      latencyMs: input.latencyMs,
      ...(input.details && input.details.length > 0 ? { detail: input.details[0] } : {})
    });
    this.runtime.adminEvents.publish("channel.health_changed", {
      channel: input.channel,
      messageCount: channelHealth.messageCount,
      errorCount: channelHealth.errorCount
    });
    const siemDelivery = this.runtime.siemStore.dispatchAuditRecord(input.workspaceId, record);
    if (siemDelivery) {
      this.runtime.adminEvents.publish("observability.siem_delivery", {
        workspaceId: input.workspaceId,
        deliveryId: siemDelivery.id,
        auditId: siemDelivery.auditId,
        status: siemDelivery.status
      });
    }

    if (input.status === "error" || input.status === "timeout") {
      const recoveryStatus = await this.runtime.recoveryService.status();
      this.runtime.adminEvents.publish("recovery.status_changed", {
        healthy: recoveryStatus.healthy,
        pendingWalCount: recoveryStatus.pendingWalCount,
        deadLetterCount: recoveryStatus.deadLetterCount
      });
    }
  }

  private async rememberSemanticSafe(input: {
    workspaceId: string;
    userId: string;
    channel: Channel;
    content: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.runtime.semanticMemoryManager.remember({
        workspaceId: input.workspaceId,
        userId: input.userId,
        channel: input.channel,
        content: input.content,
        ...(input.metadata ? { metadata: input.metadata } : {})
      });
    } catch {
      // Semantic memory failures should not fail primary message execution.
    }
  }

  private async buildSemanticContextSafe(input: {
    workspaceId: string;
    userId: string;
    query: string;
    topK: number;
  }): Promise<{
    context: string;
    matches: Array<{
      id: string;
      channel?: Channel;
      content: string;
      score: number;
    }>;
  }> {
    try {
      const rag = await this.runtime.semanticMemoryManager.buildRagContext({
        workspaceId: input.workspaceId,
        userId: input.userId,
        query: input.query,
        topK: input.topK
      });
      return {
        context: rag.context,
        matches: rag.matches.map((match) => ({
          id: match.id,
          ...(match.channel ? { channel: match.channel } : {}),
          content: match.content,
          score: match.score
        }))
      };
    } catch {
      return {
        context: "",
        matches: []
      };
    }
  }

  private async appendMemorySafe(input: {
    workspaceId: string;
    userId: string;
    sessionId: string;
    channel: Channel;
    role: "user" | "assistant" | "system";
    content: string;
  }): Promise<void> {
    try {
      await this.runtime.memoryManager.append(input);
    } catch {
      // Memory persistence failures should not fail primary message execution.
    }
  }
}
