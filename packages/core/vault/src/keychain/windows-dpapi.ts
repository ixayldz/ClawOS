import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type CommandRunner, defaultCommandRunner } from "./command-runner.js";
import { KeychainBackendError, type KeychainBackend } from "./backend.js";

const POWERSHELL_CHECK_SCRIPT =
  "$ErrorActionPreference='Stop'; [void][System.Security.Cryptography.ProtectedData]; [Console]::Out.Write('ok')";

const POWERSHELL_ENCRYPT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "$plain=[Console]::In.ReadToEnd()",
  "$bytes=[System.Text.Encoding]::UTF8.GetBytes($plain)",
  "$cipher=[System.Security.Cryptography.ProtectedData]::Protect($bytes,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "$base64=[Convert]::ToBase64String($cipher)",
  "[Console]::Out.Write($base64)"
].join(";");

const POWERSHELL_DECRYPT_SCRIPT = [
  "$ErrorActionPreference='Stop'",
  "$base64=[Console]::In.ReadToEnd()",
  "if ([string]::IsNullOrWhiteSpace($base64)) { throw 'empty payload' }",
  "$cipher=[Convert]::FromBase64String($base64.Trim())",
  "$plain=[System.Security.Cryptography.ProtectedData]::Unprotect($cipher,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "$text=[System.Text.Encoding]::UTF8.GetString($plain)",
  "[Console]::Out.Write($text)"
].join(";");

export interface WindowsDpapiBackendOptions {
  storageDir: string;
  commandRunner?: CommandRunner;
}

export class WindowsDpapiBackend implements KeychainBackend {
  readonly name = "windows-dpapi" as const;
  private readonly storageDir: string;
  private readonly runCommand: CommandRunner;

  constructor(options: WindowsDpapiBackendOptions) {
    this.storageDir = options.storageDir;
    this.runCommand = options.commandRunner ?? defaultCommandRunner;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const result = await this.runCommand("powershell", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        POWERSHELL_CHECK_SCRIPT
      ]);
      return result.code === 0;
    } catch {
      return false;
    }
  }

  async readSecret(entryId: string): Promise<string | null> {
    const path = this.getEntryPath(entryId);
    try {
      const encryptedValue = await readFile(path, "utf8");
      const result = await this.runCommand(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", POWERSHELL_DECRYPT_SCRIPT],
        encryptedValue
      );

      if (result.code !== 0) {
        throw new KeychainBackendError(
          `Windows DPAPI read failed: ${result.stderr || `exit code ${result.code}`}`,
          this.name
        );
      }

      return result.stdout;
    } catch (error) {
      if (isMissingFileError(error)) {
        return null;
      }

      throw error;
    }
  }

  async writeSecret(entryId: string, value: string): Promise<void> {
    await mkdir(this.storageDir, { recursive: true });
    const result = await this.runCommand(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-Command", POWERSHELL_ENCRYPT_SCRIPT],
      value
    );

    if (result.code !== 0) {
      throw new KeychainBackendError(
        `Windows DPAPI write failed: ${result.stderr || `exit code ${result.code}`}`,
        this.name
      );
    }

    await writeFile(this.getEntryPath(entryId), result.stdout, "utf8");
  }

  async deleteSecret(entryId: string): Promise<void> {
    const path = this.getEntryPath(entryId);
    try {
      await rm(path, { force: false });
    } catch (error) {
      if (isMissingFileError(error)) {
        return;
      }

      throw error;
    }
  }

  private getEntryPath(entryId: string): string {
    return join(this.storageDir, `${encodePart(entryId)}.dpapi`);
  }
}

function encodePart(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "ENOENT"
  );
}

