import { type CommandRunner, defaultCommandRunner } from "./command-runner.js";
import { KeychainBackendError, type KeychainBackend } from "./backend.js";

export interface LinuxSecretServiceBackendOptions {
  serviceName?: string;
  accountName?: string;
  commandRunner?: CommandRunner;
}

export class LinuxSecretServiceBackend implements KeychainBackend {
  readonly name = "linux-secret-service" as const;
  private readonly serviceName: string;
  private readonly accountName: string;
  private readonly runCommand: CommandRunner;

  constructor(options: LinuxSecretServiceBackendOptions = {}) {
    this.serviceName = options.serviceName ?? "clawos.vault";
    this.accountName = options.accountName ?? "default";
    this.runCommand = options.commandRunner ?? defaultCommandRunner;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const result = await this.runCommand("secret-tool", ["--help"]);
      return result.code === 0;
    } catch {
      return false;
    }
  }

  async readSecret(entryId: string): Promise<string | null> {
    const result = await this.runCommand("secret-tool", [
      "lookup",
      "service",
      this.serviceName,
      "account",
      this.toAccount(entryId)
    ]);

    if (result.code === 0) {
      return stripTrailingNewline(result.stdout);
    }

    if (isMissingEntry(result.stderr)) {
      return null;
    }

    throw new KeychainBackendError(
      `Linux secret-service read failed: ${result.stderr || `exit code ${result.code}`}`,
      this.name
    );
  }

  async writeSecret(entryId: string, value: string): Promise<void> {
    const result = await this.runCommand(
      "secret-tool",
      [
        "store",
        "--label",
        `ClawOS Vault ${entryId}`,
        "service",
        this.serviceName,
        "account",
        this.toAccount(entryId)
      ],
      value
    );

    if (result.code !== 0) {
      throw new KeychainBackendError(
        `Linux secret-service write failed: ${result.stderr || `exit code ${result.code}`}`,
        this.name
      );
    }
  }

  async deleteSecret(entryId: string): Promise<void> {
    const result = await this.runCommand("secret-tool", [
      "clear",
      "service",
      this.serviceName,
      "account",
      this.toAccount(entryId)
    ]);

    if (result.code === 0 || isMissingEntry(result.stderr)) {
      return;
    }

    throw new KeychainBackendError(
      `Linux secret-service delete failed: ${result.stderr || `exit code ${result.code}`}`,
      this.name
    );
  }

  private toAccount(entryId: string): string {
    return `${this.accountName}:${entryId}`;
  }
}

function stripTrailingNewline(value: string): string {
  return value.replace(/\r?\n$/, "");
}

function isMissingEntry(stderr: string): boolean {
  return /not found|no matching secret|no such secret/i.test(stderr);
}

