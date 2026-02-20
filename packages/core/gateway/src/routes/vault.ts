import type {
  Role,
  VaultSecretCreateRequest,
  VaultSecretCreateResponse,
  VaultSecretDeleteRequest,
  VaultSecretDeleteResponse,
  VaultSecretsListResponse
} from "@clawos/shared-types";
import type { VaultService } from "@clawos/vault";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const createSecretBodySchema = z.object({
  value: z.string().min(1),
  metadata: z.record(z.string(), z.string()).optional()
});

const deleteSecretBodySchema = z.object({
  ref: z.string().trim().min(1)
});

function isOwnerRole(role: Role): boolean {
  return role === "owner";
}

export function registerVaultRoutes(app: FastifyInstance, vaultService: VaultService): void {
  app.get(
    "/vault/secrets",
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
      if (!isOwnerRole(authContext.role)) {
        return reply.code(403).send({
          error: "forbidden",
          message: "Owner role required"
        });
      }

      const refs = await vaultService.listSecretRefs();
      const response: VaultSecretsListResponse = {
        refs
      };
      return response;
    }
  );

  app.post("/vault/secrets", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }
    if (!isOwnerRole(authContext.role)) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Owner role required"
      });
    }

    const parsed = createSecretBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid secret payload"
      });
    }

    const payload: VaultSecretCreateRequest = {
      value: parsed.data.value,
      ...(parsed.data.metadata ? { metadata: parsed.data.metadata } : {})
    };
    const created = await vaultService.putSecret(payload.value, payload.metadata);

    const response: VaultSecretCreateResponse = {
      ref: created.ref
    };
    return reply.code(201).send(response);
  });

  app.delete("/vault/secrets", async (request, reply) => {
    const authContext = request.authContext;
    if (!authContext) {
      return reply.code(401).send({
        error: "unauthorized",
        message: "Missing authentication context"
      });
    }
    if (!isOwnerRole(authContext.role)) {
      return reply.code(403).send({
        error: "forbidden",
        message: "Owner role required"
      });
    }

    const parsed = deleteSecretBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: "invalid_request",
        message: "Invalid secret delete payload"
      });
    }

    const payload: VaultSecretDeleteRequest = {
      ref: parsed.data.ref
    };
    const removed = await vaultService.removeSecret(payload.ref);
    const response: VaultSecretDeleteResponse = {
      removed
    };
    return response;
  });
}
