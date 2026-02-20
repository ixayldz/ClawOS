import type {
  MarketplaceCreateSkillRequest,
  MarketplaceCreateVersionRequest,
  MarketplacePublishSkillRequest,
  MarketplaceSkillsResponse,
  MarketplaceTakedownSkillRequest,
  PublisherKeyRecord,
  PublisherKycSessionRequest,
  PublisherRecord,
  PublisherVerificationRecord,
  PublisherVerificationStatus,
  PublisherUpsertRequest,
  SkillAnomalyRecord,
  SkillHarnessRunRequest,
  SkillHarnessRunResponse,
  SkillManifest,
  SkillPackageRecord,
  SkillScanFinding,
  SkillScanRecord,
  SkillScanStatus,
  SkillTakedownRecord,
  SkillVersionRecord,
  SkillVersionStatus
} from "@clawos/shared-types";

export type MarketplaceGateCode =
  | "publisher_not_found"
  | "publisher_not_verified"
  | "skill_not_found"
  | "version_not_found"
  | "signature_not_verified"
  | "scan_not_passed";

export class MarketplaceGateError extends Error {
  readonly code: MarketplaceGateCode;

  constructor(code: MarketplaceGateCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface MarketplaceListSkillsInput {
  search?: string;
  category?: string;
  status?: SkillVersionStatus | "published" | "draft" | "disabled" | "takedown";
  trustScoreMin?: number;
  limit?: number;
  cursor?: string;
}

interface WorkspaceMarketplaceState {
  publishers: Map<string, PublisherRecord>;
  publishersByUser: Map<string, string>;
  verifications: Map<string, PublisherVerificationRecord>;
  keysByPublisher: Map<string, PublisherKeyRecord[]>;
  skills: Map<string, SkillPackageRecord>;
  versionsBySkill: Map<string, SkillVersionRecord[]>;
  scansByVersion: Map<string, SkillScanRecord>;
  anomaliesBySkill: Map<string, SkillAnomalyRecord[]>;
  takedownsBySkill: Map<string, SkillTakedownRecord[]>;
}

function createId(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}

function normalizeSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function hasDangerousTool(permissions: SkillManifest["permissions"]): boolean {
  const riskyTools = new Set(["fs.delete", "shell.exec", "net.raw", "browser.control"]);
  return permissions.tools.some((tool) => riskyTools.has(tool));
}

function scoreFromAverage(average0to100: number): number {
  return Math.max(1, Math.min(5, Math.round(average0to100 / 20)));
}

function cloneRecord<T>(input: T): T {
  return structuredClone(input);
}

export class InMemoryMarketplaceStore {
  private readonly byWorkspace = new Map<string, WorkspaceMarketplaceState>();

  upsertPublisher(
    workspaceId: string,
    userId: string,
    input: PublisherUpsertRequest
  ): PublisherRecord {
    const workspace = this.ensureWorkspace(workspaceId);
    const existingId = workspace.publishersByUser.get(userId);
    const now = Date.now();
    const existing = existingId ? workspace.publishers.get(existingId) : undefined;

    const record: PublisherRecord = {
      id: existing?.id ?? createId("pub"),
      workspaceId,
      userId,
      displayName: normalizeText(input.displayName),
      verificationStatus: existing?.verificationStatus ?? "unverified",
      trustScore: existing?.trustScore ?? 3,
      createdAtMs: existing?.createdAtMs ?? now,
      updatedAtMs: now
    };

    workspace.publishers.set(record.id, record);
    workspace.publishersByUser.set(userId, record.id);
    return cloneRecord(record);
  }

  getPublisherByUser(workspaceId: string, userId: string): PublisherRecord | null {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return null;
    }

    const publisherId = workspace.publishersByUser.get(userId);
    if (!publisherId) {
      return null;
    }

    const publisher = workspace.publishers.get(publisherId);
    return publisher ? cloneRecord(publisher) : null;
  }

  listPublisherVerifications(workspaceId: string, publisherId: string): PublisherVerificationRecord[] {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return [];
    }

    return [...workspace.verifications.values()]
      .filter((record) => record.publisherId === publisherId)
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .map((record) => cloneRecord(record));
  }

