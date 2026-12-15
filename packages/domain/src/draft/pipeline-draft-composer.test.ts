import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { createPipelineAwareDraftComposerFromEnv } from "./pipeline-draft-composer.js";
import { MockAnswerDraftComposer } from "./answer-draft-composer.js";

test("pipeline composer stays on A-A when INQUIRY_PIPELINE is split", () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const composer = createPipelineAwareDraftComposerFromEnv(
    {
      INQUIRY_PIPELINE: "split",
      ANSWER_DRAFT_COMPOSER: "mock",
    },
    { taxonomy },
  );
  assert.equal(composer.mode, "mock");
  assert.ok(composer instanceof MockAnswerDraftComposer);
});

test("pipeline composer upgrades to azure_openai wrapper when unified+AOAI", () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const composer = createPipelineAwareDraftComposerFromEnv(
    {
      INQUIRY_PIPELINE: "unified",
      ANSWER_DRAFT_COMPOSER: "azure_openai",
      AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com",
      AZURE_OPENAI_API_KEY: "key",
      AZURE_OPENAI_DEPLOYMENT: "gpt-4o-mini",
    },
    { taxonomy },
  );
  assert.equal(composer.mode, "azure_openai");
  assert.equal(typeof composer.compose, "function");
  assert.ok(!(composer instanceof MockAnswerDraftComposer));
});
