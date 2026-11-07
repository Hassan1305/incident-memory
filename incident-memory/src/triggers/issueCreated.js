import { getIssue, addComment, isIncidentType, adfToText, getSiteBaseUrl, adf } from '../lib/jira';
import { findSimilarIncidents } from '../lib/match';

const formatDate = (epochSeconds) =>
  epochSeconds ? new Date(epochSeconds * 1000).toISOString().slice(0, 10) : 'unknown date';

const matchBlocks = (match, baseUrl) => {
  const r = match.record;
  const keyNode = baseUrl ? adf.link(r.issueKey, `${baseUrl}/browse/${r.issueKey}`) : adf.strong(r.issueKey);
  const confidence = match.confidence != null ? ` (${Math.round(match.confidence * 100)}% match)` : '';
  const failed = r.failedAttempts?.length
    ? adf.bulletList(...r.failedAttempts.map((f) => adf.paragraph(adf.text(f))))
    : adf.paragraph(adf.text('None recorded.'));
  return [
    adf.paragraph(keyNode, adf.strong(`: ${r.title}`), adf.text(`, resolved ${formatDate(r.resolvedAt)}${confidence}`)),
    adf.paragraph(adf.strong('Why similar: '), adf.text(match.reason || 'Shares key terms.')),
    adf.paragraph(adf.strong('Tried and failed:')),
    failed,
    adf.paragraph(adf.strong('Root cause: '), adf.text(r.rootCause)),
    adf.paragraph(adf.strong('Fix: '), adf.text(r.fix)),
    adf.paragraph(adf.strong('Fixed by: '), adf.text(r.fixedBy)),
  ];
};

const buildComment = ({ matches, searched }, baseUrl) => {
  if (matches.length === 0) {
    return adf.doc(
      adf.paragraph(
        adf.strong('Incident Memory: '),
        adf.text(`no similar past incidents found (searched ${searched}). This one will be remembered once it is resolved.`)
      )
    );
  }
  return adf.doc(
    adf.paragraph(
      adf.strong('Incident Memory: '),
      adf.text(`${matches.length} similar past incident${matches.length > 1 ? 's' : ''}. Check what already failed before repeating it.`)
    ),
    ...matches.flatMap((m) => matchBlocks(m, baseUrl))
  );
};

// Runs on avi:jira:created:issue. Comments on new incidents with similar past incidents.
export const onIssueCreated = async (event) => {
  const issueId = event?.issue?.id;
  if (!issueId) {
    console.warn('issue created event without issue id', event?.eventType);
    return;
  }

  // Fetch fields directly so we do not depend on the exact event payload shape.
  const issue = await getIssue(issueId, ['summary', 'description', 'issuetype', 'project', 'created']);
  const typeName = issue.fields?.issuetype?.name ?? '';

  if (!isIncidentType(typeName)) {
    console.log(`skip ${issue.key}: type "${typeName}" is not an incident`);
    return;
  }

  const incident = {
    key: issue.key,
    title: issue.fields?.summary ?? '',
    description: adfToText(issue.fields?.description).trim(),
  };

  const [result, baseUrl] = await Promise.all([findSimilarIncidents(incident), getSiteBaseUrl()]);
  await addComment(issue.key, buildComment(result, baseUrl));
  console.log(
    `commented on ${issue.key}: ${result.matches.length} matches via ${result.method} (searched ${result.searched}) ` +
      result.matches.map((m) => `${m.record.issueKey}:${m.confidence}`).join(',')
  );
};
