#!/usr/bin/env node
/**
 * Deploy a packaged Functions app without running out of database connections.
 * Usage: node scripts/deploy-function-app.mjs api|worker [--check]
 *
 * Azure starts new instances before the old ones stop, so for a while both hold
 * connections. A second restart during that time is more than the database allows.
 * This script therefore waits for room before each step that restarts the app.
 * --check only reads and reports; it changes nothing.
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const APPS = { api: "func-alterock-api-jw-dev", worker: "func-alterock-worker2-dev" };
const GROUP = "rg-alterock-dev";
const DATABASE = "psql-alterock-dev";
const POLL_MS = Number(process.env.DEPLOY_POLL_MS) || 15_000;
const WAIT_MS = 10 * 60_000;

const [appKey, flag] = process.argv.slice(2);
const app = Object.hasOwn(APPS, appKey ?? "") ? APPS[appKey] : undefined;
if (!app || (flag !== undefined && flag !== "--check")) {
  console.error("Usage: node scripts/deploy-function-app.mjs api|worker [--check]");
  process.exit(1);
}

const deployDir = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), ".deploy");
const zip = join(deployDir, `${appKey}.zip`);
const say = (text) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function az(...args) {
  // az is a .cmd file on Windows, which needs a shell; quote what the shell would split.
  const result =
    process.platform === "win32"
      ? spawnSync(["az", ...args.map((a) => `"${a}"`)].join(" "), { encoding: "utf8", shell: true })
      : spawnSync("az", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`az ${args.slice(0, 3).join(" ")} failed: ${(result.stderr || String(result.error ?? "")).slice(-600)}`);
  }
  return result.stdout.trim();
}
const azJson = (...args) => JSON.parse(az(...args, "-o", "json") || "null");

/**
 * Loads the package in a process of its own and records what it registers. Some
 * functions are registered through helpers, so searching the text would miss them.
 * The process gets no settings, so it cannot reach the database or any service.
 */
function expectedFunctions() {
  const record = `
    const Module = require("node:module");
    const load = Module._load;
    const names = [];
    const app = new Proxy({ hook: new Proxy({}, { get: () => () => {} }) }, {
      get: (target, key) => target[key] ?? ((name) => { if (typeof name === "string") names.push(name); }),
    });
    Module._load = function (id, ...rest) {
      const loaded = load.call(this, id, ...rest);
      return id === "@azure/functions" ? { ...loaded, app } : loaded;
    };
    require(process.argv[1]);
    require("node:fs").writeSync(1, "\\n" + JSON.stringify(names));
    process.exit(0);`;
  const result = spawnSync(process.execPath, ["-e", record, join(deployDir, appKey, "dist", "index.js")], {
    encoding: "utf8",
    env: { SystemRoot: process.env.SystemRoot ?? "", PATH: process.env.PATH ?? "" },
    timeout: 60_000,
  });
  const names = result.status === 0 ? JSON.parse(result.stdout.trim().split("\n").at(-1)) : [];
  if (names.length === 0) {
    throw new Error(`Could not read the functions of the package. Run the package script first. ${(result.stderr ?? "").slice(-400)}`);
  }
  return names;
}

function missingFunctions(expected) {
  const live = new Set(
    azJson("functionapp", "function", "list", "-g", GROUP, "-n", app).map((f) => f.name.split("/").at(-1)),
  );
  return expected.filter((name) => !live.has(name));
}

function connectionLimits(site) {
  const parameter = (name) =>
    Number(azJson("postgres", "flexible-server", "parameter", "show", "-g", GROUP, "-s", DATABASE, "-n", name).value);
  const usable =
    parameter("max_connections") - parameter("reserved_connections") - parameter("superuser_reserved_connections");
  const poolMax = Number(
    az("functionapp", "config", "appsettings", "list", "-g", GROUP, "-n", app,
      "--query", "[?name=='DATABASE_POOL_MAX'].value", "-o", "tsv"),
  );
  const instances = site.properties.siteConfig.functionAppScaleLimit;
  if (!(usable > 0) || !(poolMax > 0) || !(instances > 0)) {
    throw new Error("Could not read the connection limits. DATABASE_POOL_MAX and the scale limit must both be set.");
  }
  return { usable, added: poolMax * instances, room: usable - poolMax * instances };
}

