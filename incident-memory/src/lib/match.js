import { budgetedChat, canUseLlm } from './llmBudget';
import { listRecentIncidentSummaries } from './memoryStore';
import { llmModel } from './llmConfig';

const MAX_CANDIDATES = 8; // fewer candidates = smaller rerank prompt
const MAX_MATCHES = 3;
const MIN_CONFIDENCE = 0.6; // 0.5 let unrelated incidents through in testing

const STOPWORDS = new Set(
  'the a an and or of to in on for with is are was were be been it this that from at by as not no after before into over our we they users user issue error errors seeing see getting get some all any can cannot cant failed failing fail still'.split(
    ' '
  )
);

export const tokenize = (text = '') =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9.\-_ ]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-_]+|[.\-_]+$/g, ''))
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));

// Cheap lexical score so the LLM only sees a short list.
const lexicalScore = (queryTokens, record) => {
  const recordText = [record.title, record.symptom, record.rootCause, record.fix].join(' ');
  const recordTokens = new Set(tokenize(recordText));
  const keywordTokens = new Set((record.keywords ?? []).flatMap((k) => tokenize(k)));
  let score = 0;
  for (const t of queryTokens) {
    if (keywordTokens.has(t)) score += 2;
    else if (recordTokens.has(t)) score += 1;
  }
  return score;
};

export const preselectCandidates = (incident, records) => {
  const queryTokens = new Set(tokenize(`${incident.title} ${incident.description}`));
  return records
    .filter((r) => r.issueKey !== incident.key)
    .map((r) => ({ record: r, score: lexicalScore(queryTokens, r) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES)
    .map((c) => c.record);
};

const RERANK_PROMPT = `You match a NEW IT incident to PAST resolved incidents.
Judge similarity by symptom, affected system and likely cause, not by shared generic words.
Return ONLY a JSON object: {"matches":[{"issueKey":"...","confidence":0.0,"reason":"..."}]}
- Include at most ${MAX_MATCHES} matches, best first.
- confidence is 0 to 1. Only include matches with confidence >= ${MIN_CONFIDENCE}.
- reason: one short sentence on why they look alike, stated as fact from the records.
- Return {"matches":[]} if nothing is genuinely similar.`;

const describeCandidate = (r) =>
  [
    `issueKey: ${r.issueKey}`,
    `title: ${r.title}`,
    `symptom: ${r.symptom}`,
    `rootCause: ${r.rootCause}`,
    `fix: ${r.fix}`,
    `keywords: ${(r.keywords ?? []).join(', ')}`,
  ].join('\n');

const parseJsonObject = (raw) => {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('no JSON object in LLM output');
  return JSON.parse(raw.slice(start, end + 1));
};

const messageText = (message) => {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => p?.text ?? '').join('');
  return '';
};

const rerankWithLlm = async (incident, candidates) => {
  const user = [
    'NEW INCIDENT',
    `title: ${incident.title}`,
    `description: ${incident.description.slice(0, 3000) || '(none)'}`,
    '',
    'PAST INCIDENTS',
    ...candidates.map((c, i) => `--- #${i + 1}\n${describeCandidate(c)}`),
  ].join('\n');

  const response = await budgetedChat(
    {
      model: llmModel(),
      max_completion_tokens: 600,
      messages: [
        { role: 'system', content: RERANK_PROMPT },
        { role: 'user', content: user },
      ],
    },
    { issueKey: incident.key || undefined }
  );
  const parsed = parseJsonObject(messageText(response?.choices?.[0]?.message));
  const byKey = new Map(candidates.map((c) => [c.issueKey, c]));
  return (parsed.matches ?? [])
    .filter((m) => byKey.has(m.issueKey) && Number(m.confidence) >= MIN_CONFIDENCE)
    .slice(0, MAX_MATCHES)
    .map((m) => ({ record: byKey.get(m.issueKey), confidence: Number(m.confidence), reason: m.reason ?? '' }));
};

// incident: { key, title, description }
// Returns { matches: [{ record, confidence, reason }], method: 'llm' | 'lexical' | 'none' }
export const findSimilarIncidents = async (incident) => {
  const records = await listRecentIncidentSummaries();
  const candidates = preselectCandidates(incident, records);
  if (candidates.length === 0) return { matches: [], method: 'none', searched: records.length };

  // Skip the paid LLM rerank only when it is switched off or over budget. A single
  // candidate is still reranked: the LLM drops it if it only shares generic words.
  if (!(await canUseLlm())) {
    return {
      matches: candidates.slice(0, MAX_MATCHES).map((record) => ({ record, confidence: null, reason: 'Shares key terms.' })),
      method: 'lexical',
      searched: records.length,
    };
  }

  try {
    const matches = await rerankWithLlm(incident, candidates);
    return { matches, method: 'llm', searched: records.length };
  } catch (err) {
    console.error('LLM rerank failed, using lexical top matches', err?.message, err?.context?.responseText);
    return {
      matches: candidates.slice(0, MAX_MATCHES).map((record) => ({ record, confidence: null, reason: 'Shares key terms.' })),
      method: 'lexical',
      searched: records.length,
    };
  }
};
