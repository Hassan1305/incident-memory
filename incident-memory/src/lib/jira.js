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
};
