import type {
  CreateOtaNodeReportRequest,
  CreateOtaNodeReportResponse,
  CreateOtaReleaseRequest,
  CreateOtaReleaseResponse,
  EdgeDrainRequest,
  EdgeDrainResponse,
  EdgeHeartbeatRequest,
  EdgeHeartbeatResponse,
  EdgeNodesResponse,
  OtaManifestResponse,
  RegisterEdgeNodeRequest,
  RegisterEdgeNodeResponse,
  Role
} from "@clawos/shared-types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import type { InMemoryEdgeOtaStore } from "../edge/ota-store.js";
import type { InMemoryEdgeNodeStore } from "../edge/store.js";
import type { AdminEventBus } from "../realtime/admin-event-bus.js";

const registerNodeBodySchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  platform: z.string().trim().min(1),
  arch: z.string().trim().min(1),
  version: z.string().trim().min(1).optional(),
  capabilities: z.array(z.string().trim().min(1)).optional(),
  labels: z.record(z.string(), z.string()).optional()
});

const nodeIdParamsSchema = z.object({
  id: z.string().trim().min(1)
});

const listNodesQuerySchema = z.object({
  status: z.enum(["online", "draining", "offline"]).optional()
});

const heartbeatBodySchema = z.object({
  version: z.string().trim().min(1).optional(),
  capabilities: z.array(z.string().trim().min(1)).optional(),
  metrics: z.record(z.string(), z.coerce.number()).optional()
});

const drainBodySchema = z.object({
  reason: z.string().trim().min(1).optional()
});

const otaReleaseBodySchema = z.object({
  channel: z.enum(["canary", "stable", "broad"]),
  version: z.string().trim().min(1),
  artifactUrl: z.string().trim().url(),
  manifestSignature: z.string().trim().min(1),
  checksum: z.string().trim().min(1),
  notes: z.string().trim().min(1).optional()
});

const otaManifestParamsSchema = z.object({
  channel: z.enum(["canary", "stable", "broad"])
});

const otaReportBodySchema = z.object({
  releaseId: z.string().trim().min(1),
  status: z.enum(["applied", "failed", "rolled_back"]),
  message: z.string().trim().min(1).optional()
});

const otaReportQuerySchema = z.object({
  nodeId: z.string().trim().min(1).optional()
});

function isAdminRole(role: Role): boolean {
  return role === "owner" || role === "admin";
}

