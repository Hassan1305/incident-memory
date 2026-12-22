import {
  getIssueWithChangelog,
  getComments,
  addComment,
  isIncidentType,
  isResolvedIssue,
  getStatusCategoryKey,
  adfToText,
  adf,
} from './jira';
import { summarizeIncident, heuristicSummary } from './summarize';
import { buildRecord, saveIncidentSummary, getIncidentSummary } from './memoryStore';
import { canUseLlm } from './llmBudget';
import { pushRecords } from './graphConnector';

const ISSUE_FIELDS = [
  'summary',
  'description',
  'issuetype',
  'project',
  'created',
  'resolution',
  'resolutiondate',
  'status',
  'statuscategorychangedate',
  'assignee',
];

// Person who most recently set the resolution (or, failing that, changed the
// status), falling back to the assignee.
const findResolver = (issue) => {
  const histories = [...(issue.changelog?.histories ?? [])].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
  const byField = (field) => histories.find((h) => (h.items ?? []).some((i) => i.field === field && i.to));
  return (byField('resolution') ?? byField('status'))?.author ?? issue.fields?.assignee ?? null;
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

// Summarize a resolved incident and save it to memory (and Teamwork Graph).
// postComment: echo the summary to the ticket (live resolves only, not backfill).
// Returns { saved: true, record } or { saved: false, reason }.
// fromStatusId: set when triggered by a status change; if that previous status
// was already Done, the incident was already resolved and is skipped.
// force: summarize again even if this incident is already in memory.
export const buildMemory = async (issueRef, { postComment = false, fromStatusId = null, force = false } = {}) => {
  const issue = await getIssueWithChangelog(issueRef, ISSUE_FIELDS);
  const typeName = issue.fields?.issuetype?.name ?? '';
  if (!isIncidentType(typeName)) return { saved: false, reason: `type "${typeName}" is not an incident` };
  if (!isResolvedIssue(issue.fields)) return { saved: false, reason: 'not resolved' };
  if (fromStatusId && (await getStatusCategoryKey(fromStatusId)) === 'done') {
    return { saved: false, reason: 'moved between two Done statuses' };
  }
  // Already remembered (for example reopened and resolved again): skip the paid LLM call.
  if (!force && (await getIncidentSummary(issue.key))) {
    return { saved: false, reason: 'already in memory' };
  }

  issue.descriptionText = adfToText(issue.fields?.description).trim();
  const comments = (await getComments(issue.key))
    .filter((c) => c.author?.accountType !== 'app')
    .map((c) => ({ author: c.author?.displayName ?? 'Unknown', text: adfToText(c.body).trim() }))
    .filter((c) => c.text);

  let summary;
  let source = 'llm';
  if (!(await canUseLlm())) {
    // LLM switched off for this environment, or over this month's budget: no paid call.
    summary = heuristicSummary({ issue, comments });
    source = 'heuristic';
  } else {
    try {
      summary = await summarizeIncident({ issue, comments });
    } catch (err) {
      console.error(`LLM summary failed for ${issue.key}, using heuristic`, err?.message, err?.context?.responseText);
      summary = heuristicSummary({ issue, comments });
      source = 'heuristic';
    }
  }

  const record = buildRecord({ issue, summary, fixedBy: findResolver(issue), source });
  await saveIncidentSummary(record);
  try {
    await pushRecords([record]);
  } catch (err) {
    console.error(`graph push failed for ${issue.key}`, err?.message);
  }
  // Last, so a failed comment cannot keep the memory out of Teamwork Graph.
  if (postComment) await addComment(issue.key, confirmationComment(record));
  console.log(`saved memory for ${issue.key} (source=${source}, failed=${record.failedAttempts.length})`);
  return { saved: true, record };
};
