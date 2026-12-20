import { getIssue, adfToText } from '../lib/jira';
import { findSimilarIncidents } from '../lib/match';
import { getIncidentSummary, listRecentIncidentSummaries } from '../lib/memoryStore';
import { findRecentChanges, CHANGE_WINDOW_HOURS } from '../lib/changes';

// Access model: Forge documents api.asUser() only for UI Kit modules, so these
// action handlers read Jira as the app. Anyone who can use Rovo on the site can
// read incident memories (symptom, fix, fixer). Install only where incident
// knowledge may be shared with all Rovo users; see README "Data and access".
//
// Rovo action handlers. Inputs are extracted by the LLM, so treat them as hints:
// validate, trim, and prefer the page context (the issue being viewed) when present.

const ISSUE_KEY_PATTERN = /^[A-Z][A-Z0-9_]+-\d+$/;

const cleanKey = (value) => {
  const key = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return ISSUE_KEY_PATTERN.test(key) ? key : null;
};

// Issue id or key from explicit input first, then from the Jira page the user is on.
const resolveIssueRef = (payload) => {
  const fromInput = cleanKey(payload?.issueKey);
  if (fromInput) return fromInput;
  const jira = payload?.context?.jira;
  if (jira?.issueId) return String(jira.issueId);
  return cleanKey(String(jira?.issueKey ?? ''));
};

const isoDate = (epochSeconds) => (epochSeconds ? new Date(epochSeconds * 1000).toISOString().slice(0, 10) : null);

const recordView = (r) => ({
  issueKey: r.issueKey,
  title: r.title,
  resolved: isoDate(r.resolvedAt),
  symptom: r.symptom,
  triedAndFailed: r.failedAttempts ?? [],
  rootCause: r.rootCause,
  fix: r.fix,
  fixedBy: r.fixedBy,
});

const loadIncident = async (ref) => {
  const issue = await getIssue(ref, ['summary', 'description', 'created', 'issuetype']);
  return {
    key: issue.key,
    title: issue.fields?.summary ?? '',
    description: adfToText(issue.fields?.description).trim(),
    createdMs: Date.parse(issue.fields?.created) || Date.now(),
    type: issue.fields?.issuetype?.name ?? '',
  };
};

// "Have we seen this before?" Works from an issue key, the current issue, or free text.
export const findSimilarIncidentsAction = async (payload) => {
  const text = typeof payload?.description === 'string' ? payload.description.trim() : '';
  const ref = resolveIssueRef(payload);

  let incident;
  if (ref) {
    incident = await loadIncident(ref);
    if (text) incident.description = `${incident.description}\n${text}`;
  } else if (text) {
    incident = { key: '', title: text, description: '' };
  } else {
    return { error: 'Give an incident issue key, open an incident, or describe the symptoms.' };
  }

  const { matches, method, searched } = await findSimilarIncidents(incident);
  return {
    incident: incident.key || 'free-text description',
    searchedPastIncidents: searched,
    matchMethod: method,
    matches: matches.map((m) => ({
      ...recordView(m.record),
      confidence: m.confidence,
      whySimilar: m.reason,
    })),
  };
};

// The saved memory (symptom, failed attempts, root cause, fix, fixer) for one resolved incident.
export const getIncidentMemoryAction = async (payload) => {
  const ref = resolveIssueRef(payload);
  if (!ref) return { error: 'Give the incident issue key, for example ITO-123.' };
  const key = ISSUE_KEY_PATTERN.test(ref) ? ref : (await loadIncident(ref)).key;
  const record = await getIncidentSummary(key);
  if (!record) {
    return { issueKey: key, saved: false, note: 'No memory saved yet. Memory is saved when the incident is resolved.' };
  }
  return { saved: true, ...recordView(record) };
};

// What changed in the hours before an incident started.
export const getRecentChangesAction = async (payload) => {
  const ref = resolveIssueRef(payload);
  if (!ref) return { error: 'Give the incident issue key, for example ITO-123.' };
  const hoursInput = Number(payload?.hours);
  const hours = Number.isFinite(hoursInput) && hoursInput > 0 ? Math.min(hoursInput, 168) : CHANGE_WINDOW_HOURS;

  const incident = await loadIncident(ref);
  const changes = await findRecentChanges(incident.createdMs, hours);
  return {
    incident: incident.key,
    incidentStarted: new Date(incident.createdMs).toISOString(),
    windowHours: hours,
    changes: changes.map((c) => ({
      key: c.key,
      title: c.title,
      when: new Date(c.at).toISOString(),
      hoursBeforeIncident: Math.round(((incident.createdMs - c.at) / 3600000) * 10) / 10,
      type: c.type,
      risk: c.risk,
      status: c.status,
      owner: c.who,
      source: c.source,
      // Releases have only a day; hoursBeforeIncident is approximate for them.
      releaseDate: c.releaseDate ?? null,
    })),
  };
};

// Recently resolved incidents in memory, optionally for one project.
export const listRecentIncidentsAction = async (payload) => {
  const daysInput = Number(payload?.days);
  const days = Number.isFinite(daysInput) && daysInput > 0 ? Math.min(daysInput, 365) : 30;
  const projectKey = typeof payload?.projectKey === 'string' ? payload.projectKey.trim().toUpperCase() : '';
  const sinceSeconds = Math.floor(Date.now() / 1000) - days * 86400;

  const records = await listRecentIncidentSummaries(500);
  const filtered = records
    .filter((r) => r.resolvedAt >= sinceSeconds)
    .filter((r) => !projectKey || r.projectKey === projectKey)
    .slice(0, 25);
  return { days, projectKey: projectKey || 'all', count: filtered.length, incidents: filtered.map(recordView) };
};