export function registerEdgeRoutes(
  app: FastifyInstance,
  edgeNodeStore: InMemoryEdgeNodeStore,
  edgeOtaStore: InMemoryEdgeOtaStore,
  adminEvents: AdminEventBus
): void {
  app.get(
    "/edge/nodes",
    {
      config: {
        csrf: false
      }
    },
    async (request, reply) => {
      const authContext = request.authContext;
      if (!authContext) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Missing authentication context"
        });
      }

      const parsed = listNodesQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid edge nodes query"
        });
      }

      const response: EdgeNodesResponse = {
        nodes: edgeNodeStore.list(authContext.workspaceId, parsed.data.status)
      };
      return response;
    }
  );

  app.post("/edge/nodes/register", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const parsed = registerNodeBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid edge node registration payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: RegisterEdgeNodeRequest = {
      ...(parsed.data.id ? { id: parsed.data.id } : {}),
      name: parsed.data.name,
      platform: parsed.data.platform,
      arch: parsed.data.arch,
      ...(parsed.data.version ? { version: parsed.data.version } : {}),
      ...(parsed.data.capabilities ? { capabilities: parsed.data.capabilities } : {}),
      ...(parsed.data.labels ? { labels: parsed.data.labels } : {})
    };
    const node = edgeNodeStore.register(authContext.workspaceId, payload);
    adminEvents.publish("edge.node_registered", {
      workspaceId: authContext.workspaceId,
      nodeId: node.id,
      name: node.name,
      status: node.status
    });

    const response: RegisterEdgeNodeResponse = {
      node
    };
    return reply.code(201).send(response);
  });

  app.post("/edge/nodes/:id/heartbeat", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = nodeIdParamsSchema.safeParse(request.params);
    const bodyParsed = heartbeatBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid edge heartbeat payload"
      });
    }

    const payload: EdgeHeartbeatRequest = {
      ...(bodyParsed.data.version ? { version: bodyParsed.data.version } : {}),
      ...(bodyParsed.data.capabilities ? { capabilities: bodyParsed.data.capabilities } : {}),
      ...(bodyParsed.data.metrics ? { metrics: bodyParsed.data.metrics } : {})
    };
    const node = edgeNodeStore.heartbeat(authContext.workspaceId, paramsParsed.data.id, payload);
    if (!node) {
      return reply.code(404).send({
        error: "not_found",
        message: "Edge node not found"
      });
    }

    adminEvents.publish("edge.node_heartbeat", {
      workspaceId: authContext.workspaceId,
      nodeId: node.id,
      status: node.status
    });

    const response: EdgeHeartbeatResponse = {
      node
    };
    return response;
  });

  app.post("/edge/nodes/:id/drain", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }
    if (!isAdminRole(authContext.role)) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Admin role required"
      });
    }

    const paramsParsed = nodeIdParamsSchema.safeParse(request.params);
    const bodyParsed = drainBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid edge drain payload"
      });
    }

    const payload: EdgeDrainRequest = {
      ...(bodyParsed.data.reason ? { reason: bodyParsed.data.reason } : {})
    };
    const node = edgeNodeStore.drain(authContext.workspaceId, paramsParsed.data.id);
    if (!node) {
      return reply.code(404).send({
        error: "not_found",
        message: "Edge node not found"
      });
    }

    adminEvents.publish("edge.node_drained", {
      workspaceId: authContext.workspaceId,
      nodeId: node.id,
      reason: payload.reason ?? "drain_requested"
    });

    const response: EdgeDrainResponse = {
      node
    };
    return response;
  });

  app.post("/edge/ota/releases", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }
    if (!isAdminRole(authContext.role)) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Admin role required"
      });
    }

    const parsed = otaReleaseBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid OTA release payload",
        details: parsed.error.issues.map((issue) => issue.message)
      });
    }

    const payload: CreateOtaReleaseRequest = {
      channel: parsed.data.channel,
      version: parsed.data.version,
      artifactUrl: parsed.data.artifactUrl,
      manifestSignature: parsed.data.manifestSignature,
      checksum: parsed.data.checksum,
      ...(parsed.data.notes ? { notes: parsed.data.notes } : {})
    };
    const release = edgeOtaStore.createRelease(authContext.workspaceId, authContext.userId, payload);
    adminEvents.publish("ota.release_created", {
      workspaceId: authContext.workspaceId,
      releaseId: release.id,
      channel: release.channel,
      version: release.version
    });

    const response: CreateOtaReleaseResponse = {
      release
    };
    return reply.code(201).send(response);
  });

  app.get(
    "/edge/ota/manifest/:channel",
    {
      config: {
        csrf: false
      }
    },
    async (request, reply) => {
      const authContext = request.authContext;
      if (!authContext) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Missing authentication context"
        });
      }

      const parsed = otaManifestParamsSchema.safeParse(request.params);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid OTA manifest channel"
        });
      }

      const release = edgeOtaStore.latestRelease(authContext.workspaceId, parsed.data.channel);
      if (!release) {
        return reply.code(404).send({
          error: "not_found",
          message: "OTA manifest not found"
        });
      }

      const response: OtaManifestResponse = {
        release
      };
      return response;
    }
  );

  app.post("/edge/nodes/:id/ota/report", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }

    const paramsParsed = nodeIdParamsSchema.safeParse(request.params);
    const bodyParsed = otaReportBodySchema.safeParse(request.body);
    if (!paramsParsed.success || !bodyParsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid OTA node report payload"
      });
    }

    const payload: CreateOtaNodeReportRequest = {
      releaseId: bodyParsed.data.releaseId,
      status: bodyParsed.data.status,
      ...(bodyParsed.data.message ? { message: bodyParsed.data.message } : {})
    };
    const report = edgeOtaStore.createReport(authContext.workspaceId, paramsParsed.data.id, payload);
    adminEvents.publish("ota.report_received", {
      workspaceId: authContext.workspaceId,
      nodeId: paramsParsed.data.id,
      releaseId: report.releaseId,
      status: report.status
    });

    const response: CreateOtaNodeReportResponse = {
      report
    };
    return reply.code(201).send(response);
  });

  app.get(
    "/edge/ota/reports",
    {
      config: {
        csrf: false
      }
    },
    async (request, reply) => {
      const authContext = request.authContext;
      if (!authContext) {
        return reply.code(401).send({
          error: "unauthorized",
          message: "Missing authentication context"
        });
      }

      const parsed = otaReportQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        return reply.code(400).send({
          error: "invalid_request",
          message: "Invalid OTA reports query"
        });
      }

      return {
        reports: edgeOtaStore.listReports(authContext.workspaceId, parsed.data.nodeId)
      };
    }
  );
}
