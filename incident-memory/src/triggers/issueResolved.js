import {
  getIssueWithChangelog,
  getComments,
  addComment,
  isIncidentType,
  adfToText,
  adf,
} from '../lib/jira';
import { summarizeIncident, heuristicSummary } from '../lib/summarize';
import { buildRecord, saveIncidentSummary } from '../lib/memoryStore';
import { pushRecords } from '../lib/graphConnector';

const ISSUE_FIELDS = [
  'summary',
  'description',
  'issuetype',
  'project',
  'created',
  'resolution',
  'resolutiondate',
  'assignee',
];

// True when this update set a resolution (moved the issue to resolved).
const isResolveEvent = (event) => {
  if (event?.jiraEventTypeName === 'issue_resolved') return true;
  const items = event?.changelog?.items ?? [];
  return items.some((i) => i.field === 'resolution' && i.to != null && i.to !== '');
};

// Person who set the resolution most recently, falling back to the assignee.
const findResolver = (issue) => {
  const histories = issue.changelog?.histories ?? [];
  const resolving = histories
    .filter((h) => (h.items ?? []).some((i) => i.field === 'resolution' && i.to))
    .sort((a, b) => Date.parse(b.created) - Date.parse(a.created))[0];
  return resolving?.author ?? issue.fields?.assignee ?? null;
};

const confirmationComment = (record) => {
  const failed = record.failedAttempts.length
    ? adf.bulletList(...record.failedAttempts.map((f) => adf.paragraph(adf.text(f))))
    : adf.paragraph(adf.text('None recorded.'));
  return adf.doc(
    adf.paragraph(adf.strong('Incident Memory saved this incident.')),
    adf.paragraph(adf.strong('Symptom: '), adf.text(record.symptom)),
    adf.paragraph(adf.strong('What was tried and failed:')),
    failed,
    adf.paragraph(adf.strong('Root cause: '), adf.text(record.rootCause)),
    adf.paragraph(adf.strong('Fix: '), adf.text(record.fix)),
    adf.paragraph(adf.strong('Fixed by: '), adf.text(record.fixedBy))
  );
};

// Runs on avi:jira:updated:issue. Saves a memory record when an incident is resolved.
export const onIssueUpdated = async (event) => {
  if (!isResolveEvent(event)) return;

  const issueId = event?.issue?.id;
  if (!issueId) return;

  const issue = await getIssueWithChangelog(issueId, ISSUE_FIELDS);
  const typeName = issue.fields?.issuetype?.name ?? '';
  if (!isIncidentType(typeName)) {
    console.log(`skip ${issue.key}: type "${typeName}" is not an incident`);
    return;
  }
  if (!issue.fields?.resolution) {
    console.log(`skip ${issue.key}: no resolution set`);
    return;
  }

  issue.descriptionText = adfToText(issue.fields?.description).trim();
  const comments = (await getComments(issue.key))
    .filter((c) => c.author?.accountType !== 'app')
    .map((c) => ({ author: c.author?.displayName ?? 'Unknown', text: adfToText(c.body).trim() }))
    .filter((c) => c.text);

  let summary;
  let source = 'llm';
  try {
    summary = await summarizeIncident({ issue, comments });
  } catch (err) {
    console.error(`LLM summary failed for ${issue.key}, using heuristic`, err?.message, err?.context?.responseText);
    summary = heuristicSummary({ issue, comments });
    source = 'heuristic';
  }

  const record = buildRecord({ issue, summary, fixedBy: findResolver(issue), source });
  await saveIncidentSummary(record);
  await addComment(issue.key, confirmationComment(record));
  try {
    await pushRecords([record]);
  } catch (err) {
    console.error(`graph push failed for ${issue.key}`, err?.message);
  }
  console.log(`saved memory for ${issue.key} (source=${source}, failed=${record.failedAttempts.length})`);
};
