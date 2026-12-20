import { kvs } from '@forge/kvs';
import { findSimilarIncidents } from './match';
import { findRecentChanges, CHANGE_WINDOW_HOURS } from './changes';

// Matching uses an LLM call, so results are computed once per incident (on
// creation or on demand) and cached for the issue panel and Rovo.
const cacheKey = (issueKey) => `analysis:${issueKey}`;

const isoDate = (epochSeconds) => (epochSeconds ? new Date(epochSeconds * 1000).toISOString().slice(0, 10) : null);

// Compact, display-ready view of a stored incident memory.
export const recordView = (r) => ({
  issueKey: r.issueKey,
  title: r.title,
  resolved: isoDate(r.resolvedAt),
  symptom: r.symptom,
  triedAndFailed: r.failedAttempts ?? [],
  rootCause: r.rootCause,
  fix: r.fix,
  fixedBy: r.fixedBy,
  fixedByAccountId: r.fixedByAccountId && r.fixedByAccountId !== 'Not recorded' ? r.fixedByAccountId : null,
});

// incident: { key, title, description, createdMs }
export const analyzeIncident = async (incident) => {
  const [similar, changes] = await Promise.all([
    findSimilarIncidents(incident),
    findRecentChanges(incident.createdMs),
  ]);
  const analysis = {
    issueKey: incident.key,
    computedAt: new Date().toISOString(),
    matchMethod: similar.method,
    searched: similar.searched,
    windowHours: CHANGE_WINDOW_HOURS,
    incidentStartedAt: new Date(incident.createdMs).toISOString(),
    matches: similar.matches.map((m) => ({ ...recordView(m.record), confidence: m.confidence, reason: m.reason })),
    changes: changes.map((c) => ({
      key: c.key,
      title: c.title,
      at: new Date(c.at).toISOString(),
      hoursBefore: Math.round(((incident.createdMs - c.at) / 3600000) * 10) / 10,
      atLabel: c.atLabel,
      // Releases only have a day, not a time.
      dateOnly: Boolean(c.dateOnly),
      releaseDate: c.releaseDate ?? null,
      type: c.type,
      risk: c.risk,
      status: c.status,
      owner: c.who,
      source: c.source,
      path: c.path ?? null,
    })),
  };
  await kvs.set(cacheKey(incident.key), analysis);
  return analysis;
};

export const getCachedAnalysis = (issueKey) => kvs.get(cacheKey(issueKey));
