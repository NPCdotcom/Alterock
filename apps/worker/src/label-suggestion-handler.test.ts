import assert from "node:assert/strict";
import test from "node:test";
import { labelSuggestionSettings, runLabelSuggestions } from "./label-suggestion-handler.js";

const ready = {
  LABEL_SUGGESTIONS: "record",
  DATABASE_URL: "postgres://nowhere.invalid/x",
  AZURE_OPENAI_ENDPOINT: "https://ai.invalid",
  AZURE_OPENAI_API_KEY: "test",
  AZURE_OPENAI_DEPLOYMENT: "chat",
  AZURE_OPENAI_EMBEDDING_DEPLOYMENT: "embed",
};

test("label suggestions are off unless every setting is there", async () => {
  assert.equal(labelSuggestionSettings(ready)?.config.deployment, "embed");
  for (const name of Object.keys(ready).filter((key) => key !== "AZURE_OPENAI_DEPLOYMENT")) {
    assert.equal(labelSuggestionSettings({ ...ready, [name]: undefined }), null, name);
  }
  assert.equal(labelSuggestionSettings({ ...ready, LABEL_SUGGESTIONS: "off" }), null);
  // Off means that not even the database is asked.
  assert.deepEqual(await runLabelSuggestions({ ...ready, LABEL_SUGGESTIONS: undefined }), {
    kind: "idle",
  });
});
