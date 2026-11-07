import api, { route } from '@forge/api';

// Issue types we treat as incidents. Matched case-insensitively against the
// issue type name. "Post-incident review" is excluded on purpose.
const INCIDENT_TYPE_PATTERN = /incident/i;
const EXCLUDED_TYPE_PATTERN = /post-incident/i;

export const isIncidentType = (issueTypeName = '') =>
  INCIDENT_TYPE_PATTERN.test(issueTypeName) && !EXCLUDED_TYPE_PATTERN.test(issueTypeName);

export const getIssue = async (issueIdOrKey, fields = ['summary', 'issuetype', 'project', 'created']) => {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=${fields.join(',')}`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) {
    throw new Error(`GET issue ${issueIdOrKey} failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
};

// Site base URL, e.g. https://example.atlassian.net, for building browse links.
export const getSiteBaseUrl = async () => {
  const res = await api.asApp().requestJira(route`/rest/api/3/serverInfo`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const info = await res.json();
  return info.baseUrl ?? null;
};

// Issue with changelog (most recent histories) for working out who resolved it.
export const getIssueWithChangelog = async (issueIdOrKey, fields) => {
  const res = await api
    .asApp()
    .requestJira(
      route`/rest/api/3/issue/${issueIdOrKey}?fields=${fields.join(',')}&expand=changelog`,
      { headers: { Accept: 'application/json' } }
    );
  if (!res.ok) {
    throw new Error(`GET issue ${issueIdOrKey} failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
};

export const getComments = async (issueIdOrKey, max = 100) => {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment?maxResults=${max}&orderBy=created`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) {
    throw new Error(`GET comments ${issueIdOrKey} failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.comments ?? [];
};

// Flatten an ADF document (or plain string) to text.
export const adfToText = (node) => {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content ?? []).map(adfToText).join('');
  const blocky = ['paragraph', 'heading', 'listItem', 'codeBlock', 'blockquote'];
  return blocky.includes(node.type) ? `${inner}\n` : inner;
};

// body is an Atlassian Document Format (ADF) doc.
export const addComment = async (issueIdOrKey, body) => {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ body }),
    });
  if (!res.ok) {
    throw new Error(`POST comment on ${issueIdOrKey} failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
};

// Minimal ADF helpers.
export const adf = {
  doc: (...content) => ({ type: 'doc', version: 1, content }),
  paragraph: (...content) => ({ type: 'paragraph', content }),
  text: (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text }),
  strong: (text) => ({ type: 'text', text, marks: [{ type: 'strong' }] }),
  link: (text, href) => ({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }),
  bulletList: (...items) => ({
    type: 'bulletList',
    content: items.map((item) => ({ type: 'listItem', content: [item] })),
  }),
};
