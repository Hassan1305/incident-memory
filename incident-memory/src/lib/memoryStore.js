import { kvs } from '@forge/kvs';

// Custom entity declared in manifest.yml under app.storage.entities.
export const INCIDENT_ENTITY = 'incident-summary';

// The entity store rejects empty strings, so every string attribute gets a value.
const NOT_RECORDED = 'Not recorded';
const str = (value) => {
  const s = typeof value === 'string' ? value.trim() : '';
  return s.length > 0 ? s : NOT_RECORDED;
};

const toEpochSeconds = (iso) => {
  const ms = Date.parse(iso ?? '');
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : Math.floor(Date.now() / 1000);
};

export const buildRecord = ({ issue, summary, fixedBy, source }) => ({
  issueKey: issue.key,
  projectKey: issue.fields?.project?.key ?? 'UNKNOWN',
  title: str(issue.fields?.summary),
  symptom: str(summary.symptom),
  failedAttempts: Array.isArray(summary.failedAttempts) ? summary.failedAttempts.filter(Boolean) : [],
  rootCause: str(summary.rootCause),
  fix: str(summary.fix),
  fixedBy: str(fixedBy?.displayName),
  fixedByAccountId: str(fixedBy?.accountId),
  keywords: Array.isArray(summary.keywords) ? summary.keywords.filter(Boolean).slice(0, 15) : [],
  createdAt: toEpochSeconds(issue.fields?.created),
  resolvedAt: toEpochSeconds(issue.fields?.resolutiondate),
  source,
});

export const saveIncidentSummary = (record) =>
  kvs.entity(INCIDENT_ENTITY).set(record.issueKey, record);

export const getIncidentSummary = (issueKey) => kvs.entity(INCIDENT_ENTITY).get(issueKey);
