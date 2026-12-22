# Incident Memory: Privacy Policy

Last updated: 22 December 2026

Incident Memory is an Atlassian Forge app for Jira and Jira Service Management. This policy explains what data the app processes and where it is kept.

## What the app reads

On the Jira site where it is installed, the app reads:

- Incident issues: key, summary, description, issue type, status, resolution, created and resolved dates, assignee.
- Comments on incident issues.
- The issue change log, to find who resolved an incident.
- Change records (Jira Service Management "[System] Change" issues) and Jira releases in the 24 hours before an incident.

## What the app stores

For each resolved incident the app stores a short summary in Forge hosted storage:

- Issue key, project key and title.
- Symptom, what was tried and failed, root cause, fix and keywords, written by an AI model from the issue text and comments.
- The display name and Atlassian account ID of the person who resolved the incident ("fixed by").
- Created and resolved dates.

It also caches the list of similar incidents and recent changes for each new incident, and stores the Atlassian account IDs of admins who open the app's admin page, so Jira can email them AI spend alerts.

## Where data is processed

- All data stays on Atlassian infrastructure. The app runs on Forge and uses Forge hosted storage.
- Summaries and matching use Forge LLMs (Atlassian-hosted Claude models). No data is sent to any other external service.
- If a site admin connects the optional "Incident Memory" Teamwork Graph connector, incident summaries are also written to that site's Teamwork Graph so they appear in Rovo Search and Rovo Chat for users of the same site.

The app is eligible for the Atlassian "Runs on Atlassian" program: it does not send data outside Atlassian.

## Who can see the data

- The issue panel reads the issue as the viewing user, so it only works for people who can already see that issue in Jira.
- Comments posted by the app are internal notes on Jira Service Management: agents who can see the issue can read them, customers cannot.
- The Rovo agent and MCP tools read Jira as the app. Anyone who can use Rovo on the site can ask for incident memories, including incidents they cannot open in Jira.
- Teamwork Graph documents, if the connector is connected, are visible to users of the same site.

## Retention and deletion

- Data is kept while the app is installed.
- Forge deletes hosted storage data after the app is uninstalled, as described in Atlassian's Forge storage documentation.
- Disconnecting the Teamwork Graph connector removes its data from the graph.
- The app has no option yet to delete a single incident's memory. Uninstalling the app removes all of its stored data, as described above.

## Personal data

The app stores Atlassian account IDs and display names of people who resolved incidents, display names of the owners of recent change tickets, and account IDs of admins who open the admin page. Comment authors' display names are sent to the Atlassian-hosted AI model with the comment text when a summary is written. It does not store emails or other contact details.

## Contact

Leave a comment at https://gist.github.com/Hassan1305/ec3c86f71fce6503261f3514279f714e
