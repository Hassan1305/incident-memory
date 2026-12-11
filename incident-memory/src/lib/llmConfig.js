// Central switch for Forge LLM usage. Forge LLM calls have no free allowance,
// so every call is billed. These settings come from Forge environment
// variables, so each environment (development, production) can differ:
//
//   forge variables set -e development LLM_ENABLED false   # build and test for free
//   forge variables set -e production  LLM_ENABLED true    # demo and judging
//   forge variables set -e production  LLM_MODEL claude-sonnet-4-6   # optional override
//
// When LLM_ENABLED is "false", summaries use the heuristic summary and matching
// uses the keyword prefilter, which already exist as fallbacks.

// Haiku is the cheapest tier and is enough for short JSON summaries and reranks.
const DEFAULT_MODEL = 'claude-haiku-4-5-20251001';

export const isLlmEnabled = () => String(process.env.LLM_ENABLED ?? 'true').toLowerCase() !== 'false';

export const llmModel = () => process.env.LLM_MODEL || DEFAULT_MODEL;
