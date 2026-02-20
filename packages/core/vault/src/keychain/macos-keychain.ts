import { type CommandRunner, defaultCommandRunner } from "./command-runner.js";
import { KeychainBackendError, type KeychainBackend } from "./backend.js";

export interface MacOsKeychainBackendOptions {
  serviceName?: string;
  accountName?: string;
  commandRunner?: CommandRunner;
}

export class MacOsKeychainBackend implements KeychainBackend {
  readonly name = "macos-keychain" as const;
  private readonly serviceName: string;
  private readonly accountName: string;
  private readonly runCommand: CommandRunner;

  constructor(options: MacOsKeychainBackendOptions = {}) {
    this.serviceName = options.serviceName ?? "clawos.vault";
    this.accountName = options.accountName ?? "default";
    this.runCommand = options.commandRunner ?? defaultCommandRunner;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const result = await this.runCommand("security", ["help"]);
      return result.code === 0;
    } catch {
      return false;
    }
  }

  async readSecret(entryId: string): Promise<string | null> {
    const account = this.toAccount(entryId);
    const result = await this.runCommand("security", [
      "find-generic-password",
      "-s",
      this.serviceName,
      "-a",
      account,
      "-w"
    ]);

    if (result.code === 0) {
      return result.stdout;
    }

    if (isMissingEntry(result.stderr)) {
      return null;
    }

    throw new KeychainBackendError(
      `macOS keychain read failed: ${result.stderr || `exit code ${result.code}`}`,
      this.name
    );
  }

  async writeSecret(entryId: string, value: string): Promise<void> {
    const account = this.toAccount(entryId);
    const result = await this.runCommand("security", [
      "add-generic-password",
      "-s",
      this.serviceName,
      "-a",
      account,
      "-w",
      value,
      "-U"
    ]);

    if (result.code !== 0) {
      throw new KeychainBackendError(
        `macOS keychain write failed: ${result.stderr || `exit code ${result.code}`}`,
        this.name
      );
    }
  }

  async deleteSecret(entryId: string): Promise<void> {
    const account = this.toAccount(entryId);
    const result = await this.runCommand("security", [
      "delete-generic-password",
      "-s",
      this.serviceName,
      "-a",
      account
    ]);

    if (result.code === 0 || isMissingEntry(result.stderr)) {
      return;
    }

    throw new KeychainBackendError(
      `macOS keychain delete failed: ${result.stderr || `exit code ${result.code}`}`,
      this.name
    );
  }

  private toAccount(entryId: string): string {
    return `${this.accountName}:${entryId}`;
  }
}

function isMissingEntry(stderr: string): boolean {
  return /could not be found|item not found|the specified item/i.test(stderr);
}
