export interface KeychainBackend {
  readonly name: "macos-keychain" | "linux-secret-service" | "windows-dpapi";

  isAvailable(): Promise<boolean>;
  readSecret(entryId: string): Promise<string | null>;
  writeSecret(entryId: string, value: string): Promise<void>;
  deleteSecret(entryId: string): Promise<void>;
}

export class KeychainBackendError extends Error {
  readonly code = "keychain_backend_error";

  constructor(
    message: string,
    readonly backendName: KeychainBackend["name"]
  ) {
    super(message);
    this.name = "KeychainBackendError";
  }
}

