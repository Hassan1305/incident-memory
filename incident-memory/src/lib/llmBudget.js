import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { chat } from '@forge/llm';
import { isLlmEnabled } from './llmConfig';
import { getSiteBaseUrl } from './jira';

// Monthly spend guard for Forge LLM. Forge has no budget alert of its own, so the
// app counts the tokens each call reports, prices them, and:
//   - at LLM_ALERT_USD (default $1) in a calendar month (UTC): emails the alert recipients
//   - at LLM_STOP_USD (default $5): emails again and stops AI calls until next month
// The app keeps working without AI (basic summaries, keyword matching).
// Override per environment, for example: forge variables set -e production LLM_STOP_USD 10

// USD per 1M tokens [input, output], from the Forge LLM pricing page.
const PRICES = {
  'claude-haiku-4-5-20251001': [1, 5],
  'claude-haiku-5-5': [0.5, 2.5],
  'claude-sonnet-4-5-20250929': [3, 15],
  'claude-sonnet-4-6': [3, 15],
  'claude-sonnet-5': [2, 10],
  'claude-sonnet-5-5': [2, 10],
};
const UNKNOWN_MODEL_PRICE = [15, 75]; // unknown model: assume an expensive one

const RECIPIENTS_KEY = 'llm-alert-recipients';
const MAX_RECIPIENTS = 5;
const LATEST_ISSUE_KEY = 'llm-last-issue';

const envNumber = (name, fallback) => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
export const alertThresholdUsd = () => envNumber('LLM_ALERT_USD', 1);
export const stopThresholdUsd = () => envNumber('LLM_STOP_USD', 5);

const monthKey = (date = new Date()) => `llm-spend:${date.toISOString().slice(0, 7)}`;

export const priceUsd = (model, inputTokens, outputTokens) => {
  const [inPrice, outPrice] = PRICES[model] ?? UNKNOWN_MODEL_PRICE;
  return (inputTokens * inPrice + outputTokens * outPrice) / 1e6;
};

// Rough token count when the response has no usage data: about 4 characters per token.
const estimateTokens = (text) => Math.ceil(String(text ?? '').length / 4);

export const getMonthSpend = async () =>
  (await kvs.get(monthKey())) ?? { usd: 0, calls: 0, inputTokens: 0, outputTokens: 0, alerted: {} };

// AI is allowed when the env switch is on and this month's spend is under the stop limit.
export const canUseLlm = async () => {
  if (!isLlmEnabled()) return false;
  const spend = await getMonthSpend();
  return spend.usd < stopThresholdUsd();
};

// Admins who open the admin page receive the alerts (Jira emails them).
export const addAlertRecipient = async (accountId) => {
  if (!accountId) return;
  const list = (await kvs.get(RECIPIENTS_KEY)) ?? [];
  if (list.includes(accountId)) return;
  await kvs.set(RECIPIENTS_KEY, [accountId, ...list].slice(0, MAX_RECIPIENTS));
};
export const getAlertRecipients = async () => (await kvs.get(RECIPIENTS_KEY)) ?? [];

// Jira sends the email: POST /rest/api/3/issue/{key}/notify (scope write:jira-work).
// It needs an issue, so the alert is attached to the incident that was being processed.
export const sendSpendEmail = async ({ issueKey, subject, text }) => {
  const recipients = await getAlertRecipients();
  if (!issueKey || recipients.length === 0) {
    console.warn(`spend alert not emailed (issue=${issueKey ?? 'none'}, recipients=${recipients.length}): ${subject}`);
    return { sent: false, reason: recipients.length ? 'No incident to attach the email to yet.' : 'No admin has opened the admin page yet.' };
  }
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/notify`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      subject,
      textBody: text,
      to: { reporter: false, assignee: false, watchers: false, voters: false, users: recipients.map((accountId) => ({ accountId })) },
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    console.error(`spend alert email failed: ${res.status} ${body}`);
    let reason = `Jira refused the email (${res.status}).`;
    try {
      const msg = JSON.parse(body)?.errorMessages?.[0];
      if (msg) reason = `Jira refused the email: ${msg}`;
    } catch {
      // keep the status-only reason
    }
    if (/outgoing emails disabled/i.test(body)) reason += ' Turn on outgoing mail in Jira settings, System, Outgoing mail.';
    return { sent: false, reason };
  }
  return { sent: true };
};

const alertText = async (spend, level) => {
  const base = await getSiteBaseUrl().catch(() => '');
  const lines = [
    `Incident Memory has used about $${spend.usd.toFixed(2)} of Forge LLM this month (${spend.calls} AI calls).`,
    level === 'stop'
      ? `That is over the $${stopThresholdUsd()} stop limit, so AI calls are off until next month. The app keeps working with basic summaries and keyword matching.`
      : `That is over the $${alertThresholdUsd()} alert limit. AI calls stop automatically at $${stopThresholdUsd()}.`,
    'Change the limits with the Forge variables LLM_ALERT_USD and LLM_STOP_USD, or turn AI off with LLM_ENABLED=false.',
    base ? `Spend so far is on the app's admin page: ${base}/jira/settings/apps` : '',
  ];
  return lines.filter(Boolean).join('\n\n');
};

const checkThresholds = async (spend, issueKey) => {
  const levels = [
    ['stop', stopThresholdUsd()],
    ['alert', alertThresholdUsd()],
  ];
  for (const [level, limit] of levels) {
    if (spend.usd < limit || spend.alerted?.[level]) continue;
    const now = new Date().toISOString();
    // The stop email also covers the alert, so mark both.
    spend.alerted = { ...spend.alerted, [level]: now, ...(level === 'stop' ? { alert: spend.alerted?.alert ?? now } : {}) };
    await kvs.set(monthKey(), spend);
    const subject =
      level === 'stop'
        ? `Incident Memory: AI stopped at $${limit} Forge LLM spend this month`
        : `Incident Memory: Forge LLM spend passed $${limit} this month`;
    const target = issueKey ?? (await kvs.get(LATEST_ISSUE_KEY));
    await sendSpendEmail({ issueKey: target, subject, text: await alertText(spend, level) }).catch((err) =>
      console.error('spend alert failed', err?.message)
    );
    return; // one email per call is enough; the stop email also covers the alert
  }
};

const recordUsage = async ({ model, usage, prompt, completion, issueKey }) => {
  const inputTokens = usage?.input_tokens ?? estimateTokens(prompt);
  const outputTokens = usage?.output_tokens ?? estimateTokens(completion);
  const spend = await getMonthSpend();
  spend.usd += priceUsd(model, inputTokens, outputTokens);
  spend.calls += 1;
  spend.inputTokens += inputTokens;
  spend.outputTokens += outputTokens;
  await kvs.set(monthKey(), spend);
  if (issueKey) await kvs.set(LATEST_ISSUE_KEY, issueKey);
  await checkThresholds(spend, issueKey);
};

// Drop-in for chat() that refuses over budget and records what each call costs.
// issueKey: the incident being processed, used to attach the alert email.
export const budgetedChat = async (params, { issueKey } = {}) => {
  if (!(await canUseLlm())) throw new Error('Forge LLM is off or over this month\'s budget');
  const response = await chat(params);
  const prompt = (params.messages ?? []).map((m) => m.content).join('\n');
  const completion = (response?.choices ?? []).map((c) => JSON.stringify(c?.message?.content ?? '')).join('\n');
  try {
    await recordUsage({ model: params.model, usage: response?.usage, prompt, completion, issueKey });
  } catch (err) {
    console.error('could not record LLM usage', err?.message);
  }
  return response;
};
