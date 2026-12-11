import Resolver from '@forge/resolver';
import { getIssue, adfToText, isIncidentType, isResolvedIssue } from '../lib/jira';
import { getIncidentSummary } from '../lib/memoryStore';
import { getCachedAnalysis, recordView } from '../lib/analysis';
import { enqueueJobs } from '../queue/jobs';

const resolver = new Resolver();

const REFRESH_COOLDOWN_MS = 2 * 60 * 1000;

const PANEL_FIELDS = ['summary', 'description', 'issuetype', 'created', 'resolution', 'status'];

const issueRefFromContext = (context) => context?.extension?.issue?.key ?? context?.extension?.issue?.id ?? null;

const loadIssue = async (context) => {
  const ref = issueRefFromContext(context);
  if (!ref) throw new Error('No issue in context');
  // As the viewing user, so the panel only works for people who can see the issue.
  const issue = await getIssue(ref, PANEL_FIELDS, { asUser: true });
  return {
    key: issue.key,
    title: issue.fields?.summary ?? '',
    description: adfToText(issue.fields?.description).trim(),
    createdMs: Date.parse(issue.fields?.created) || Date.now(),
    typeName: issue.fields?.issuetype?.name ?? '',
    resolved: isResolvedIssue(issue.fields),
    status: issue.fields?.status?.name ?? '',
  };
};

// Everything the panel needs on first render. Never calls the LLM.
resolver.define('getPanel', async ({ context }) => {
  const incident = await loadIssue(context);
  const isIncident = isIncidentType(incident.typeName);
  if (!isIncident) {
    return { issueKey: incident.key, isIncident: false, typeName: incident.typeName };
  }
  const [memory, analysis] = await Promise.all([getIncidentSummary(incident.key), getCachedAnalysis(incident.key)]);
  return {
    issueKey: incident.key,
    isIncident: true,
    typeName: incident.typeName,
    status: incident.status,
    resolved: incident.resolved,
    memory: memory ? recordView(memory) : null,
    analysis: analysis ?? null,
  };
});

// Recompute matches and recent changes. The LLM call can exceed the 25 s UI
// limit, so it runs on the background queue; the panel polls getPanel.
resolver.define('refreshAnalysis', async ({ context }) => {
  const incident = await loadIssue(context);
  if (!isIncidentType(incident.typeName)) return { error: 'Not an incident' };
  // Each refresh can be a paid LLM call, so reuse a result that is only minutes old.
  const cached = await getCachedAnalysis(incident.key);
  const ageMs = cached?.computedAt ? Date.now() - Date.parse(cached.computedAt) : Infinity;
  if (ageMs < REFRESH_COOLDOWN_MS) return { queued: false, recent: true };
  await enqueueJobs([{ type: 'analyze', issueRef: incident.key }]);
  return { queued: true };
});

export const handler = resolver.getDefinitions();
