import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import test from "node:test";
import { closeSharedPools, getSharedPool } from "./shared-pool.js";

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

test("the database is told to drop connections a stopped instance left, later than the pool does", async () => {
  let greeting = "";
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", (data) => {
      greeting = data.toString("latin1");
      socket.destroy();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const { port } = server.address() as AddressInfo;
    const pool = getSharedPool(`postgres://u:p@127.0.0.1:${port}/x`);
    await assert.rejects(pool.query("select 1"));
    const sent = /options\0-c idle_session_timeout=(\d+)\0/.exec(greeting);
    assert.ok(sent, "sent when the connection opens");
    assert.ok(Number(sent[1]) > Number(pool.options.idleTimeoutMillis));
  } finally {
    server.close();
  }
});

test("closing gives up every pool, and may be called twice", async () => {
  const pool = getSharedPool("postgres://localhost/e");
  await closeSharedPools();
  await closeSharedPools();
  assert.equal(pool.ended, true);
  assert.notEqual(getSharedPool("postgres://localhost/e"), pool);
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
