import { findJsmChanges } from './jsmChanges';
import { findReleases } from './releases';

export const CHANGE_WINDOW_HOURS = 24;
const MAX_CHANGES = 5;

// Everything that changed in the window before the incident started, newest first.
// Each source fails independently so one broken source does not hide the others.
export const findRecentChanges = async (incidentStartMs, windowHours = CHANGE_WINDOW_HOURS) => {
  const fromMs = incidentStartMs - windowHours * 3600 * 1000;
  const sources = [
    { name: 'jsm-change', run: () => findJsmChanges(fromMs, incidentStartMs) },
    { name: 'jira-release', run: () => findReleases(fromMs, incidentStartMs) },
  ];

  const results = await Promise.all(
    sources.map(async (s) => {
      try {
        return await s.run();
      } catch (err) {
        console.error(`change source ${s.name} failed`, err?.message);
        return [];
      }
    })
  );

  return results
    .flat()
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_CHANGES);
};
