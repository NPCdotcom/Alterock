import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SERVICE_OPERATOR_ACTOR,
  resolveActor,
} from "./resolve-actor.js";

test("resolveActor defaults to C2 service operator", () => {
  assert.equal(resolveActor(), DEFAULT_SERVICE_OPERATOR_ACTOR);
  assert.equal(resolveActor({ explicitActor: "  " }), DEFAULT_SERVICE_OPERATOR_ACTOR);
});

test("resolveActor uses C1 override when specified", () => {
  assert.equal(
    resolveActor({ explicitActor: "user:alice" }),
    "user:alice",
  );
});