  listPublisherKeys(workspaceId: string, publisherId: string): PublisherKeyRecord[] {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return [];
    }

    return (workspace.keysByPublisher.get(publisherId) ?? []).map((record) => cloneRecord(record));
  }

  createKycSession(
    workspaceId: string,
    userId: string,
    input: PublisherKycSessionRequest
  ): {
    publisher: PublisherRecord;
    verification: PublisherVerificationRecord;
    redirectUrl: string;
  } {
    const workspace = this.ensureWorkspace(workspaceId);
    const publisher =
      this.getPublisherByUser(workspaceId, userId) ??
      this.upsertPublisher(workspaceId, userId, { displayName: `Publisher ${userId}` });

    const externalSessionId = createId("stripe_idv");
    const now = Date.now();
    const verification: PublisherVerificationRecord = {
      id: createId("kyc"),
      workspaceId,
      publisherId: publisher.id,
      provider: "stripe_identity",
      externalSessionId,
      status: "pending",
      createdAtMs: now,
      updatedAtMs: now
    };
    workspace.verifications.set(verification.id, verification);

    const nextPublisher: PublisherRecord = {
      ...publisher,
      verificationStatus: "pending",
      updatedAtMs: now
    };
    workspace.publishers.set(nextPublisher.id, nextPublisher);

    return {
      publisher: cloneRecord(nextPublisher),
      verification: cloneRecord(verification),
      redirectUrl:
        typeof input.returnUrl === "string" && input.returnUrl.trim().length > 0
          ? `${input.returnUrl}?session=${encodeURIComponent(externalSessionId)}`
          : `https://verify.stripe.com/session/${externalSessionId}`
    };
  }

  handleKycWebhook(
    workspaceId: string,
    externalSessionId: string,
    status: Extract<PublisherVerificationStatus, "verified" | "rejected">
  ): {
    verification: PublisherVerificationRecord;
    publisher: PublisherRecord;
  } | null {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return null;
    }

    const verification = [...workspace.verifications.values()].find(
      (item) => item.externalSessionId === externalSessionId
    );
    if (!verification) {
      return null;
    }

    const now = Date.now();
    const updatedVerification: PublisherVerificationRecord = {
      ...verification,
      status,
      updatedAtMs: now
    };
    workspace.verifications.set(updatedVerification.id, updatedVerification);

    const publisher = workspace.publishers.get(updatedVerification.publisherId);
    if (!publisher) {
      return null;
    }

    const updatedPublisher: PublisherRecord = {
      ...publisher,
      verificationStatus: status,
      updatedAtMs: now
    };
    workspace.publishers.set(updatedPublisher.id, updatedPublisher);

    return {
      verification: cloneRecord(updatedVerification),
      publisher: cloneRecord(updatedPublisher)
    };
  }

  upsertPublisherKey(
    workspaceId: string,
    publisherId: string,
    armoredPublicKey: string
  ): PublisherKeyRecord {
    const workspace = this.ensureWorkspace(workspaceId);
    const key: PublisherKeyRecord = {
      id: createId("pkey"),
      workspaceId,
      publisherId,
      algorithm: "gpg",
      armoredPublicKey,
      createdAtMs: Date.now()
    };

    const existing = workspace.keysByPublisher.get(publisherId) ?? [];
    workspace.keysByPublisher.set(
      publisherId,
      [...existing, key].sort((a, b) => b.createdAtMs - a.createdAtMs)
    );

    return cloneRecord(key);
  }

  listSkills(workspaceId: string, input: MarketplaceListSkillsInput = {}): MarketplaceSkillsResponse {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return {
        skills: []
      };
    }

    const search = input.search?.trim().toLowerCase();
    const cursor = input.cursor?.trim();
    const limit = Math.max(1, Math.min(100, input.limit ?? 30));

    const filtered = [...workspace.skills.values()]
      .filter((skill) => (search ? `${skill.name} ${skill.slug}`.toLowerCase().includes(search) : true))
      .filter((skill) => (input.category ? skill.category === input.category : true))
      .filter((skill) => (input.status ? skill.status === input.status : true))
      .filter((skill) => (typeof input.trustScoreMin === "number" ? skill.trustScore >= input.trustScoreMin : true))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);

    const offset = cursor ? filtered.findIndex((skill) => skill.id === cursor) + 1 : 0;
    const page = filtered.slice(Math.max(0, offset), Math.max(0, offset) + limit);
    const next = filtered[Math.max(0, offset) + limit];

    return {
      skills: page.map((skill) => cloneRecord(skill)),
      ...(next ? { nextCursor: next.id } : {})
    };
  }

  getSkillDetails(workspaceId: string, skillId: string): {
    skill: SkillPackageRecord;
    versions: SkillVersionRecord[];
    scans: SkillScanRecord[];
    anomalies: SkillAnomalyRecord[];
    takedowns: SkillTakedownRecord[];
  } | null {
    const workspace = this.byWorkspace.get(workspaceId);
    if (!workspace) {
      return null;
    }

    const skill = workspace.skills.get(skillId);
    if (!skill) {
      return null;
    }

    const versions = (workspace.versionsBySkill.get(skillId) ?? []).map((item) => cloneRecord(item));
    const scans = versions
      .map((version) => workspace.scansByVersion.get(version.id))
      .filter((record): record is SkillScanRecord => Boolean(record))
      .map((record) => cloneRecord(record));

    return {
      skill: cloneRecord(skill),
      versions,
      scans,
      anomalies: (workspace.anomaliesBySkill.get(skillId) ?? []).map((item) => cloneRecord(item)),
      takedowns: (workspace.takedownsBySkill.get(skillId) ?? []).map((item) => cloneRecord(item))
    };
  }

  createSkill(
    workspaceId: string,
    publisherId: string,
    input: MarketplaceCreateSkillRequest
  ): SkillPackageRecord {
    const workspace = this.ensureWorkspace(workspaceId);
    const now = Date.now();
    const record: SkillPackageRecord = {
      id: createId("skill"),
      workspaceId,
      publisherId,
      slug: normalizeSlug(input.slug),
      name: normalizeText(input.name),
      ...(input.description ? { description: normalizeText(input.description) } : {}),
      ...(input.category ? { category: normalizeText(input.category).toLowerCase() } : {}),
      status: "draft",
      trustScore: 3,
      createdAtMs: now,
      updatedAtMs: now
    };

    workspace.skills.set(record.id, record);
    workspace.versionsBySkill.set(record.id, []);
    workspace.anomaliesBySkill.set(record.id, []);
    workspace.takedownsBySkill.set(record.id, []);
    return cloneRecord(record);
  }

  createVersion(
    workspaceId: string,
    skillId: string,
    input: MarketplaceCreateVersionRequest
  ): {
    version: SkillVersionRecord;
    scan: SkillScanRecord;
  } {
    const workspace = this.ensureWorkspace(workspaceId);
    const skill = workspace.skills.get(skillId);
    if (!skill) {
      throw new MarketplaceGateError("skill_not_found", "Skill not found");
    }

    const publisher = workspace.publishers.get(skill.publisherId);
    if (!publisher) {
      throw new MarketplaceGateError("publisher_not_found", "Publisher not found for skill");
    }

    const publisherKeys = workspace.keysByPublisher.get(publisher.id) ?? [];
    const signatureVerified =
      publisherKeys.length > 0 && input.signature.trim().startsWith("gpg:") && input.signature.trim().length > 12;

    const now = Date.now();
    const version: SkillVersionRecord = {
      id: createId("skillver"),
      workspaceId,
      skillId,
      version: normalizeText(input.version),
      manifest: cloneRecord(input.manifest),
      signature: input.signature,
      signatureVerified,
      artifactDigest: input.artifactDigest,
      ...(input.sbom ? { sbom: input.sbom } : {}),
      status: "draft",
      scanStatus: "pending",
      createdAtMs: now,
      updatedAtMs: now
    };

    const scan = this.runSecurityScan(workspaceId, skillId, version.id, input.manifest, input.sbom);
    version.scanStatus = scan.status;
    version.updatedAtMs = Date.now();

    const versions = workspace.versionsBySkill.get(skillId) ?? [];
    workspace.versionsBySkill.set(
      skillId,
      [...versions, version].sort((a, b) => b.createdAtMs - a.createdAtMs)
    );
    workspace.scansByVersion.set(version.id, scan);

    return {
      version: cloneRecord(version),
      scan: cloneRecord(scan)
    };
  }

  publishSkill(
    workspaceId: string,
    userId: string,
    skillId: string,
    input: MarketplacePublishSkillRequest
  ): {
    skill: SkillPackageRecord;
    version: SkillVersionRecord;
    trustScore: number;
  } {
    const workspace = this.ensureWorkspace(workspaceId);
    const skill = workspace.skills.get(skillId);
    if (!skill) {
      throw new MarketplaceGateError("skill_not_found", "Skill not found");
    }

    const publisher = workspace.publishers.get(skill.publisherId);
    if (!publisher || publisher.userId !== userId) {
      throw new MarketplaceGateError("publisher_not_found", "Publisher not found for current user");
    }
    if (publisher.verificationStatus !== "verified") {
      throw new MarketplaceGateError(
        "publisher_not_verified",
        "Publisher verification is required before publishing"
      );
    }

    const versions = workspace.versionsBySkill.get(skill.id) ?? [];
    const versionIndex = versions.findIndex((item) => item.id === input.versionId);
    if (versionIndex < 0) {
      throw new MarketplaceGateError("version_not_found", "Skill version not found");
    }

    const version = versions[versionIndex];
    if (!version) {
      throw new MarketplaceGateError("version_not_found", "Skill version not found");
    }
    if (!version.signatureVerified) {
      throw new MarketplaceGateError("signature_not_verified", "Version signature is not verified");
    }
    if (version.scanStatus !== "passed") {
      throw new MarketplaceGateError("scan_not_passed", "Security scan must pass before publish");
    }

    const trustScore = this.calculateTrustScore(version.manifest, version.scanStatus);
    const now = Date.now();
    const nextVersion: SkillVersionRecord = {
      ...version,
      status: "published",
      updatedAtMs: now
    };
    versions[versionIndex] = nextVersion;

    const nextSkill: SkillPackageRecord = {
      ...skill,
      status: "published",
      trustScore,
      latestVersion: nextVersion.version,
      updatedAtMs: now
    };
    workspace.skills.set(nextSkill.id, nextSkill);

    const nextPublisher: PublisherRecord = {
      ...publisher,
      trustScore: Math.max(1, Math.min(5, Math.round((publisher.trustScore + trustScore) / 2))),
      updatedAtMs: now
    };
    workspace.publishers.set(nextPublisher.id, nextPublisher);

    return {
      skill: cloneRecord(nextSkill),
      version: cloneRecord(nextVersion),
      trustScore
    };
  }

  takedownSkill(
    workspaceId: string,
    skillId: string,
    input: MarketplaceTakedownSkillRequest,
    source: "system" | "admin" = "admin"
  ): {
    skill: SkillPackageRecord;
    takedown: SkillTakedownRecord;
  } {
    const workspace = this.ensureWorkspace(workspaceId);
    const skill = workspace.skills.get(skillId);
    if (!skill) {
      throw new MarketplaceGateError("skill_not_found", "Skill not found");
    }

    const now = Date.now();
    const takedown: SkillTakedownRecord = {
      id: createId("takedown"),
      workspaceId,
      skillId,
      reason: normalizeText(input.reason),
      source,
      createdAtMs: now
    };
    const existing = workspace.takedownsBySkill.get(skillId) ?? [];
    workspace.takedownsBySkill.set(
      skillId,
      [takedown, ...existing].sort((a, b) => b.createdAtMs - a.createdAtMs)
    );

    const nextSkill: SkillPackageRecord = {
      ...skill,
      status: "takedown",
      updatedAtMs: now
    };
    workspace.skills.set(skillId, nextSkill);

    const versions = workspace.versionsBySkill.get(skillId) ?? [];
    workspace.versionsBySkill.set(
      skillId,
      versions.map((version) => ({
        ...version,
        status: "takedown",
        updatedAtMs: now
      }))
    );

    return {
      skill: cloneRecord(nextSkill),
      takedown: cloneRecord(takedown)
    };
  }

  runHarness(workspaceId: string, input: SkillHarnessRunRequest): SkillHarnessRunResponse {
    const startedAt = Date.now();
    const details = this.getSkillDetails(workspaceId, input.skillId);
    if (!details || details.versions.length === 0) {
      return {
        status: "failed",
        assertions: ["skill_exists"],
        violations: ["Skill not found or no versions available"],
        durationMs: Date.now() - startedAt
      };
    }

    const version =
      details.versions.find((entry) => (input.versionId ? entry.id === input.versionId : false)) ??
      details.versions[0];
    if (!version) {
      return {
        status: "failed",
        assertions: ["skill_version_exists"],
        violations: ["Skill version not found"],
        durationMs: Date.now() - startedAt
      };
    }
    const permissions = new Set(version.manifest.permissions.tools);
    const expectedTools = input.expectedTools ?? [];
    const violations: string[] = [];
    const assertions: string[] = ["manifest_present", "permissions_present"];

    if (version.status === "takedown" || version.status === "disabled") {
      violations.push("Version is disabled/takedown");
    }

    for (const tool of expectedTools) {
      if (!permissions.has(tool)) {
        violations.push(`Expected tool not permitted: ${tool}`);
      } else {
        assertions.push(`tool_allowed:${tool}`);
      }
    }

    if (input.scenario.toLowerCase().includes("malicious")) {
      violations.push("Scenario flagged as malicious");
    } else {
      assertions.push("scenario_safe");
    }

    return {
      status: violations.length === 0 ? "passed" : "failed",
      assertions,
      violations,
      durationMs: Date.now() - startedAt
    };
  }

  recordRuntimeEvent(
    workspaceId: string,
    skillId: string,
    versionId: string | undefined,
    event: string,
    detail?: string
  ): {
    anomalies: SkillAnomalyRecord[];
    takedowns: SkillTakedownRecord[];
  } {
    const workspace = this.ensureWorkspace(workspaceId);
    const skill = workspace.skills.get(skillId);
    if (!skill) {
      throw new MarketplaceGateError("skill_not_found", "Skill not found");
    }

    const reasonParts = [event, detail].filter((entry): entry is string => typeof entry === "string");
    const reason = reasonParts.join(":");
    const anomalySeverity = this.classifyAnomalySeverity(reason);
    const anomalies: SkillAnomalyRecord[] = [];
    const takedowns: SkillTakedownRecord[] = [];

    if (anomalySeverity) {
      const anomaly: SkillAnomalyRecord = {
        id: createId("anomaly"),
        workspaceId,
        skillId,
        ...(versionId ? { versionId } : {}),
        severity: anomalySeverity,
        reason: reason.length > 0 ? reason : "runtime_anomaly_detected",
        createdAtMs: Date.now()
      };
      const list = workspace.anomaliesBySkill.get(skillId) ?? [];
      workspace.anomaliesBySkill.set(skillId, [anomaly, ...list].slice(0, 100));
      anomalies.push(cloneRecord(anomaly));

      const shouldTakedown =
        anomaly.severity === "critical" ||
        (workspace.anomaliesBySkill.get(skillId)?.filter((item) => item.severity !== "medium").length ?? 0) >= 2;
      if (shouldTakedown) {
        const outcome = this.takedownSkill(
          workspaceId,
          skillId,
          {
            reason: `Auto takedown due to anomaly: ${anomaly.reason}`
          },
          "system"
        );
        takedowns.push(outcome.takedown);
      }
    }

    return {
      anomalies,
      takedowns
    };
  }

  private runSecurityScan(
    workspaceId: string,
    skillId: string,
    versionId: string,
    manifest: SkillManifest,
    sbom?: string
  ): SkillScanRecord {
    const findings: SkillScanFinding[] = [];
    const vulnerabilityCount = hasDangerousTool(manifest.permissions)
      ? this.pushFinding(
          findings,
          "cve",
          "high",
          "Dangerous permissions detected (fs.delete/shell.exec/net.raw/browser.control)"
        )
      : 0;
    let vulnerabilities = vulnerabilityCount;

    if (manifest.permissions.tools.length > 8) {
      vulnerabilities += this.pushFinding(
        findings,
        "cve",
        "medium",
        "Too many tools requested for a single skill version"
      );
    }
    if (typeof sbom === "string" && sbom.includes("CVE-")) {
      vulnerabilities += this.pushFinding(
        findings,
        "cve",
        sbom.includes("CRITICAL") ? "critical" : "high",
        "SBOM reports known CVE references"
      );
    }

    const textBlob = `${manifest.description ?? ""} ${sbom ?? ""}`.toLowerCase();
    let malwareDetections = 0;
    if (textBlob.includes("powershell -enc") || textBlob.includes("eval(") || textBlob.includes("downloadstring")) {
      malwareDetections += this.pushFinding(
        findings,
        "malware",
        "critical",
        "Malware-like payload markers detected"
      );
    }

    const status: SkillScanStatus =
      findings.some((item) => item.severity === "critical" || item.severity === "high") || malwareDetections > 0
        ? "failed"
        : "passed";

    return {
      id: createId("scan"),
      workspaceId,
      skillId,
      versionId,
      status,
      vulnerabilities,
      malwareDetections,
      findings,
      createdAtMs: Date.now()
    };
  }

  private pushFinding(
    findings: SkillScanFinding[],
    category: SkillScanFinding["category"],
    severity: SkillScanFinding["severity"],
    message: string
  ): number {
    findings.push({
      id: createId("finding"),
      category,
      severity,
      message
    });
    return 1;
  }

  private calculateTrustScore(manifest: SkillManifest, scanStatus: SkillScanStatus): number {
    const documentationQuality =
      typeof manifest.description === "string" && manifest.description.trim().length >= 40 ? 85 : 45;
    const riskyPermissionPenalty = hasDangerousTool(manifest.permissions) ? 50 : 20;
    const toolPenalty = Math.min(30, manifest.permissions.tools.length * 3);
    const riskProfile = Math.max(0, 100 - riskyPermissionPenalty - toolPenalty);
    const sustainability = 60;
    const community = 50;
    const automatedScan = scanStatus === "passed" ? 100 : 20;

    const weighted =
      documentationQuality * 0.2 +
      riskProfile * 0.3 +
      sustainability * 0.2 +
      community * 0.15 +
      automatedScan * 0.15;
    return scoreFromAverage(weighted);
  }

  private classifyAnomalySeverity(reason: string): SkillAnomalyRecord["severity"] | null {
    const normalized = reason.toLowerCase();
    if (normalized.length === 0) {
      return null;
    }
    if (
      normalized.includes("unknown-domain") ||
      normalized.includes("blocked") ||
      normalized.includes("permission.denied")
    ) {
      return "high";
    }
    if (normalized.includes("exfiltration") || normalized.includes("malware") || normalized.includes("rce")) {
      return "critical";
    }
    if (normalized.includes("timeout") || normalized.includes("retry")) {
      return "medium";
    }
    return null;
  }

  private ensureWorkspace(workspaceId: string): WorkspaceMarketplaceState {
    const current = this.byWorkspace.get(workspaceId);
    if (current) {
      return current;
    }

    const created: WorkspaceMarketplaceState = {
      publishers: new Map(),
      publishersByUser: new Map(),
      verifications: new Map(),
      keysByPublisher: new Map(),
      skills: new Map(),
      versionsBySkill: new Map(),
      scansByVersion: new Map(),
      anomaliesBySkill: new Map(),
      takedownsBySkill: new Map()
    };
    this.byWorkspace.set(workspaceId, created);
    return created;
  }
}
