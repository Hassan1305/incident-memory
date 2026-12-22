# Incident Memory: testing guide for judges

Time needed: about 10 minutes. Steps 1 to 5 work on a brand-new free Jira site. Steps 6 to 8 need the features named in each step.

## 1. Install

1. Open the installation link from the Devpost submission. You must be a site admin.
2. Choose your site and **Jira**, review the permissions, and install.
3. About a minute after install, the app scans your site for incidents resolved in the last 365 days and remembers them. On an empty site there is nothing to scan; that's fine.

Check: **Settings (gear icon) > Marketplace apps > Incident Memory**. The **Setup check** tells you what your site has.

## 2. Make sure you have an incident project

You need a Jira Service Management project with an **Incident** issue type. Skip this if you already have one.

1. In Jira, open **Spaces** in the sidebar and click **+** (Create).
2. Pick a **Service management** template. **Basic IT service management** is free and works. It adds the `[System] Incident` type.
3. Any name and key, for example `Ops Test` / `OPS`. Pick any team type.
4. **New sites only:** a brand-new Jira site has no resolutions, and Jira's Resolve dialog requires one. As a Jira admin, go to **Settings (gear icon) > Work items > Resolutions**, type `Done` under Add New Resolution, and click **Add**. Skip this if the list already has entries.

Refresh the admin page: Setup check should now show "Ready" for both **Incident issue types** and **Resolutions**.

## 3. Teach it one past incident (2 minutes)

1. Create an issue of type **Incident** (or **[System] Incident**):
   - Summary: `Payment API timeouts, DB connection pool exhausted`
   - Description: `Checkout payments fail with HTTP 500. Logs show "timeout acquiring connection from pool".`
2. Add three comments, one at a time:
   - `Restarted the payment service. Errors came back after 5 minutes.`
   - `Added a read replica. No change, the errors are on writes.`
   - `Root cause: DB connection pool max of 20 was too small after the worker count doubled. Fixed by raising the pool to 60.`
3. Resolve the incident: change the status with **Resolve**, set Resolution to `Done`, and click **Update**. (Any move to a Done status works. If the Resolution list is empty, see step 2.4.)
4. Within about 10 seconds the app comments **"Incident Memory saved this incident."** with the symptom, what was tried and failed, root cause, fix, and who fixed it.

Tip: create a second, unrelated incident the same way (for example a login error), so you can see that matching ignores it.

## 4. Open a new, similar incident

1. Create another **Incident**:
   - Summary: `Checkout payments timing out, database connections maxed out`
   - Description: `About 15% of payments fail. Logs: "could not get connection within 5000ms".`
2. Usually within 10 to 30 seconds the app adds an internal note (customers do not see it) with:
   - the past incident as a match, with a percentage and **why it is similar**,
   - **Tried and failed**: the restart and the read replica (so you don't repeat them),
   - the **fix** and **who fixed it**,
   - **What changed in the 24 h before this incident** (see step 6).

## 5. Issue panel

1. On the new incident, click **Incident Memory** under the title (or the Apps icon, then Incident Memory).
2. You see match cards with a confidence label, failed attempts, fix and fixer, plus the recent changes.
3. Click **Refresh**. The analysis runs in the background and the "Analyzed ... UTC" time updates within about 10 to 60 seconds. If the last analysis is less than 2 minutes old, the panel says it is already up to date instead (this saves AI cost).

## 6. "What changed" (optional)

The app lists:
- **Change tickets** (`[System] Change` or `Change` type) whose Change start date is in the 24 hours before the incident. These come with the full IT service management template.
- **Jira releases** released in that window (shown as "released <date>").

On a free Basic template there is no Change type; the section then says "No change tickets or Jira releases found in that window" unless a release was released that day.

## 7. Rovo agent (needs Rovo on the site)

1. Open **Ask Rovo** in the top bar.
2. In the agent selector, search for **Incident Memory** and select it.
3. On the new incident, ask **"Have we seen this incident before?"** or **"What changed before this incident started?"**

If your site has no Ask Rovo button, Rovo is not turned on for that site.

## 8. MCP tools and Teamwork Graph (optional, org admin)

- **MCP:** in Rovo Studio, create an agent, choose **Add tools**, search "incident", and add the Incident Memory tools (Find similar past incidents, Get incident memory, Get changes before an incident, List recent incidents).
- **Teamwork Graph:** in Atlassian Administration, **Apps > Sites > your site > Connected apps > Incident Memory > Connections**, click **Connect** under Teamwork Graph connectors. Saved memories are sent to the graph so Rovo Search can find them.

## Troubleshooting

- **No comment on a new ticket:** the issue type must contain "Incident" (Post-incident reviews are ignored). Jira can take up to 3 minutes to deliver events; usually it is seconds.
- **Resolved but nothing saved:** the ticket needs a resolution or a Done status. Check the admin page, and use **Run backfill now** to pick up anything missed.
- **No matches:** memory starts empty. Resolve at least one incident with comments first (step 3).
