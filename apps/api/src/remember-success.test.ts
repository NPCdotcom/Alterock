import assert from "node:assert/strict";
import test from "node:test";
import { rememberSuccess } from "./remember-success.js";

test("a failed start is tried again, a finished one is shared", async () => {
  let calls = 0;
  const get = rememberSuccess(async () => {
    calls += 1;
    if (calls === 1) throw new Error("too many connections");
    return { calls };
  });
  const first = await Promise.allSettled([get(), get()]);
  assert.deepEqual(first.map((item) => item.status), ["rejected", "rejected"]);
  assert.equal(calls, 1);
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a, b);
  assert.equal(await get(), a);
  assert.equal(calls, 2);
});
