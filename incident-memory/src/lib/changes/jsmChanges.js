import { searchJql, getFieldIdsByName, getChangeTypeNames } from '../jira';

// Change tickets: Jira Service Management "[System] Change" issues, or any
// issue type named "Change". Sites without such a type get no results here.
const FIELD_NAMES = ['Change start date', 'Change completion date', 'Change type', 'Change risk'];

const fmtJqlDate = (ms) => {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;
};

const optionValue = (v) => (v && typeof v === 'object' ? v.value ?? v.name ?? null : v ?? null);

// Returns changes whose start date, or created date when no start date is set,
// falls inside [fromMs, toMs]. Each item: { source, key, title, at, status, type, risk, who }.
export const findJsmChanges = async (fromMs, toMs) => {
  const changeTypes = await getChangeTypeNames();
  if (changeTypes.length === 0) return [];
  const typeList = changeTypes.map((n) => `"${n.replace(/"/g, '\\"')}"`).join(', ');
  const ids = await getFieldIdsByName(FIELD_NAMES);
  const startId = ids['Change start date'];
  const typeId = ids['Change type'];
  const riskId = ids['Change risk'];

  // JQL dates use the app user's timezone, so search a day wider on each side
  // and apply the exact window in code.
  const from = fmtJqlDate(fromMs - 24 * 3600 * 1000);
  const to = fmtJqlDate(toMs + 24 * 3600 * 1000);
  const windowClauses = [`(created >= "${from}" AND created <= "${to}")`];
  if (startId) {
    windowClauses.push(`("Change start date" >= "${from}" AND "Change start date" <= "${to}")`);
  }
  const jql = `issuetype in (${typeList}) AND (${windowClauses.join(' OR ')}) ORDER BY created DESC`;

  const fields = ['summary', 'status', 'created', 'assignee', 'reporter', 'project'];
  for (const id of [startId, typeId, riskId]) if (id) fields.push(id);

  const issues = await searchJql(jql, fields, 50);
  return issues
    .map((i) => {
      const startIso = startId ? i.fields?.[startId] : null;
      const at = Date.parse(startIso || i.fields?.created);
      return {
        source: 'jsm-change',
        key: i.key,
        title: i.fields?.summary ?? '',
        at,
        atLabel: startIso ? 'planned start' : 'created',
        status: i.fields?.status?.name ?? '',
        type: typeId ? optionValue(i.fields?.[typeId]) : null,
        risk: riskId ? optionValue(i.fields?.[riskId]) : null,
        who: i.fields?.assignee?.displayName ?? i.fields?.reporter?.displayName ?? null,
      };
    })
    .filter((c) => Number.isFinite(c.at) && c.at >= fromMs && c.at <= toMs);
};
