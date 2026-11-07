import { enqueueJobs } from '../queue/jobs';
import { isIncidentType } from '../lib/jira';

// What this update changed that could mean "resolved":
// - a resolution was set, or
// - the status changed (it may have moved into a Done-category status; workflows
//   without resolutions only do this). The background job checks the category.
const resolveSignal = (event) => {
  const items = event?.changelog?.items ?? [];
  if (event?.jiraEventTypeName === 'issue_resolved') return { kind: 'resolution' };
  if (items.some((i) => i.field === 'resolution' && i.to != null && i.to !== '')) return { kind: 'resolution' };
  const statusItem = items.find((i) => i.field === 'status' && i.to);
  if (statusItem) return { kind: 'status', fromStatusId: statusItem.from ?? null };
  return null;
};

// Runs on avi:jira:updated:issue. The LLM summary can be slow, so it runs on
// the background queue; this trigger only filters and enqueues.
export const onIssueUpdated = async (event) => {
  const signal = resolveSignal(event);
  if (!signal) return;
  const issueId = event?.issue?.id;
  if (!issueId) return;

  // Cheap early filter when the payload includes the issue type.
  const typeName = event?.issue?.fields?.issuetype?.name;
  if (typeName && !isIncidentType(typeName)) return;

  await enqueueJobs([
    {
      type: 'summarize',
      issueRef: String(issueId),
      postComment: true,
      // Lets the job skip moves between two Done statuses (already resolved).
      fromStatusId: signal.kind === 'status' ? signal.fromStatusId : null,
    },
  ]);
  console.log(`queued summarize for issue ${issueId} (${signal.kind})`);
};
