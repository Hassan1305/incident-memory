import { budgetedChat } from './llmBudget';
import { llmModel } from './llmConfig';

// Model is set in llmConfig.js (Forge environment variable LLM_MODEL).
// Keep the ticket text short: input tokens are most of the LLM cost.
const MAX_INPUT_CHARS = 6000;

const SYSTEM_PROMPT = `You summarize resolved IT incidents into a reusable memory record.
Return ONLY a JSON object, no prose, with exactly these keys:
- "symptom": what users or monitoring saw, one or two sentences.
- "failedAttempts": array of short strings, each one thing that was tried and did NOT fix it. Empty array if none are mentioned.
- "rootCause": the underlying cause, one or two sentences. Use "" if it is not stated.
- "fix": what finally resolved it, one or two sentences. Use "" if it is not stated.
- "keywords": array of up to 10 lowercase keywords (systems, error codes, components) useful for matching similar incidents.
Only use facts present in the ticket. Do not invent causes, fixes, timing or sequence of events.`;

const buildTicketText = ({ issue, comments }) => {
  const parts = [
    `Title: ${issue.fields?.summary ?? ''}`,
    `Description:\n${issue.descriptionText || '(none)'}`,
    `Resolution: ${issue.fields?.resolution?.name ?? '(none)'}`,
    'Comments (oldest first):',
    ...comments.map((c) => `- ${c.author}: ${c.text}`),
  ];
  const text = parts.join('\n');
  return text.length > MAX_INPUT_CHARS ? text.slice(text.length - MAX_INPUT_CHARS) : text;
};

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

// Fallback when the LLM is unavailable: keep what we can see without guessing.
export const heuristicSummary = ({ issue, comments }) => {
  const lastHuman = [...comments].reverse().find((c) => c.text.trim());
  return {
    symptom: (issue.descriptionText || issue.fields?.summary || '').split('\n')[0].slice(0, 400),
    failedAttempts: [],
    rootCause: '',
    fix: lastHuman ? lastHuman.text.slice(0, 400) : '',
    keywords: [],
  };
};

export const summarizeIncident = async ({ issue, comments }) => {
  const response = await budgetedChat(
    {
      model: llmModel(),
      max_completion_tokens: 800,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: buildTicketText({ issue, comments }) },
      ],
    },
    { issueKey: issue.key }
  );
  const raw = messageText(response?.choices?.[0]?.message);
  return parseJsonObject(raw);
};
