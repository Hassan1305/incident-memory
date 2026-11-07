import Resolver from '@forge/resolver';
import { enqueueJobs, getBackfillStatus } from '../queue/jobs';
import { listRecentIncidentSummaries } from '../lib/memoryStore';
import { getConnectionId } from '../lib/graphConnector';
import { getIncidentTypeNames, getChangeTypeNames } from '../lib/jira';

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
  const savedKeys = new Set(records.map((r) => r.issueKey));
  const { queuedKeys = [], ...backfill } = status;
  if (backfill.state === 'running') {
    const remaining = queuedKeys.filter((k) => !savedKeys.has(k)).length;
    backfill.remaining = remaining;
    if (remaining === 0) backfill.state = 'done';
  }
  return {
    backfill,
    memoriesSaved: records.length,
    latest: records.slice(0, 5).map((r) => ({ issueKey: r.issueKey, title: r.title, resolvedAt: r.resolvedAt })),
    graphConnected: Boolean(connectionId),
    // What this site has, so admins know what will work.
    setup: { incidentTypes, changeTypes },
  };
});

resolver.define('startBackfill', async () => {
  await enqueueJobs([{ type: 'scan', trigger: 'manual' }]);
  return { queued: true };
});

export const adminHandler = resolver.getDefinitions();
