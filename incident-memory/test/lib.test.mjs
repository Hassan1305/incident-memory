import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, preselectCandidates } from '../src/lib/match.js';
import { isIncidentType, isResolvedIssue, resolvedDateOf, isChangeType, adfToText, internalCommentPayload } from '../src/lib/jira.js';
import { heuristicSummary } from '../src/lib/summarize.js';
import { buildRecord } from '../src/lib/memoryStore.js';

const record = (issueKey, title, extra = {}) => ({
  issueKey,
  title,
  symptom: '',
  rootCause: '',
  fix: '',
  keywords: [],
  ...extra,
});

test('tokenize drops stopwords, short tokens and punctuation', () => {
  assert.deepEqual(tokenize('Users are seeing HTTP 500 errors on the checkout API!'), ['http', '500', 'checkout', 'api']);
  assert.deepEqual(tokenize(''), []);
});

test('preselectCandidates ranks keyword hits above text hits and skips the incident itself', () => {
  const incident = { key: 'ITO-1', title: 'Checkout API returns 500', description: 'connection pool exhausted' };
  const records = [
    record('ITO-1', 'Checkout API returns 500'),
    record('ITO-2', 'Login page slow'),
    record('ITO-3', 'Checkout outage', { keywords: ['connection pool', 'checkout'] }),
    record('ITO-4', 'Checkout button misaligned'),
  ];
  const keys = preselectCandidates(incident, records).map((r) => r.issueKey);
  assert.deepEqual(keys, ['ITO-3', 'ITO-4']);
});

test('preselectCandidates returns nothing when no terms are shared', () => {
  const incident = { key: 'ITO-9', title: 'Printer offline', description: '' };
  assert.deepEqual(preselectCandidates(incident, [record('ITO-2', 'Database failover')]), []);
});

test('isIncidentType accepts incident types and excludes post-incident reviews', () => {
  assert.equal(isIncidentType('[System] Incident'), true);
  assert.equal(isIncidentType('Security Incident'), true);
  assert.equal(isIncidentType('Post-incident review'), false);
  assert.equal(isIncidentType('Task'), false);
});

test('isChangeType matches JSM change types only', () => {
  assert.equal(isChangeType('[System] Change'), true);
  assert.equal(isChangeType('Change'), true);
  assert.equal(isChangeType('Change request form'), false);
});

test('isResolvedIssue: resolution set OR status category Done', () => {
  assert.equal(isResolvedIssue({ resolution: { name: 'Done' } }), true);
  assert.equal(isResolvedIssue({ status: { statusCategory: { key: 'done' } } }), true);
  assert.equal(isResolvedIssue({ status: { statusCategory: { key: 'indeterminate' } } }), false);
  assert.equal(isResolvedIssue({}), false);
});

test('resolvedDateOf falls back to the status category change date', () => {
  assert.equal(resolvedDateOf({ resolutiondate: 'a', statuscategorychangedate: 'b' }), 'a');
  assert.equal(resolvedDateOf({ statuscategorychangedate: 'b' }), 'b');
  assert.equal(resolvedDateOf({}), null);
});

test('adfToText flattens Atlassian Document Format', () => {
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Restarted pods' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'did not help' }] },
    ],
  };
  const text = adfToText(doc);
  assert.match(text, /Restarted pods/);
  assert.match(text, /did not help/);
});

test('heuristicSummary works without the LLM', () => {
  const summary = heuristicSummary({
    issue: { fields: { summary: 'Checkout 500s' }, descriptionText: 'HTTP 500 on checkout' },
    comments: [{ author: 'Sam', text: 'Raised the pool size, fixed.' }],
  });
  assert.equal(typeof summary.symptom, 'string');
  assert.ok(Array.isArray(summary.failedAttempts));
  assert.ok(Array.isArray(summary.keywords));
});

test('buildRecord uses the Done date when there is no resolution date', () => {
  const r = buildRecord({
    issue: {
      key: 'ITO-5',
      fields: {
        project: { key: 'ITO' },
        summary: 'Checkout 500s',
        created: '2026-12-01T10:00:00.000Z',
        statuscategorychangedate: '2026-12-01T12:00:00.000Z',
      },
    },
    summary: { symptom: 's', failedAttempts: ['a', ''], rootCause: 'r', fix: 'f', keywords: ['k'] },
    fixedBy: { displayName: 'Sam', accountId: 'x' },
    source: 'llm',
  });
  assert.equal(r.resolvedAt, Date.parse('2026-12-01T12:00:00.000Z') / 1000);
  assert.deepEqual(r.failedAttempts, ['a']);
  assert.equal(r.projectKey, 'ITO');
});

test('priceUsd uses the Forge LLM price table', async () => {
  const { priceUsd } = await import('../src/lib/llmBudget.js');
  assert.equal(priceUsd('claude-haiku-4-5-20251001', 1_000_000, 0), 1);
  assert.equal(priceUsd('claude-haiku-4-5-20251001', 0, 1_000_000), 5);
  assert.equal(priceUsd('claude-sonnet-4-6', 1_000_000, 1_000_000), 18);
  // Unknown models are priced high so the budget errs on the safe side.
  assert.ok(priceUsd('some-new-model', 1_000_000, 0) >= 3);
});

test('app comments are internal notes, not visible to customers', () => {
  const payload = internalCommentPayload({ type: 'doc' });
  assert.deepEqual(payload.body, { type: 'doc' });
  assert.deepEqual(payload.properties, [{ key: 'sd.public.comment', value: { internal: true } }]);
});
