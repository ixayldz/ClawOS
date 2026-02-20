import { revalidatePath } from "next/cache";

import {
  createMarketplaceSkill,
  createMarketplaceSkillVersion,
  createPublisherKycSession,
  getMarketplacePublisherStatus,
  listMarketplaceSkills,
  publishMarketplaceSkill,
  reportMarketplaceRuntimeEvent,
  runSkillHarness,
  takedownMarketplaceSkill,
  upsertMarketplacePublisher,
  upsertPublisherKey
} from "../../lib/gateway-api";

function valueFromForm(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function csvToArray(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

async function upsertPublisherAction(formData: FormData): Promise<void> {
  "use server";

  const displayName = valueFromForm(formData, "displayName");
  if (!displayName) {
    return;
  }

  await upsertMarketplacePublisher({
    displayName
  });
  revalidatePath("/skills");
}

async function createKycAction(formData: FormData): Promise<void> {
  "use server";

  const returnUrl = valueFromForm(formData, "returnUrl");
  await createPublisherKycSession(returnUrl ? { returnUrl } : {});
  revalidatePath("/skills");
}

async function upsertPublisherKeyAction(formData: FormData): Promise<void> {
  "use server";

  const armoredPublicKey = valueFromForm(formData, "armoredPublicKey");
  if (!armoredPublicKey) {
    return;
  }

  await upsertPublisherKey({
    algorithm: "gpg",
    armoredPublicKey
  });
  revalidatePath("/skills");
}

async function createSkillAction(formData: FormData): Promise<void> {
  "use server";

  const slug = valueFromForm(formData, "slug");
  const name = valueFromForm(formData, "name");
  const description = valueFromForm(formData, "description");
  const category = valueFromForm(formData, "category");
  if (!slug || !name) {
    return;
  }

  await createMarketplaceSkill({
    slug,
    name,
    ...(description ? { description } : {}),
    ...(category ? { category } : {})
  });
  revalidatePath("/skills");
}

async function createSkillVersionAction(formData: FormData): Promise<void> {
  "use server";

  const skillId = valueFromForm(formData, "skillId");
  const version = valueFromForm(formData, "version");
  const manifestName = valueFromForm(formData, "manifestName");
  const manifestDescription = valueFromForm(formData, "manifestDescription");
  const permissionsTools = csvToArray(valueFromForm(formData, "permissionsTools"));
  const permissionsDomains = csvToArray(valueFromForm(formData, "permissionsDomains"));
  const permissionsPaths = csvToArray(valueFromForm(formData, "permissionsPaths"));
  const signature = valueFromForm(formData, "signature");
  const artifactDigest = valueFromForm(formData, "artifactDigest");
  const sbom = valueFromForm(formData, "sbom");

  if (!skillId || !version || !manifestName || permissionsTools.length === 0 || !signature || !artifactDigest) {
    return;
  }

  await createMarketplaceSkillVersion(skillId, {
    version,
    manifest: {
      name: manifestName,
      version,
      ...(manifestDescription ? { description: manifestDescription } : {}),
      permissions: {
        tools: permissionsTools,
        ...(permissionsDomains.length > 0 ? { domains: permissionsDomains } : {}),
        ...(permissionsPaths.length > 0 ? { paths: permissionsPaths } : {})
      }
    },
    signature,
    artifactDigest,
    ...(sbom ? { sbom } : {})
  });
  revalidatePath("/skills");
}

async function publishSkillAction(formData: FormData): Promise<void> {
  "use server";

  const skillId = valueFromForm(formData, "skillId");
  const versionId = valueFromForm(formData, "versionId");
  if (!skillId || !versionId) {
    return;
  }

  await publishMarketplaceSkill(skillId, {
    versionId
  });
  revalidatePath("/skills");
}

async function takedownSkillAction(formData: FormData): Promise<void> {
  "use server";

  const skillId = valueFromForm(formData, "skillId");
  const reason = valueFromForm(formData, "reason");
  if (!skillId || !reason) {
    return;
  }

  await takedownMarketplaceSkill(skillId, {
    reason
  });
  revalidatePath("/skills");
}

async function runHarnessAction(formData: FormData): Promise<void> {
  "use server";

  const skillId = valueFromForm(formData, "skillId");
  const versionId = valueFromForm(formData, "versionId");
  const scenario = valueFromForm(formData, "scenario");
  const expectedTools = csvToArray(valueFromForm(formData, "expectedTools"));
  if (!skillId || !scenario) {
    return;
  }

  await runSkillHarness({
    skillId,
    ...(versionId ? { versionId } : {}),
    scenario,
    ...(expectedTools.length > 0 ? { expectedTools } : {})
  });
  revalidatePath("/skills");
}

async function runtimeEventAction(formData: FormData): Promise<void> {
  "use server";

  const skillId = valueFromForm(formData, "skillId");
  const versionId = valueFromForm(formData, "versionId");
  const event = valueFromForm(formData, "event");
  const detail = valueFromForm(formData, "detail");
  if (!skillId || !event) {
    return;
  }

  await reportMarketplaceRuntimeEvent({
    skillId,
    ...(versionId ? { versionId } : {}),
    event,
    ...(detail ? { detail } : {})
  });
  revalidatePath("/skills");
}

export default async function SkillsPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = searchParams ? await searchParams : {};
  const searchRaw = resolved.search;
  const search = typeof searchRaw === "string" ? searchRaw.trim() : "";

  const [publisherStatus, marketplace] = await Promise.all([
    getMarketplacePublisherStatus(),
    listMarketplaceSkills(search ? { search } : {})
  ]);

  return (
    <main className="container">
      <h1>Skill Manager</h1>
      <p>Marketplace registry, publisher onboarding, signing, harness, and release controls.</p>

      <section className="card">
        <h2>Publisher Program</h2>
        <p>
          Status:{" "}
          <strong>{publisherStatus?.publisher.verificationStatus ?? "not_onboarded"}</strong>
        </p>
        <form action={upsertPublisherAction} className="settings-form">
          <label>
            Publisher display name
            <input name="displayName" defaultValue={publisherStatus?.publisher.displayName ?? ""} required />
          </label>
          <button type="submit">Save publisher profile</button>
        </form>

        <form action={createKycAction} className="settings-form">
          <label>
            KYC return URL (optional)
            <input name="returnUrl" placeholder="https://portal.example.com/kyc/callback" />
          </label>
          <button type="submit">Start KYC session</button>
        </form>

        <form action={upsertPublisherKeyAction} className="settings-form">
          <label>
            GPG armored public key
            <textarea
              name="armoredPublicKey"
              rows={5}
              placeholder="-----BEGIN PGP PUBLIC KEY BLOCK-----"
              required
            />
          </label>
          <button type="submit">Add publisher key</button>
        </form>
      </section>

      <section className="card">
        <h2>Create Skill Package</h2>
        <form action={createSkillAction} className="settings-form">
          <label>
            Slug
            <input name="slug" placeholder="invoice-ops" required />
          </label>
          <label>
            Name
            <input name="name" placeholder="Invoice Operations" required />
          </label>
          <label>
            Description
            <input name="description" placeholder="Operations for invoice lifecycle." />
          </label>
          <label>
            Category
            <input name="category" placeholder="finance" />
          </label>
          <button type="submit">Create skill</button>
        </form>
      </section>

      <section className="card">
        <h2>Create Skill Version + Scan</h2>
        <form action={createSkillVersionAction} className="settings-form">
          <label>
            Skill ID
            <input name="skillId" required />
          </label>
          <label>
            Version
            <input name="version" defaultValue="1.0.0" required />
          </label>
          <label>
            Manifest name
            <input name="manifestName" required />
          </label>
          <label>
            Manifest description
            <input name="manifestDescription" />
          </label>
          <label>
            Permission tools (CSV)
            <input name="permissionsTools" defaultValue="http.get,notes.echo" required />
          </label>
          <label>
            Permission domains (CSV)
            <input name="permissionsDomains" placeholder="api.internal.local" />
          </label>
          <label>
            Permission paths (CSV)
            <input name="permissionsPaths" placeholder="/workspace/docs" />
          </label>
          <label>
            Signature
            <input name="signature" defaultValue="gpg:demo-signature" required />
          </label>
          <label>
            Artifact digest
            <input name="artifactDigest" defaultValue="sha256:demo-artifact" required />
          </label>
          <label>
            SBOM (optional)
            <textarea name="sbom" rows={3} placeholder="SPDX or CycloneDX content" />
          </label>
          <button type="submit">Create version and run scan</button>
        </form>
      </section>

      <section className="card">
        <h2>Release Controls</h2>
        <form action={publishSkillAction} className="settings-form">
          <label>
            Skill ID
            <input name="skillId" required />
          </label>
          <label>
            Version ID
            <input name="versionId" required />
          </label>
          <button type="submit">Publish (strict gate)</button>
        </form>

        <form action={takedownSkillAction} className="settings-form">
          <label>
            Skill ID
            <input name="skillId" required />
          </label>
          <label>
            Takedown reason
            <input name="reason" defaultValue="Security incident" required />
          </label>
          <button type="submit">Takedown skill</button>
        </form>
      </section>

      <section className="card">
        <h2>Harness + Runtime Analysis</h2>
        <form action={runHarnessAction} className="settings-form">
          <label>
            Skill ID
            <input name="skillId" required />
          </label>
          <label>
            Version ID (optional)
            <input name="versionId" />
          </label>
          <label>
            Scenario
            <input name="scenario" defaultValue="smoke-test" required />
          </label>
          <label>
            Expected tools (CSV)
            <input name="expectedTools" defaultValue="http.get" />
          </label>
          <button type="submit">Run harness</button>
        </form>

        <form action={runtimeEventAction} className="settings-form">
          <label>
            Skill ID
            <input name="skillId" required />
          </label>
          <label>
            Version ID (optional)
            <input name="versionId" />
          </label>
          <label>
            Runtime event
            <input name="event" defaultValue="permission.denied" required />
          </label>
          <label>
            Detail
            <input name="detail" defaultValue="unknown-domain:api.evil.com" />
          </label>
          <button type="submit">Report runtime event</button>
        </form>
      </section>

      <section className="card">
        <h2>Marketplace Skills</h2>
        <form method="GET" className="settings-form">
          <label>
            Search
            <input name="search" defaultValue={search} placeholder="invoice" />
          </label>
          <button type="submit">Search</button>
        </form>

        {marketplace.skills.length === 0 ? (
          <p className="muted-text">No marketplace skills found.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Status</th>
                  <th>Trust</th>
                  <th>Latest Version</th>
                </tr>
              </thead>
              <tbody>
                {marketplace.skills.map((skill) => (
                  <tr key={skill.id}>
                    <td>{skill.name}</td>
                    <td>
                      <code>{skill.slug}</code>
                    </td>
                    <td>{skill.status}</td>
                    <td>{skill.trustScore}</td>
                    <td>{skill.latestVersion ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

