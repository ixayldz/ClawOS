import type {
  Role,
  SamlAcsRequest,
  SamlConfigRecord,
  SamlLoginInitRequest,
  SamlLoginInitResponse,
  UpdateSamlConfigRequest
} from "@clawos/shared-types";

interface SamlAssertionPayload {
  workspaceId?: string;
  role?: Role;
  attributes?: Record<string, unknown>;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalizeRole(role: unknown, fallback: Role): Role {
  if (role === "owner" || role === "admin" || role === "operator" || role === "viewer") {
    return role;
  }

  return fallback;
}

function asString(input: unknown): string | undefined {
  return typeof input === "string" && input.trim().length > 0 ? input.trim() : undefined;
}

function defaultConfig(workspaceId: string, publicUrl: string): SamlConfigRecord {
  const normalizedPublicUrl = publicUrl.replace(/\/$/, "");
  return {
    enabled: false,
    spEntityId: `clawos:${workspaceId}`,
    acsUrl: `${normalizedPublicUrl}/api/v1/identity/saml/acs`,
    defaultWorkspaceId: workspaceId,
    defaultRole: "operator",
    attributeMapping: {
      email: "email",
      displayName: "displayName",
      externalId: "externalId",
      groups: "groups"
    },
    updatedAtMs: 0
  };
}

function decodeAssertion(assertion: string): SamlAssertionPayload {
  const trimmed = assertion.trim();
  if (!trimmed) {
    throw new Error("SAML assertion is empty");
  }

  const tryParse = (value: string): SamlAssertionPayload | null => {
    try {
      return JSON.parse(value) as SamlAssertionPayload;
    } catch {
      return null;
    }
  };

  const direct = tryParse(trimmed);
  if (direct) {
    return direct;
  }

  try {
    const decoded = Buffer.from(trimmed, "base64").toString("utf8");
    const parsed = tryParse(decoded);
    if (parsed) {
      return parsed;
    }
  } catch {
    // Ignore decode errors and fail below.
  }

  throw new Error("SAML assertion format is invalid");
}

export interface SamlIdentityResolution {
  userId: string;
  email?: string;
  displayName?: string;
  workspaceId: string;
  role: Role;
  groups: string[];
}

export class InMemorySamlStore {
  private readonly configs = new Map<string, SamlConfigRecord>();
  private readonly publicUrl: string;

  constructor(options: { publicUrl?: string } = {}) {
    this.publicUrl = options.publicUrl?.trim() || "http://localhost:18789";
  }

  getConfig(workspaceId: string): SamlConfigRecord {
    const existing = this.configs.get(workspaceId);
    if (existing) {
      return { ...existing, attributeMapping: { ...existing.attributeMapping } };
    }

    const created = defaultConfig(workspaceId, this.publicUrl);
    this.configs.set(workspaceId, created);
    return { ...created, attributeMapping: { ...created.attributeMapping } };
  }

  updateConfig(
    workspaceId: string,
    input: UpdateSamlConfigRequest,
    updatedByUserId: string
  ): SamlConfigRecord {
    const current = this.getConfig(workspaceId);
    const updated: SamlConfigRecord = {
      ...current,
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      ...(input.spEntityId ? { spEntityId: input.spEntityId } : {}),
      ...(input.acsUrl ? { acsUrl: input.acsUrl } : {}),
      ...(input.sloUrl !== undefined ? { sloUrl: input.sloUrl } : {}),
      ...(input.idpEntityId !== undefined ? { idpEntityId: input.idpEntityId } : {}),
      ...(input.idpSsoUrl !== undefined ? { idpSsoUrl: input.idpSsoUrl } : {}),
      ...(input.idpMetadataXml !== undefined ? { idpMetadataXml: input.idpMetadataXml } : {}),
      ...(input.idpCertificatePem !== undefined
        ? { idpCertificatePem: input.idpCertificatePem }
        : {}),
      ...(input.defaultWorkspaceId ? { defaultWorkspaceId: input.defaultWorkspaceId } : {}),
      ...(input.defaultRole ? { defaultRole: input.defaultRole } : {}),
      attributeMapping: {
        ...current.attributeMapping,
        ...(input.attributeMapping ?? {})
      },
      updatedAtMs: Date.now(),
      updatedByUserId
    };
    this.configs.set(workspaceId, updated);
    return { ...updated, attributeMapping: { ...updated.attributeMapping } };
  }

