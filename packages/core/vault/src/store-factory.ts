import { FileEncryptedVaultStore } from "./encrypted-store.js";
import { HashicorpVaultStore } from "./hashicorp-store.js";
import type { KeychainBackend } from "./keychain/backend.js";
import { LinuxSecretServiceBackend } from "./keychain/linux-secret-service.js";
import type { CommandRunner } from "./keychain/command-runner.js";
import { MacOsKeychainBackend } from "./keychain/macos-keychain.js";
import { WindowsDpapiBackend } from "./keychain/windows-dpapi.js";
import { SystemKeychainVaultStore } from "./system-keychain-store.js";
import type { VaultStore } from "./types.js";

export type VaultStoreMode = "auto" | "keychain" | "file" | "hashicorp";

export interface CreateVaultStoreOptions {
  mode?: VaultStoreMode;
  filePath: string;
  masterKey: string;
  keychainServiceName?: string;
  keychainAccountName?: string;
  keychainEntryId?: string;
  windowsDpapiStorageDir?: string;
  hashicorpAddress?: string;
  hashicorpToken?: string;
  hashicorpMountPath?: string;
  hashicorpSecretPath?: string;
  hashicorpNamespace?: string;
  hashicorpTimeoutMs?: number;
  platform?: NodeJS.Platform;
  commandRunner?: CommandRunner;
  keychainBackend?: KeychainBackend;
}

export class VaultStoreFactoryError extends Error {
  readonly code = "vault_store_factory_error";

  constructor(message: string) {
    super(message);
    this.name = "VaultStoreFactoryError";
  }
}

export async function createVaultStore(options: CreateVaultStoreOptions): Promise<VaultStore> {
  const mode = options.mode ?? "auto";
  const fileStore = new FileEncryptedVaultStore(options.filePath, options.masterKey);

  if (mode === "file") {
    return fileStore;
  }
  if (mode === "hashicorp") {
    const address = options.hashicorpAddress?.trim();
    const token = options.hashicorpToken?.trim();
    if (!address || !token) {
      throw new VaultStoreFactoryError(
        "hashicorp mode requires hashicorpAddress and hashicorpToken"
      );
    }

    return new HashicorpVaultStore({
      address,
      token,
      ...(options.hashicorpMountPath ? { mountPath: options.hashicorpMountPath } : {}),
      ...(options.hashicorpSecretPath ? { secretPath: options.hashicorpSecretPath } : {}),
      ...(options.hashicorpNamespace ? { namespace: options.hashicorpNamespace } : {}),
      ...(typeof options.hashicorpTimeoutMs === "number"
        ? { timeoutMs: options.hashicorpTimeoutMs }
        : {})
    });
  }

  const backend =
    options.keychainBackend ??
    createKeychainBackend({
      platform: options.platform ?? process.platform,
      ...(options.keychainServiceName ? { serviceName: options.keychainServiceName } : {}),
      ...(options.keychainAccountName ? { accountName: options.keychainAccountName } : {}),
      ...(options.commandRunner ? { commandRunner: options.commandRunner } : {}),
      ...(options.windowsDpapiStorageDir
        ? { windowsDpapiStorageDir: options.windowsDpapiStorageDir }
        : {})
    });

  if (!backend) {
    if (mode === "keychain") {
      throw new VaultStoreFactoryError(
        `System keychain backend is not supported on platform ${options.platform ?? process.platform}`
      );
    }

    return fileStore;
  }

  const isAvailable = await backend.isAvailable();
  if (!isAvailable) {
    if (mode === "keychain") {
      throw new VaultStoreFactoryError(
        `System keychain backend ${backend.name} is unavailable on this host`
      );
    }

    return fileStore;
  }

  return new SystemKeychainVaultStore({
    backend,
    ...(options.keychainEntryId ? { entryId: options.keychainEntryId } : {}),
    ...(mode === "auto" ? { fallbackStore: fileStore } : {})
  });
}

interface CreateBackendOptions {
  platform: NodeJS.Platform;
  serviceName?: string;
  accountName?: string;
  commandRunner?: CommandRunner;
  windowsDpapiStorageDir?: string;
}

function createKeychainBackend(options: CreateBackendOptions): KeychainBackend | null {
  if (options.platform === "darwin") {
    return new MacOsKeychainBackend({
      ...(options.serviceName ? { serviceName: options.serviceName } : {}),
      ...(options.accountName ? { accountName: options.accountName } : {}),
      ...(options.commandRunner ? { commandRunner: options.commandRunner } : {})
    });
  }

  if (options.platform === "linux") {
    return new LinuxSecretServiceBackend({
      ...(options.serviceName ? { serviceName: options.serviceName } : {}),
      ...(options.accountName ? { accountName: options.accountName } : {}),
      ...(options.commandRunner ? { commandRunner: options.commandRunner } : {})
    });
  }

  if (options.platform === "win32") {
    return new WindowsDpapiBackend({
      storageDir: options.windowsDpapiStorageDir ?? "./data/vault.dpapi",
      ...(options.commandRunner ? { commandRunner: options.commandRunner } : {})
    });
  }

  return null;
}
