import api, { route } from '@forge/api';

// Jira releases (project versions marked "released") as change records.
// Works on any Jira site, including free ones without JSM change tickets.
// Jira stores only the release DAY (no time), so these are matched by date.

const MAX_PROJECTS = 50;
const MAX_VERSIONS_PER_PROJECT = 20;
const PARALLEL = 8; // project version lookups in flight at once

const dayString = (ms) => new Date(ms).toISOString().slice(0, 10);

const getJson = async (path) => {
  const res = await api.asApp().requestJira(path, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`GET failed: ${res.status}`);
  return res.json();
};

// Returns releases whose release day falls inside [fromMs, toMs].
// Each item: { source, key, title, at, atLabel, dateOnly, releaseDate, status, who, type, risk }.
export const findReleases = async (fromMs, toMs) => {
  const fromDay = dayString(fromMs);
  const toDay = dayString(toMs);

  const projects = await getJson(route`/rest/api/3/project/search?maxResults=${MAX_PROJECTS}&orderBy=lastIssueUpdatedTime`);
  const list = projects.values ?? [];
  // Look up versions a few projects at a time; sequential calls were slow on
  // sites with many projects.
  const perProject = [];
  for (let i = 0; i < list.length; i += PARALLEL) {
    const batch = list.slice(i, i + PARALLEL);
    perProject.push(
      ...(await Promise.all(
        batch.map((p) =>
          getJson(route`/rest/api/3/project/${p.id}/version?status=released&orderBy=-releaseDate&maxResults=${MAX_VERSIONS_PER_PROJECT}`)
            .then((versions) => ({ p, versions }))
            .catch(() => null) // project not readable by the app; skip it
        )
      ))
    );
  }
  const results = [];
  for (const entry of perProject) {
    if (!entry) continue;
    const { p, versions } = entry;
    for (const v of versions.values ?? []) {
      if (!v.releaseDate || v.releaseDate < fromDay || v.releaseDate > toDay) continue;
      // Place the release inside the window so it sorts sensibly; the UI shows the day, not hours.
      const at = Math.min(toMs, Math.max(fromMs, Date.parse(`${v.releaseDate}T00:00:00Z`)));
      results.push({
        source: 'jira-release',
        key: p.key,
        // Link to the release page, not the project.
        path: `/projects/${p.key}/versions/${v.id}`,
        title: `Release ${v.name}${v.description ? `: ${v.description}` : ''}`,
        at,
        atLabel: 'release day',
        dateOnly: true,
        releaseDate: v.releaseDate,
        status: null,
        type: null,
        risk: null,
        who: null,
      });
    }
  }
  return results;
};
