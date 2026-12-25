import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { getSharedPool } from "./shared-pool.js";

test("the same database shares one pool that survives a lost idle connection", async () => {
  const pool = getSharedPool("postgres://localhost/a");
  assert.equal(getSharedPool("postgres://localhost/a"), pool);
  assert.notEqual(getSharedPool("postgres://localhost/b"), pool);
  assert.doesNotThrow(() => pool.emit("error", new Error("lost"), {} as never));
});

test("DATABASE_POOL_MAX limits the connections of one instance", () => {
  assert.equal(getSharedPool("postgres://localhost/c").options.max, 10);
  process.env.DATABASE_POOL_MAX = "4";
  try {
    assert.equal(getSharedPool("postgres://localhost/d").options.max, 4);
  } finally {
    delete process.env.DATABASE_POOL_MAX;
  }
});

test("every repository factory uses the shared pool", () => {
  const dir = new URL(".", import.meta.url);
  const factories = readdirSync(dir).filter((name) => /^create-.*\.ts$/.test(name));
  assert.ok(factories.length >= 8);
  for (const name of factories) {
    assert.doesNotMatch(readFileSync(new URL(name, dir), "utf8"), /new Pool\(/, name);
  }
});

test("a held connection never waits for a second one from the same pool", () => {
  const dir = new URL(".", import.meta.url);
  for (const name of readdirSync(dir).filter((n) => /^postgres-.*repository\.ts$/.test(n))) {
    const source = readFileSync(new URL(name, dir), "utf8");
    for (const held of source.split("this.pool.connect()").slice(1)) {
      const body = held.slice(0, held.indexOf("client.release()"));
      assert.doesNotMatch(body, /this\.pool|this\.get/, name);
    }
  }
});
