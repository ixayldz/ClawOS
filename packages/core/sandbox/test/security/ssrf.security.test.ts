import { describe, expect, it } from "vitest";

import { SandboxRunner } from "../../src/runner.js";

describe("sandbox ssrf deny policy", () => {
  const runner = new SandboxRunner();

  it("rejects localhost and metadata targets even when allowlisted", async () => {
    await expect(
      runner.execute(
        {
          name: "http.get",
          input: {
            url: "http://127.0.0.1:3000/internal"
          }
        },
        {
          allowedTools: ["http.get"],
          domains: ["127.0.0.1"]
        }
      )
    ).rejects.toThrow("Blocked SSRF target host");
  });

  it("allows public targets", async () => {
    const result = await runner.execute(
      {
        name: "http.get",
        input: {
          url: "https://example.com"
        }
      },
      {
        allowedTools: ["http.get"],
        domains: ["example.com"]
      }
    );

    expect(result.error).not.toContain("Blocked SSRF target host");
  });
});
