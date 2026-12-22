import Resolver from '@forge/resolver';
import { enqueueJobs, getBackfillStatus } from '../queue/jobs';
import { listRecentIncidentSummaries } from '../lib/memoryStore';
import { getConnectionId } from '../lib/graphConnector';
import { getIncidentTypeNames, getChangeTypeNames, getResolutionNames } from '../lib/jira';
import { isLlmEnabled } from '../lib/llmConfig';
import {
  canUseLlm,
  getMonthSpend,
  alertThresholdUsd,
  stopThresholdUsd,
  addAlertRecipient,
  getAlertRecipients,
  sendSpendEmail,
} from '../lib/llmBudget';

// A re-summarize that keeps failing would never finish; stop showing it as running.
const RUN_TIMEOUT_MS = 30 * 60 * 1000;

const resolver = new Resolver();

resolver.define('getAdminStatus', async ({ context }) => {
  // Only admins can open this page; whoever does gets the AI spend alert emails.
  await addAlertRecipient(context?.accountId);
  const [status, records, connectionId, incidentTypes, changeTypes, resolutions, spend, llmAllowed, recipients] = await Promise.all([
    getBackfillStatus(),
    listRecentIncidentSummaries(1000),
    getConnectionId(),
    getIncidentTypeNames().catch(() => []),
    getChangeTypeNames().catch(() => []),
    // null means unknown, so a failed check does not show a false warning.
    getResolutionNames().catch((err) => {
      console.error('could not read resolutions', err?.message);
      return null;
    }),
    getMonthSpend(),
    canUseLlm(),
    getAlertRecipients(),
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
    llmEnabled: llmAllowed,
    spend: {
      usd: Math.round(spend.usd * 10000) / 10000,
      calls: spend.calls,
      alertUsd: alertThresholdUsd(),
      stopUsd: stopThresholdUsd(),
      switchedOn: isLlmEnabled(),
      stopped: isLlmEnabled() && !llmAllowed,
      recipients: recipients.length,
    },
    // What this site has, so admins know what will work.
    setup: { incidentTypes, changeTypes, resolutions },
  };
});

resolver.define('startBackfill', async ({ payload }) => {
  const resummarize = Boolean(payload?.resummarize);
  // Re-summarizing without the LLM would only rebuild the same heuristic summary.
  if (resummarize && !(await canUseLlm())) {
    throw new Error("AI is turned off or over this month's budget, so summaries cannot be improved yet.");
  }
  await enqueueJobs([{ type: 'scan', trigger: resummarize ? 'manual-resummarize' : 'manual', resummarize }]);
  return { queued: true };
});

// Sends a sample spend alert to the admins on file, so they know the email arrives.
resolver.define('sendTestAlert', async ({ context }) => {
  await addAlertRecipient(context?.accountId);
  const [latest] = await listRecentIncidentSummaries(1);
  if (!latest) {
    return { sent: false, reason: 'Jira sends the email about an issue, so the app needs at least one incident in memory first.' };
  }
  const spend = await getMonthSpend();
  const result = await sendSpendEmail({
    issueKey: latest.issueKey,
    subject: 'Incident Memory: test of the AI spend alert',
    text:
      `This is a test. Real alerts arrive at $${alertThresholdUsd()} and $${stopThresholdUsd()} of Forge LLM spend in a month. ` +
      `Spend so far this month: $${spend.usd.toFixed(2)}.`,
  });
  return result.sent ? { sent: true, issueKey: latest.issueKey } : result;
});

export const adminHandler = resolver.getDefinitions();
