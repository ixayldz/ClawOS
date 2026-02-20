import { createApp } from "./app.js";
import { buildConfig } from "./types.js";

function isRootUser(): boolean {
  return typeof process.getuid === "function" && process.getuid() === 0;
}

async function start(): Promise<void> {
  const config = buildConfig();
  const enforceNonRoot =
    process.env.ENFORCE_NON_ROOT === "true" ||
    (process.env.NODE_ENV === "production" && process.env.ENFORCE_NON_ROOT !== "false");

  if (enforceNonRoot && isRootUser()) {
    throw new Error("Gateway must not run as root when ENFORCE_NON_ROOT is enabled");
  }

  const app = await createApp(config);

  try {
    await app.listen({ host: "0.0.0.0", port: config.port });
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void start();
