import assert from "node:assert/strict";
import test from "node:test";
import { formatSseEvent, selectModelForRole } from "../services/aiRouter.js";

test("selectModelForRole returns expected Phase 9 model slugs", () => {
  assert.equal(selectModelForRole("FAST_ROUTER").slug, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(selectModelForRole("DEEP_REASONER").slug, "moonshotai/kimi-k3.1-pro");
  assert.equal(selectModelForRole("EMBEDDER").slug, "nvidia/nemotron-3.5-embed-8b");
});

test("formatSseEvent formats structured SSE frames", () => {
  const frame = formatSseEvent("trace", { step: "routing" });
  assert.equal(frame, 'event: trace\ndata: {"step":"routing"}\n\n');
});