  createLoginInitResponse(
    workspaceId: string,
    input: SamlLoginInitRequest
  ): SamlLoginInitResponse {
    const config = this.getConfig(workspaceId);
    const relayState =
      input.relayState && input.relayState.trim().length > 0 ? input.relayState.trim() : undefined;
    const requestId = createId("samlreq");
    const requestPayload = {
      requestId,
      workspaceId,
      spEntityId: config.spEntityId,
      acsUrl: config.acsUrl,
      relayState
    };
    const encodedRequest = Buffer.from(JSON.stringify(requestPayload), "utf8").toString("base64url");
    const base = config.idpSsoUrl ?? "https://idp.example.invalid/sso";
    const url = new URL(base);
    url.searchParams.set("SAMLRequest", encodedRequest);
    if (relayState) {
      url.searchParams.set("RelayState", relayState);
    }

    return {
      requestId,
      redirectUrl: url.toString(),
      ...(relayState ? { relayState } : {})
    };
  }

  buildServiceProviderMetadata(workspaceId: string): string {
    const config = this.getConfig(workspaceId);
    const entityIdEscaped = config.spEntityId.replace(/"/g, "&quot;");
    const acsUrlEscaped = config.acsUrl.replace(/"/g, "&quot;");
    const sloUrlEscaped = (config.sloUrl ?? "").replace(/"/g, "&quot;");

    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<EntityDescriptor entityID="${entityIdEscaped}" xmlns="urn:oasis:names:tc:SAML:2.0:metadata">`,
      `  <SPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">`,
      `    <AssertionConsumerService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${acsUrlEscaped}" index="1"/>`,
      ...(sloUrlEscaped.length > 0
        ? [
            `    <SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${sloUrlEscaped}"/>`
          ]
        : []),
      `  </SPSSODescriptor>`,
      `</EntityDescriptor>`
    ].join("\n");
  }

  resolveIdentityFromAssertion(
    workspaceId: string,
    request: SamlAcsRequest
  ): SamlIdentityResolution {
    const config = this.getConfig(workspaceId);
    const assertion = decodeAssertion(request.assertion);
    const attributes = assertion.attributes ?? {};

    const externalId =
      asString(attributes[config.attributeMapping.externalId]) ??
      asString(attributes.sub) ??
      asString(attributes.nameId);
    const email = asString(attributes[config.attributeMapping.email]) ?? asString(attributes.email);
    const displayName =
      asString(attributes[config.attributeMapping.displayName]) ??
      asString(attributes.displayName) ??
      email;
    const groupsRaw = attributes[config.attributeMapping.groups] ?? attributes.groups;
    const groups = Array.isArray(groupsRaw)
      ? groupsRaw.filter((item): item is string => typeof item === "string" && item.length > 0)
      : typeof groupsRaw === "string" && groupsRaw.length > 0
        ? groupsRaw
            .split(",")
            .map((entry) => entry.trim())
            .filter((entry) => entry.length > 0)
        : [];

    const userSource = externalId ?? email ?? createId("samluser");
    const userId = `saml_${userSource.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    const resolvedWorkspaceId =
      asString(assertion.workspaceId) ?? config.defaultWorkspaceId;
    const role = normalizeRole(assertion.role, config.defaultRole);

    return {
      userId,
      ...(email ? { email } : {}),
      ...(displayName ? { displayName } : {}),
      workspaceId: resolvedWorkspaceId,
      role,
      groups
    };
  }
}
