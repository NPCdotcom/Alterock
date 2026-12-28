import assert from "node:assert/strict";
import test from "node:test";
import { retryMigration } from "./retry-migration.js";

const failure = (code: string) => Object.assign(new Error(code), { code });

test("a migration another instance is applying is tried again", async () => {
  const codes = ["23505", "42P07"];
  let runs = 0;
  const result = await retryMigration(async () => {
    const code = codes[runs++];
    if (code) throw failure(code);
    return "done";
  });
  assert.equal(result, "done");
  assert.equal(runs, 3);
});

test("any other failure is reported at once", async () => {
  let runs = 0;
  await assert.rejects(
    retryMigration(async () => {
      runs++;
      throw failure("42601");
    }),
    { code: "42601" },
  );
  assert.equal(runs, 1);
});
