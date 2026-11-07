import { getIssue, addComment, isIncidentType, adf } from '../lib/jira';

// Runs on avi:jira:created:issue. Comments on new incident tickets.
// Later steps replace the placeholder text with matches, failed attempts
// and recent changes.
export const onIssueCreated = async (event) => {
  const issueId = event?.issue?.id;
  if (!issueId) {
    console.warn('issue created event without issue id', event?.eventType);
    return;
  }

  // Fetch fields directly so we do not depend on the exact event payload shape.
  const issue = await getIssue(issueId);
  const typeName = issue.fields?.issuetype?.name ?? '';

  if (!isIncidentType(typeName)) {
    console.log(`skip ${issue.key}: type "${typeName}" is not an incident`);
    return;
  }

  const body = adf.doc(
    adf.paragraph(
      adf.strong('Incident Memory: '),
      adf.text('checking past incidents for anything similar to this one.')
    ),
    adf.paragraph(
      adf.text('Similar incidents, what was tried and failed, the final fix, and recent changes will appear here.')
    )
  );

  await addComment(issue.key, body);
  console.log(`commented on ${issue.key} (${typeName})`);
};
