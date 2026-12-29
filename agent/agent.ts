import { defineAgent } from "eve";

export default defineAgent({
  model: "anthropic/claude-sonnet-5.5",
  // No shell, file or web tools: this agent only needs its own six tools.
  defaultTools: false,
  limits: {
    // A search conversation is short; cap runaway sessions.
    sessionUsage: ({ window }) => window.inputTokens - window.cacheReadTokens >= 2_000_000 || (window.costUsd ?? 0) >= 5,
  },
});
