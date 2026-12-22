import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { buildMemory } from '../lib/memoryBuilder';
import { analyzeIncident } from '../lib/analysis';
import { analyzeAndComment } from '../lib/incidentComment';
import { getIssue, adfToText, searchJqlAll, getIncidentTypeNames, RESOLVED_JQL } from '../lib/jira';
import { getIncidentSummary } from '../lib/memoryStore';

// One background queue for all slow work (LLM calls). Consumers may run up to
// 900 s, while UI resolvers are limited to 25 s.
export const JOB_QUEUE = 'incident-memory-jobs';
const queue = new Queue({ key: JOB_QUEUE });

const PUSH_BATCH = 50; // max events per push
const LLM_CONCURRENCY = { key: 'llm', limit: 2 }; // keep well under the LLM rate limits
// New incidents get their own slots, so a running backfill never delays them.
const LIVE_CONCURRENCY = { key: 'llm-live', limit: 2 };

const concurrencyFor = (type) => {
  if (type === 'scan') return {};
  return { concurrency: type === 'comment' ? LIVE_CONCURRENCY : LLM_CONCURRENCY };
};

export const BACKFILL_STATUS_KEY = 'backfill-status';
const BACKFILL_DAYS = 365;
const BACKFILL_MAX = 50; // each backfilled incident is one paid LLM summary

// jobs: [{ type, ... }]. Optional delayInSeconds per job.
export const enqueueJobs = async (jobs) => {
  for (let i = 0; i < jobs.length; i += PUSH_BATCH) {
    await queue.push(
      jobs.slice(i, i + PUSH_BATCH).map(({ delayInSeconds, ...body }) => ({
        body,
        ...(delayInSeconds ? { delayInSeconds } : {}),
        ...concurrencyFor(body.type),
      }))
    );
  }
};

export const getBackfillStatus = async () => (await kvs.get(BACKFILL_STATUS_KEY)) ?? { state: 'never-run' };

// Find resolved incidents from the last year that are not in memory yet and
// queue a summarize job for each.
// resummarize: also redo memories saved with the heuristic summary (LLM was off
// or failed), so they get a proper LLM summary once the LLM is on.
const runBackfillScan = async (trigger, { resummarize = false } = {}) => {
  const typeNames = await getIncidentTypeNames();
  if (typeNames.length === 0) {
    await kvs.set(BACKFILL_STATUS_KEY, {
      state: 'done',
      trigger,
      startedAt: new Date().toISOString(),
      found: 0,
      queued: 0,
      note: 'No incident issue types on this site yet. Create an IT service management project, then run the backfill again.',
    });
    console.log('backfill scan: no incident issue types on this site');
    return;
  }
  const typeList = typeNames.map((n) => `"${n.replace(/"/g, '\\"')}"`).join(', ');
  // Resolution set OR status in Done (some workflows never set a resolution).
  const jql = `issuetype in (${typeList}) AND ${RESOLVED_JQL} AND updated >= -${BACKFILL_DAYS}d ORDER BY updated DESC`;
  const issues = await searchJqlAll(jql, ['summary'], BACKFILL_MAX);

  const missing = [];
  const redo = [];
  for (const i of issues) {
    const existing = await getIncidentSummary(i.key);
    if (!existing) missing.push(i.key);
    else if (resummarize && existing.source === 'heuristic') redo.push(i.key);
  }
  await enqueueJobs([
    ...missing.map((key) => ({ type: 'summarize', issueRef: key, postComment: false, backfill: true })),
    ...redo.map((key) => ({ type: 'summarize', issueRef: key, postComment: false, backfill: true, force: true })),
  ]);
  const queued = missing.length + redo.length;
  await kvs.set(BACKFILL_STATUS_KEY, {
    state: queued ? 'running' : 'done',
    trigger,
    resummarize,
    startedAt: new Date().toISOString(),
    found: issues.length,
    alreadySaved: issues.length - missing.length,
    queued,
    resummarized: redo.length,
    // Kept so the admin page can tell when every queued incident is saved.
    queuedKeys: missing,
    redoKeys: redo,
  });
  console.log(`backfill scan: found=${issues.length} queued=${missing.length} resummarize=${redo.length}`);
};

const loadIncident = async (issueRef) => {
  const issue = await getIssue(issueRef, ['summary', 'description', 'created']);
  return {
    key: issue.key,
    title: issue.fields?.summary ?? '',
    description: adfToText(issue.fields?.description).trim(),
    createdMs: Date.parse(issue.fields?.created) || Date.now(),
  };
};

// consumer module handler. Payload is on event.body.
export const handleJob = async (event) => {
  const job = event?.body ?? {};
  switch (job.type) {
    case 'summarize': {
      const result = await buildMemory(job.issueRef, {
        postComment: Boolean(job.postComment),
        fromStatusId: job.fromStatusId ?? null,
        force: Boolean(job.force),
      });
      if (!result.saved) console.log(`summarize skipped ${job.issueRef}: ${result.reason}`);
      return;
    }
    case 'comment':
      await analyzeAndComment(await loadIncident(job.issueRef));
      return;
    case 'analyze': {
      const incident = await loadIncident(job.issueRef);
      await analyzeIncident(incident);
      console.log(`analyzed ${incident.key}`);
      return;
    }
    case 'scan':
      await runBackfillScan(job.trigger ?? 'manual', { resummarize: Boolean(job.resummarize) });
      return;
    default:
      console.warn('unknown job type', job.type);
  }
};
