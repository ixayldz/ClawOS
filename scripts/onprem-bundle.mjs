import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, resolve } from "node:path";

const SOURCE_DIR = resolve(process.cwd(), "configs", "onprem");
const OUTPUT_DIR = resolve(process.cwd(), "reports", "onprem-kit");

function walkFiles(dir) {
  const entries = readdirSync(dir, {
    withFileTypes: true
  });
  const files = [];

  for (const entry of entries) {
    const absolutePath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(absolutePath));
    } else if (entry.isFile()) {
      files.push(absolutePath);
    }
  }

  return files;
}

function hashFile(path) {
  const content = readFileSync(path);
  const hash = createHash("sha256");
  hash.update(content);
  return hash.digest("hex");
}

function main() {
  if (!statSync(SOURCE_DIR).isDirectory()) {
    throw new Error(`On-prem source directory not found: ${SOURCE_DIR}`);
  }

  rmSync(OUTPUT_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_DIR, { recursive: true });
  cpSync(SOURCE_DIR, OUTPUT_DIR, { recursive: true });

  const files = walkFiles(OUTPUT_DIR).sort((a, b) => a.localeCompare(b));
  const checksums = files.map((absolutePath) => {
    const relPath = relative(OUTPUT_DIR, absolutePath).replaceAll("\\", "/");
    return {
      path: relPath,
      sha256: hashFile(absolutePath)
    };
  });

  const manifest = {
    generatedAt: new Date().toISOString(),
    sourceDir: relative(process.cwd(), SOURCE_DIR).replaceAll("\\", "/"),
    outputDir: relative(process.cwd(), OUTPUT_DIR).replaceAll("\\", "/"),
    fileCount: checksums.length,
    checksums
  };

  const checksumLines = checksums.map((entry) => `${entry.sha256}  ${entry.path}`).join("\n");
  writeFileSync(join(OUTPUT_DIR, "checksums.sha256"), `${checksumLines}\n`, "utf8");
  writeFileSync(join(OUTPUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  writeFileSync(
    join(OUTPUT_DIR, "manifest.md"),
    [
      "# On-Prem Bundle Manifest",
      "",
      `Generated: ${manifest.generatedAt}`,
      "",
      `File Count: ${manifest.fileCount}`,
      "",
      "| File | SHA-256 |",
      "|---|---|",
      ...checksums.map((entry) => `| ${entry.path} | ${entry.sha256} |`)
    ].join("\n") + "\n",
    "utf8"
  );
}

main();
