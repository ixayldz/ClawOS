import cors from "@fastify/cors";
import jwt from "@fastify/jwt";
import websocket from "@fastify/websocket";
import Fastify from "fastify";

import { registerAuthMiddleware } from "./middleware/auth.js";
import { registerCsrfMiddleware } from "./middleware/csrf.js";
import { registerRateLimiterMiddleware } from "./rate-limiter/limiter.js";
import { registerApiRoutes } from "./router.js";
import { registerBlueBubblesHookRoute } from "./routes/bluebubbles.js";
import { registerHookRoutes } from "./routes/hooks.js";
import { buildStores } from "./stores.js";
import { buildServices } from "./services.js";
import type { AppConfig } from "./types.js";

export async function createApp(config: AppConfig) {
  const app = Fastify({
    logger: {
      level: config.logLevel
    }
  });

  await app.register(cors, {
    origin: config.allowedOrigins,
    credentials: true
  });
  await app.register(websocket);
  await app.register(jwt, {
    secret: config.jwtSecret
  });

  // --- Build stores & services via DI factories ---
  const stores = await buildStores(config);
  const services = await buildServices(config, stores);

  // --- Middleware ---
  registerAuthMiddleware(app, {
    allowWorkspaceHeaderOverride: config.allowWorkspaceHeaderOverride,
    mfaStore: stores.mfaStore
  });
  registerRateLimiterMiddleware(app, services.rateLimiter);
  registerCsrfMiddleware(app, config);

  // --- Routes ---
  registerApiRoutes(app, config, {
    sessionManager: services.sessionManager,
    policyEngine: services.policyEngine,
    sandboxRunner: services.sandboxRunner,
    approvalStore: stores.approvalStore,
    auditRetentionPolicyStore: stores.auditRetentionPolicyStore,
    promptGuard: services.promptGuard,
    outputFirewall: services.outputFirewall,
    wsOriginValidator: services.wsOriginValidator,
    vaultService: services.vaultService,
    memoryManager: stores.memoryManager,
    semanticMemoryManager: stores.semanticMemoryManager,
    agentRuntime: services.agentRuntime,
    auditLogger: services.auditLogger,
    costManager: services.costManager,
    recoveryService: stores.recoveryService,
    policyRuleStore: stores.policyRuleStore,
    dlpRuleStore: stores.dlpRuleStore,
    agentStore: stores.agentStore,
    settingsStore: stores.settingsStore,
    channelHealthStore: stores.channelHealthStore,
    edgeNodeStore: stores.edgeNodeStore,
    edgeOtaStore: stores.edgeOtaStore,
    graphMemoryStore: stores.graphMemoryStore,
    marketplaceStore: stores.marketplaceStore,
    workflowDebugStore: stores.workflowDebugStore,
    voiceEngine: services.voiceEngine,
    workspaceStore: stores.workspaceStore,
    siemStore: stores.siemStore,
    otelStore: stores.otelStore,
    samlStore: stores.samlStore,
    scimStore: stores.scimStore,
    ldapStore: stores.ldapStore,
    mfaStore: stores.mfaStore,
    adminEvents: services.adminEvents,
    executionStreams: services.executionStreams,
    executionPool: services.executionPool
  });
  registerBlueBubblesHookRoute(app, services.adminEvents, config.blueBubblesWebhookSecret);
  registerHookRoutes(app, services.adminEvents, {
    whatsappWebhookSecret: config.whatsappWebhookSecret,
    slackWebhookSecret: config.slackWebhookSecret,
    telegramWebhookSecret: config.telegramWebhookSecret,
    agentWebhookSecret: config.agentWebhookSecret
  });

  // --- Graceful shutdown ---
  for (const closer of stores.closers) {
    app.addHook("onClose", async () => {
      await closer();
    });
  }
  app.addHook("onClose", async () => {
    await services.executionPool.closeAndDrain();
  });

  return app;
}
