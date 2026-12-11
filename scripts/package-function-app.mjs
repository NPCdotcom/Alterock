#!/usr/bin/env node
/**
 * Bundle a Functions programming-model v4 entry for zip deploy.
 * Usage: node scripts/package-function-app.mjs api|worker
 */
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appName = process.argv[2];
if (appName !== "api" && appName !== "worker") {
  console.error("Usage: node scripts/package-function-app.mjs api|worker");
  process.exit(1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = join(root, "apps", appName);
const outDir = join(root, ".deploy", appName);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(join(outDir, "dist"), { recursive: true });

await build({
  entryPoints: [join(appDir, "src", "index.ts")],
  outfile: join(outDir, "dist", "index.js"),
  bundle: true,
  platform: "node",
  // CJS loads more reliably under Azure Functions worker indexing than ESM+esbuild shims.
  format: "cjs",
  target: "node22",
  sourcemap: true,
  // Keep native / host-provided packages external.
  external: ["@azure/functions", "pg", "pg-native"],
  logLevel: "info",
});

cpSync(join(appDir, "host.json"), join(outDir, "host.json"));

const packageJson = {
  name: `@alterock/${appName}-azure`,
  version: "0.1.0",
  private: true,
  main: "dist/index.js",
  engines: { node: ">=22" },
  dependencies: {
    "@azure/functions": "^4.7.2",
    ...(appName === "api" || appName === "worker" ? { pg: "^8.16.0" } : {}),
  },
};

writeFileSync(join(outDir, "package.json"), `${JSON.stringify(packageJson, null, 2)}\n`);

const { spawnSync } = await import("node:child_process");
const install = spawnSync(
  process.platform === "win32" ? "npm.cmd" : "npm",
  ["install", "--omit=dev", "--no-fund", "--no-audit"],
  {
    cwd: outDir,
    stdio: "inherit",
    // Windows needs shell to resolve npm.cmd reliably in some environments.
    shell: process.platform === "win32",
  },
);
if (install.status !== 0) {
  console.error("npm install failed in", outDir, install.error ?? "");
  process.exit(install.status ?? 1);
}

// Build a Linux-friendly zip (forward-slash entries) for RUN_FROM_PACKAGE.
const zipPath = join(root, ".deploy", `${appName}.zip`);
rmSync(zipPath, { force: true });
const ps = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open('${zipPath.replace(/'/g, "''")}', [IO.Compression.ZipArchiveMode]::Create)
function Add-Tree([string]$dir, [string]$prefix) {
  Get-ChildItem -LiteralPath $dir -Force | ForEach-Object {
    $name = if ($prefix) { "$prefix/$($_.Name)" } else { $_.Name }
    $name = $name -replace '\\\\','/'
    if ($_.PSIsContainer) { Add-Tree $_.FullName $name }
    else { [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $name, [IO.Compression.CompressionLevel]::Optimal) | Out-Null }
  }
}
Add-Tree '${outDir.replace(/'/g, "''")}' ''
$zip.Dispose()
`;
const zipResult = spawnSync("powershell.exe", ["-NoProfile", "-Command", ps], {
  stdio: "inherit",
  shell: false,
});
if (zipResult.status !== 0) {
  process.exit(zipResult.status ?? 1);
}

console.log(`Packaged ${appName} → ${outDir}`);
console.log(`Zip → ${zipPath}`);
