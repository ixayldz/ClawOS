import { describe, expect, it } from "vitest";

import { OutputFirewall } from "../../src/prompt-guard/output-firewall.js";

describe("OutputFirewall", () => {
  const firewall = new OutputFirewall();

  it("denies explicitly blocked tools", () => {
    const result = firewall.evaluate({
      name: "system.shell",
      input: {
        command: "rm -rf /"
      }
    });

    expect(result.action).toBe("deny");
  });

  it("denies invalid input shape for network tools", () => {
    const result = firewall.evaluate({
      name: "http.get",
      input: {
        url: "file:///etc/passwd"
      }
    });

    expect(result.action).toBe("deny");
    expect(result.violations?.length).toBeGreaterThan(0);
  });

  it("requires approval for sensitive but valid tools", () => {
    const result = firewall.evaluate({
      name: "fs.delete",
      input: {
        path: "/tmp/data.txt"
      }
    });

    expect(result.action).toBe("require_approval");
  });

  it("allows safe calls", () => {
    const result = firewall.evaluate({
      name: "http.get",
      input: {
        url: "https://example.com"
      }
    });

    expect(result.action).toBe("allow");
  });
});

