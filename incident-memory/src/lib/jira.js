import api, { route } from '@forge/api';

// Issue types we treat as incidents. Matched case-insensitively against the
// issue type name. "Post-incident review" is excluded on purpose.
const INCIDENT_TYPE_PATTERN = /incident/i;
const EXCLUDED_TYPE_PATTERN = /post-incident/i;

export const isIncidentType = (issueTypeName = '') =>
  INCIDENT_TYPE_PATTERN.test(issueTypeName) && !EXCLUDED_TYPE_PATTERN.test(issueTypeName);

// An issue counts as resolved when it has a resolution OR its status is in the
// "Done" category. Some workflows (for example the free Basic ITSM template on a
// site with no resolutions defined) close tickets without setting a resolution.
export const isResolvedIssue = (fields = {}) =>
  Boolean(fields.resolution) || fields.status?.statusCategory?.key === 'done';

// When it was resolved: the resolution date, else when the status category last changed.
export const resolvedDateOf = (fields = {}) => fields.resolutiondate ?? fields.statuscategorychangedate ?? null;

// Status category key ('new' | 'indeterminate' | 'done') for a status id, or null.
export const getStatusCategoryKey = async (statusId) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/status/${statusId}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const status = await res.json();
  return status.statusCategory?.key ?? null;
};

// JQL for "resolved" that matches isResolvedIssue.
export const RESOLVED_JQL = '(resolution is not EMPTY OR statusCategory = Done)';

// asUser: true checks the current user's Jira permissions (use from UI resolvers).
export const getIssue = async (issueIdOrKey, fields = ['summary', 'issuetype', 'project', 'created'], { asUser = false } = {}) => {
  const res = await (asUser ? api.asUser() : api.asApp())
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=${fields.join(',')}`, {
      headers: { Accept: 'application/json' },
    });
  if (!res.ok) {
    throw new Error(`GET issue ${issueIdOrKey} failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
};

// Run a JQL search (enhanced search endpoint). Returns issues from the first page.
export const searchJql = async (jql, fields, maxResults = 50) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, fields, maxResults }),
  });
  if (!res.ok) {
    throw new Error(`JQL search failed: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  return data.issues ?? [];
};

// All issues for a JQL query, following nextPageToken, up to maxTotal.
export const searchJqlAll = async (jql, fields, maxTotal = 500) => {
  const issues = [];
  let nextPageToken;
  do {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) }),
    });
    if (!res.ok) throw new Error(`JQL search failed: ${res.status} ${await res.text()}`);
    const data = await res.json();
    issues.push(...(data.issues ?? []));
    nextPageToken = data.isLast ? undefined : data.nextPageToken;
  } while (nextPageToken && issues.length < maxTotal);
  return issues.slice(0, maxTotal);
};

// Names of all issue types on the site that pass the predicate (deduplicated).
export const getIssueTypeNames = async (predicate) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issuetype`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET issuetype failed: ${res.status}`);
  const types = await res.json();
  return [...new Set(types.map((t) => t.name).filter((n) => predicate(n)))];
};

// Names of all issue types on the site that count as incidents.
export const getIncidentTypeNames = () => getIssueTypeNames(isIncidentType);

// Change ticket types: "[System] Change" (JSM ITSM) or a plain "Change" type.
export const isChangeType = (name = '') => /^(\[System\] )?Change$/i.test(name.trim());
export const getChangeTypeNames = () => getIssueTypeNames(isChangeType);

// Names of all resolutions on the site. New Jira sites start with none, and then
// Jira's Resolve dialog cannot be completed.
export const getResolutionNames = async () => {
  const res = await api.asApp().requestJira(route`/rest/api/3/resolution/search?maxResults=50`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`GET resolution failed: ${res.status}`);
  return ((await res.json()).values ?? []).map((r) => r.name);
};

// Map of field name -> field id, e.g. "Change start date" -> "customfield_10008".
export const getFieldIdsByName = async (names) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/field`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return {};
  const fields = await res.json();
  const wanted = new Set(names.map((n) => n.toLowerCase()));
  return Object.fromEntries(
    fields.filter((f) => wanted.has((f.name ?? '').toLowerCase())).map((f) => [f.name, f.id])
  );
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
// Posts as an internal note: on Jira Service Management a plain comment is
// public, so customers on the portal would see root causes and staff names.
export const internalCommentPayload = (body) => ({
  body,
  properties: [{ key: 'sd.public.comment', value: { internal: true } }],
});

export const addComment = async (issueIdOrKey, body) => {
  const res = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueIdOrKey}/comment`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(internalCommentPayload(body)),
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
