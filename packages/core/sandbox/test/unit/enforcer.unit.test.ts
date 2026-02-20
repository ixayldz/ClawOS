import { describe, expect, it } from "vitest";

import { ManifestEnforcer } from "../../src/manifest/enforcer.js";

describe("ManifestEnforcer", () => {
  const enforcer = new ManifestEnforcer();

  it("allows declared tool", () => {
    const result = enforcer.check(
      {
        name: "notes.echo",
        input: {
          text: "hello"
        }
      },
      {
        allowedTools: ["notes.echo"]
      }
    );

    expect(result.allowed).toBe(true);
  });

  it("denies undeclared tool", () => {
    const result = enforcer.check(
      {
        name: "fs.delete",
        input: {
          path: "/tmp/a"
        }
      },
      {
        allowedTools: ["notes.echo"]
      }
    );

    expect(result.allowed).toBe(false);
  });

  it("denies path outside manifest scope", () => {
    const result = enforcer.check(
      {
        name: "fs.read",
        input: {
          path: "/etc/passwd"
        }
      },
      {
        allowedTools: ["fs.read"],
        paths: ["/workspace"]
      }
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("Path");
  });

  it("denies url outside allowlist", () => {
    const result = enforcer.check(
      {
        name: "http.get",
        input: {
          url: "https://example.org/resource"
        }
      },
      {
        allowedTools: ["http.get"],
        domains: ["example.com"]
      }
    );

    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("allowlist");
  });
});
