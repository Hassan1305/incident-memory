import Resolver from '@forge/resolver';
import { enqueueJobs, getBackfillStatus } from '../queue/jobs';
import { listRecentIncidentSummaries } from '../lib/memoryStore';
import { getConnectionId } from '../lib/graphConnector';
import { getIncidentTypeNames, getChangeTypeNames } from '../lib/jira';
import { isLlmEnabled } from '../lib/llmConfig';

// A re-summarize that keeps failing would never finish; stop showing it as running.
const RUN_TIMEOUT_MS = 30 * 60 * 1000;

const resolver = new Resolver();

resolver.define('getAdminStatus', async () => {
  const [status, records, connectionId, incidentTypes, changeTypes] = await Promise.all([
    getBackfillStatus(),
    listRecentIncidentSummaries(1000),
    getConnectionId(),
    getIncidentTypeNames().catch(() => []),
    getChangeTypeNames().catch(() => []),
  ]);
  // A run is done once every queued incident has a saved memory.
  const byKey = new Map(records.map((r) => [r.issueKey, r]));
  const { queuedKeys = [], redoKeys = [], ...backfill } = status;
  if (backfill.state === 'running') {
    const remaining =
      queuedKeys.filter((k) => !byKey.has(k)).length +
      redoKeys.filter((k) => byKey.get(k)?.source === 'heuristic').length;
    backfill.remaining = remaining;
    const timedOut = Date.now() - Date.parse(backfill.startedAt) > RUN_TIMEOUT_MS;
    if (remaining === 0 || timedOut) backfill.state = 'done';
  }
  return {
    backfill,
    memoriesSaved: records.length,
    latest: records.slice(0, 5).map((r) => ({ issueKey: r.issueKey, title: r.title, resolvedAt: r.resolvedAt })),
    graphConnected: Boolean(connectionId),
    heuristicCount: records.filter((r) => r.source === 'heuristic').length,
    llmEnabled: isLlmEnabled(),
    // What this site has, so admins know what will work.
    setup: { incidentTypes, changeTypes },
  };
});

resolver.define('startBackfill', async ({ payload }) => {
  const resummarize = Boolean(payload?.resummarize);
  // Re-summarizing without the LLM would only rebuild the same heuristic summary.
  if (resummarize && !isLlmEnabled()) throw new Error('The LLM is turned off, so summaries cannot be improved yet.');
  await enqueueJobs([{ type: 'scan', trigger: resummarize ? 'manual-resummarize' : 'manual', resummarize }]);
  return { queued: true };
});

export const adminHandler = resolver.getDefinitions();
