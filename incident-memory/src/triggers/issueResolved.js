import { enqueueJobs } from '../queue/jobs';

// True when this update set a resolution (moved the issue to resolved).
const isResolveEvent = (event) => {
  if (event?.jiraEventTypeName === 'issue_resolved') return true;
  const items = event?.changelog?.items ?? [];
  return items.some((i) => i.field === 'resolution' && i.to != null && i.to !== '');
};

// Runs on avi:jira:updated:issue. The LLM summary can be slow, so it runs on
// the background queue; this trigger only filters and enqueues.
export const onIssueUpdated = async (event) => {
  if (!isResolveEvent(event)) return;
  const issueId = event?.issue?.id;
  if (!issueId) return;
  await enqueueJobs([{ type: 'summarize', issueRef: String(issueId), postComment: true }]);
  console.log(`queued summarize for issue ${issueId}`);
};
