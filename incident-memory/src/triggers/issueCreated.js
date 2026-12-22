import { getIssue, isIncidentType } from '../lib/jira';
import { enqueueJobs } from '../queue/jobs';

// Runs on avi:jira:created:issue. Matching can be a slow LLM call, so this
// trigger only checks the issue type and queues the work.
export const onIssueCreated = async (event) => {
  const issueId = event?.issue?.id;
  if (!issueId) {
    console.warn('issue created event without issue id', event?.eventType);
    return;
  }

  // Fetch the type directly so we do not depend on the exact event payload shape.
  const issue = await getIssue(issueId, ['issuetype']);
  const typeName = issue.fields?.issuetype?.name ?? '';
  if (!isIncidentType(typeName)) {
    console.log(`skip ${issue.key}: type "${typeName}" is not an incident`);
    return;
  }

  await enqueueJobs([{ type: 'comment', issueRef: issue.key }]);
  console.log(`queued comment for ${issue.key}`);
};
