import { graph } from '@forge/teamwork-graph';
import { kvs } from '@forge/kvs';
import { listRecentIncidentSummaries } from './memoryStore';
import { getSiteBaseUrl } from './jira';

// Teamwork Graph connector: every saved incident memory becomes an
// atlassian:document object, linked to its Jira incident, so it shows up in
// Rovo Search, Rovo Chat and other agents across the site.
// The data comes from this site only (no external fetch).

const CONNECTION_KEY = 'teamwork-graph-connection-id';
const OBJECT_TYPE = 'atlassian:document';
const BATCH_SIZE = 100; // setObjects maximum per request

export const getConnectionId = () => kvs.get(CONNECTION_KEY);

const pickField = (event, name) => event?.[name] ?? event?.payload?.[name] ?? event?.context?.[name] ?? null;

const isoFromSeconds = (s) => new Date((s || Math.floor(Date.now() / 1000)) * 1000).toISOString();

// Plain-text body that reads well in search results and Rovo answers.
const documentText = (r) =>
  [
    `Incident ${r.issueKey}: ${r.title}`,
    `Symptom: ${r.symptom}`,
    `Tried and failed: ${(r.failedAttempts ?? []).length ? r.failedAttempts.join('; ') : 'None recorded.'}`,
    `Root cause: ${r.rootCause}`,
    `Fix: ${r.fix}`,
    `Fixed by: ${r.fixedBy}`,
    `Keywords: ${(r.keywords ?? []).join(', ')}`,
  ].join('\n');

export const toGraphDocument = (record, baseUrl) => {
  const updatedAt = isoFromSeconds(record.resolvedAt);
  return {
    schemaVersion: '1.0',
    id: `incident-memory-${record.issueKey}`,
    // Last write wins by greater number; resolution time keeps re-resolves newest.
    updateSequenceNumber: record.resolvedAt || Math.floor(Date.now() / 1000),
    displayName: `Incident memory: ${record.issueKey} ${record.title}`.slice(0, 255),
    description: `Fix: ${record.fix}`.slice(0, 500),
    url: baseUrl ? `${baseUrl}/browse/${record.issueKey}` : `https://jira/browse/${record.issueKey}`,
    createdAt: isoFromSeconds(record.createdAt),
    lastUpdatedAt: updatedAt,
    // Everyone on this site can already see the incidents in Jira.
    permissions: [{ accessControls: [{ principals: [{ type: 'ATLASSIAN_WORKSPACE' }] }] }],
    associations: {
      lastUpdatedAt: updatedAt,
      set: [{ associationType: 'issueIdOrKeys', values: [record.issueKey] }],
    },
    'atlassian:document': {
      type: { category: 'DOCUMENT', mimeType: 'text/plain' },
      content: { mimeType: 'text/plain', text: documentText(record) },
      labels: ['incident-memory', ...(record.keywords ?? []).slice(0, 8)],
    },
  };
};

const logResult = (label, res) => {
  const accepted = res?.results?.accepted?.length ?? 0;
  const rejected = res?.results?.rejected ?? [];
  console.log(`graph ${label}: success=${res?.success} accepted=${accepted} rejected=${rejected.length}`);
  if (!res?.success || rejected.length) {
    console.error('graph rejected', JSON.stringify(rejected).slice(0, 2000), res?.error ?? '');
  }
  return res;
};

// Push records to Teamwork Graph. No-op when no admin has connected the connector.
export const pushRecords = async (records, connectionId) => {
  const connId = connectionId ?? (await getConnectionId());
  if (!connId) {
    console.log('graph: connector not connected, skipping ingestion');
    return { skipped: true };
  }
  const baseUrl = await getSiteBaseUrl();
  const objects = records.map((r) => toGraphDocument(r, baseUrl));
  let accepted = 0;
  for (let i = 0; i < objects.length; i += BATCH_SIZE) {
    const res = logResult(`setObjects ${i}`, await graph.setObjects({ objects: objects.slice(i, i + BATCH_SIZE), connectionId: connId }));
    accepted += res?.results?.accepted?.length ?? 0;
  }
  return { accepted, total: objects.length };
};

export const getIndexStatus = async (issueKey) => {
  const connectionId = await getConnectionId();
  if (!connectionId) return null;
  return graph.getObjectIndexStatusByExternalId({
    objectType: OBJECT_TYPE,
    externalId: `incident-memory-${issueKey}`,
    connectionId,
  });
};

// datasource.onConnectionChange: admin connected, updated or removed the connector.
export const onConnectionChange = async (event) => {
  const action = pickField(event, 'action');
  const connectionId = pickField(event, 'connectionId');
  console.log(`graph connection change: action=${action} connectionId=${connectionId}`);

  if (action === 'DELETED') {
    // Atlassian deletes the connection's data itself; just forget the id.
    await kvs.delete(CONNECTION_KEY);
    return;
  }
  if (!connectionId) {
    console.error('graph connection change without connectionId', JSON.stringify(event).slice(0, 1000));
    return;
  }
  await kvs.set(CONNECTION_KEY, connectionId);

  // Backfill everything already in memory.
  const records = await listRecentIncidentSummaries(1000);
  const result = await pushRecords(records, connectionId);
  console.log(`graph backfill: ${JSON.stringify(result)}`);
};
