import { kvs } from '@forge/kvs';
import { addComment, getSiteBaseUrl, adf } from './jira';
import { analyzeIncident, getCachedAnalysis } from './analysis';

// Queue events are delivered at least once and retried when a job throws, so
// remember which incidents already have their comment.
const postedKey = (issueKey) => `comment-posted:${issueKey}`;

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

export const buildComment = (analysis, baseUrl) => {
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

// Comments on a new incident with similar past incidents and recent changes,
// and caches the analysis for the issue panel. Runs on the background queue.
export const analyzeAndComment = async (incident) => {
  if (await kvs.get(postedKey(incident.key))) {
    console.log(`skip ${incident.key}: already commented`);
    return;
  }
  // On a retry, reuse the saved analysis instead of paying for the AI call again.
  const cached = await getCachedAnalysis(incident.key);
  const [analysis, baseUrl] = await Promise.all([cached ?? analyzeIncident(incident), getSiteBaseUrl()]);
  await addComment(incident.key, buildComment(analysis, baseUrl));
  // The comment is posted: a storage error here must not trigger a retry.
  await kvs
    .set(postedKey(incident.key), new Date().toISOString())
    .catch((err) => console.error(`could not mark ${incident.key} as commented`, err?.message));
  console.log(
    `commented on ${incident.key}: ${analysis.matches.length} matches via ${analysis.matchMethod} (searched ${analysis.searched}) ` +
      analysis.matches.map((m) => `${m.issueKey}:${m.confidence}`).join(',') +
      `; ${analysis.changes.length} changes ${analysis.changes.map((c) => c.key).join(',')}`
  );
};