/** The newest per-minute maximum measured at or after `since`, or null while Azure has none. */
function connectionsSince(databaseId, since) {
  const metric = azJson("monitor", "metrics", "list", "--resource", databaseId, "--metric", "active_connections",
    "--interval", "PT1M", "--offset", "10m", "--aggregation", "Maximum");
  const points = (metric.value[0]?.timeseries[0]?.data ?? []).filter(
    (p) => p.maximum !== null && p.maximum !== undefined && Date.parse(p.timeStamp) >= since,
  );
  return points.at(-1)?.maximum ?? null;
}

async function waitForRoom(databaseId, room, since) {
  const end = Date.now() + WAIT_MS;
  let last;
  while (Date.now() < end) {
    const now = connectionsSince(databaseId, since);
    if (now !== last) {
      say(`connections: ${now ?? "no measurement yet"} (need ${room} or fewer)`);
      last = now;
    }
    if (now !== null && now <= room) {
      return;
    }
    await sleep(POLL_MS);
  }
  throw new Error("Database connections did not drop in time. Nothing further was changed.");
}

async function waitForFunctions(expected, ms) {
  const end = Date.now() + ms;
  let missing = missingFunctions(expected);
  while (missing.length > 0 && Date.now() < end) {
    await sleep(POLL_MS);
    missing = missingFunctions(expected);
  }
  return missing;
}

async function main() {
  if (!existsSync(zip)) {
    throw new Error(`${zip} not found. Run the package script first.`);
  }
  const expected = expectedFunctions();
  const subscription = az("account", "show", "--query", "id", "-o", "tsv");
  const siteUrl = `https://management.azure.com/subscriptions/${subscription}/resourceGroups/${GROUP}/providers/Microsoft.Web/sites/${app}`;
  const databaseId = `/subscriptions/${subscription}/resourceGroups/${GROUP}/providers/Microsoft.DBforPostgreSQL/flexibleServers/${DATABASE}`;
  const { usable, added, room } = connectionLimits(azJson("rest", "--url", `${siteUrl}?api-version=2023-12-01`));
  say(`${app}: ${expected.length} functions in the package; ${usable} connections usable, a restart can add ${added}`);

  if (flag === "--check") {
    say(`connections now: ${connectionsSince(databaseId, 0) ?? "no measurement"} (a deployment needs ${room} or fewer)`);
    say(`not in Azure yet: ${missingFunctions(expected).join(", ") || "none"}`);
    return;
  }

  await waitForRoom(databaseId, room, Date.now() - 3 * 60_000);
  say("deploying");
  az("functionapp", "deployment", "source", "config-zip", "-g", GROUP, "-n", app, "--src", zip, "-o", "none");
  // A minute is measured from its start, so skip the one the restart began in.
  let restartedAt = Date.now() + 60_000;

  let missing = await waitForFunctions(expected, 90_000);
  if (missing.length > 0) {
    say(`not registered yet: ${missing.join(", ")}. Syncing once there is room`);
    await waitForRoom(databaseId, room, restartedAt);
    az("rest", "--method", "post", "--url", `${siteUrl}/host/default/sync?api-version=2023-12-01`, "-o", "none");
    restartedAt = Date.now() + 60_000;
    missing = await waitForFunctions(expected, 120_000);
    if (missing.length > 0) {
      throw new Error(`Still not registered: ${missing.join(", ")}`);
    }
  }
  say("all functions registered");
  await waitForRoom(databaseId, room, restartedAt);

  const deployed = join(deployDir, "deployed");
  mkdirSync(deployed, { recursive: true });
  const kept = join(deployed, `${appKey}.zip`);
  if (existsSync(kept)) {
    copyFileSync(kept, join(deployed, `${appKey}.previous.zip`));
  }
  copyFileSync(zip, kept);
  say("done. It is safe to deploy the next app");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
