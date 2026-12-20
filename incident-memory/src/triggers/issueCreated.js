import { getIssue, addComment, isIncidentType, adfToText, getSiteBaseUrl, adf } from '../lib/jira';
import { analyzeIncident } from '../lib/analysis';

const keyLink = (key, baseUrl) => (baseUrl && key ? adf.link(key, `${baseUrl}/browse/${key}`) : adf.strong(key ?? ''));

const matchBlocks = (m, baseUrl) => {
  const confidence = m.confidence != null ? ` (${Math.round(m.confidence * 100)}% match)` : '';
  const failed = m.triedAndFailed?.length
    ? adf.bulletList(...m.triedAndFailed.map((f) => adf.paragraph(adf.text(f))))
    : adf.paragraph(adf.text('None recorded.'));
  return [
    adf.paragraph(
      keyLink(m.issueKey, baseUrl),
      adf.strong(`: ${m.title}`),
      adf.text(`, resolved ${m.resolved ?? 'unknown date'}${confidence}`)
    ),
    adf.paragraph(adf.strong('Why similar: '), adf.text(m.reason || 'Shares key terms.')),
    adf.paragraph(adf.strong('Tried and failed:')),
    failed,
    adf.paragraph(adf.strong('Root cause: '), adf.text(m.rootCause)),
    adf.paragraph(adf.strong('Fix: '), adf.text(m.fix)),
    adf.paragraph(adf.strong('Fixed by: '), adf.text(m.fixedBy)),
  ];
};

const hoursLabel = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min before` : `${Math.round(h)} h before`);

// Releases have a day but no time, so show the day instead of hours.
const whenLabel = (c) => (c.dateOnly ? `released ${c.releaseDate}` : `${hoursLabel(c.hoursBefore)}, ${c.atLabel}`);

const changeItem = (c, baseUrl) => {
  const details = [c.type, c.risk ? `${c.risk} risk` : null, c.status, c.owner].filter(Boolean).join(', ');
  return adf.paragraph(
    c.path && baseUrl ? adf.link(c.key, `${baseUrl}${c.path}`) : keyLink(c.key, baseUrl),
    adf.text(`: ${c.title} (${whenLabel(c)}${details ? `; ${details}` : ''})`)
  );
};

const buildComment = (analysis, baseUrl) => {
  const { matches, changes, searched, windowHours } = analysis;
  const intro =
    searched === 0
      ? adf.paragraph(
          adf.strong('Incident Memory: '),
          adf.text(
            'no resolved incidents are remembered on this site yet. Write what you try in the comments; ' +
              'when this incident is resolved it becomes the first memory, and future incidents will be matched against it.'
          )
        )
      : matches.length === 0
      ? adf.paragraph(
          adf.strong('Incident Memory: '),
          adf.text(`no similar past incidents found (searched ${searched}). This one will be remembered once it is resolved.`)
        )
      : adf.paragraph(
          adf.strong('Incident Memory: '),
          adf.text(`${matches.length} similar past incident${matches.length > 1 ? 's' : ''}. Check what already failed before repeating it.`)
        );
  return adf.doc(
    intro,
    ...matches.flatMap((m) => matchBlocks(m, baseUrl)),
    adf.paragraph(adf.strong(`What changed in the ${windowHours} h before this incident:`)),
    changes.length
      ? adf.bulletList(...changes.map((c) => changeItem(c, baseUrl)))
      : adf.paragraph(adf.text('No change tickets or Jira releases found in that window.'))
  );
};

// Runs on avi:jira:created:issue. Comments on new incidents with similar past
// incidents and recent changes, and caches the analysis for the issue panel.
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
    createdMs: Date.parse(issue.fields?.created) || Date.now(),
  };

  const [analysis, baseUrl] = await Promise.all([analyzeIncident(incident), getSiteBaseUrl()]);
  await addComment(issue.key, buildComment(analysis, baseUrl));
  console.log(
    `commented on ${issue.key}: ${analysis.matches.length} matches via ${analysis.matchMethod} (searched ${analysis.searched}) ` +
      analysis.matches.map((m) => `${m.issueKey}:${m.confidence}`).join(',') +
      `; ${analysis.changes.length} changes ${analysis.changes.map((c) => c.key).join(',')}`
  );
};
