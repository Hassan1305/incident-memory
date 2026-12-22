<p align="center">
  <img src="docs/images/banner.png" alt="Incident Memory: never fix the same incident twice. A card shows a 95% match with two fixes that failed and the one that worked." width="100%">
</p>

<h1 align="center">Incident Memory</h1>

<p align="center"><b>Your team never fixes the same incident twice.</b></p>

<p align="center">
  <a href="https://youtu.be/WZd7DoDP0WQ"><img src="https://img.shields.io/badge/Watch_the_demo-3_min-FF0000?logo=youtube&logoColor=white" alt="Watch the demo, 3 minutes"></a>
  <a href="https://github.com/Hassan1305/incident-memory/actions/workflows/test.yml"><img src="https://github.com/Hassan1305/incident-memory/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <img src="https://img.shields.io/badge/Atlassian-Forge-0C66E4?logo=atlassian&logoColor=white" alt="Built on Atlassian Forge">
  <img src="https://img.shields.io/badge/Runs_on_Atlassian-eligible-1F845A" alt="Runs on Atlassian eligible">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-lightgrey" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://youtu.be/WZd7DoDP0WQ">Demo video</a> ·
  <a href="docs/TESTING_GUIDE.md">Testing guide for judges</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#platform-features">Platform features</a> ·
  <a href="PRIVACY.md">Privacy</a> ·
  <a href="TERMS.md">Terms</a>
</p>

Incident Memory is an Atlassian Forge app for Jira and Jira Service Management. It remembers every resolved incident: what was tried and failed, the root cause, the fix, and who fixed it. When a new incident opens, it shows the matching past incidents and what changed in the 24 hours before things broke.

Built for **Atlassian Codegeist 2026**, category **Apps for Software Teams**.

## See it work

**A new incident opens. Seconds later, this comment is on the ticket:**

<img src="docs/images/comment.png" alt="Incident Memory comment listing two similar past incidents, what was tried and failed, the root cause, the fix, who fixed it, and a deploy from 3 hours before" width="100%">

<table>
  <tr>
    <th width="50%">Ask the Rovo agent</th>
    <th width="50%">Use the MCP tools from your own agent</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/rovo-agent.png" alt="Rovo agent answering with the best match, the fix and what failed before"></td>
    <td valign="top"><img src="docs/images/mcp-tools.png" alt="A custom Rovo Studio agent using the Incident Memory MCP tools to explain what changed before an incident"></td>
  </tr>
  <tr>
    <th>Resolve it, and the memory saves itself</th>
    <th>Admins see setup, AI spend and backfill</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/images/memory-saved.png" alt="Comment posted after an incident is resolved, with symptom, failed attempts, root cause and fix"></td>
    <td valign="top"><img src="docs/images/admin.png" alt="Admin page with memories saved, AI spend this month, setup check and backfill status"></td>
  </tr>
</table>

## The problem

During an incident, teams waste time repeating fixes that already failed last time. The answer is usually somewhere in an old ticket's comments, but nobody finds it at 2 a.m. Search and AI assistants can find similar tickets. Incident Memory is built around the part that usually gets lost: **what was already tried and failed**. It writes that on the new ticket automatically, next to the fix, who fixed it, and **what changed just before the incident started**.

## What it does

| When | What happens |
|---|---|
| An incident is created | Within seconds the app comments with up to 3 similar past incidents (with a match score and why they are similar), what was tried and failed, the root cause, the fix, who fixed it, and change tickets or Jira releases from the 24 hours before. |
| You work the incident | Write what you try in comments, as usual. |
| The incident is resolved | AI reads the description and comments and saves a short memory: symptom, failed attempts, root cause, fix, fixer. It posts the summary on the ticket. |
| The app is installed | It learns from incidents resolved in the last 365 days (up to 50), so it is useful on day one. |

### Where it shows up

- **Comment** on every new incident.
- **Issue panel** "Incident Memory" on incident tickets: match cards, confidence, failed attempts, fix, fixer, recent changes, and a Refresh button.
- **Rovo agent** "Incident Memory": ask "Have we seen this incident before?" or "What changed before this incident started?"
- **MCP tools**: the same four actions, available to Rovo Studio agents and MCP clients.
- **Teamwork Graph**: each memory is written to the graph as a document, so Rovo Search and other agents can find it.
- **Admin page** (Jira settings, Apps, Incident Memory): memories saved, setup check, backfill status and a "Run backfill now" button.

## Platform features

| Feature | How Incident Memory uses it |
|---|---|
| **Best Agents** | `rovo:agent` "Incident Memory" with four reusable `action` modules (all `GET`): `find-similar-incidents`, `get-incident-memory`, `get-recent-changes`, `list-recent-incidents`. |
| **Best app with Atlassian MCP** | `rovo:mcp` module "Incident Memory MCP" exposes the same four actions as MCP tools. Verified from a Rovo Studio custom agent. An open-source [`skills/incident-memory/SKILL.md`](skills/incident-memory/SKILL.md) (Agent Skills format) teaches third-party agents when and how to use the tools. |
| **Best Teamwork Graph integration** | `graph:connector` "Incident Memory" writes each memory as an `atlassian:document`, linked to its Jira incident, and backfills on connect. |
| **Runs on Atlassian** | No egress. Data is stored in Forge hosted storage and AI runs on Forge LLM (Atlassian-hosted Claude). The CLI reports the app as eligible. |

## How it works

```mermaid
flowchart LR
  subgraph Jira
    A[Incident created]
    B[Incident resolved<br/>resolution set or Done status]
    C[Panel opened / Rovo asked]
    D[App installed]
  end
  subgraph Forge app
    T1[Trigger: created]
    T2[Trigger: updated]
    Q[(Async queue<br/>LLM work, up to 600 s)]
    S[Summarizer<br/>Forge LLM]
    M[Matcher<br/>keyword prefilter + LLM rerank]
    CH[Change finder<br/>JSM change tickets + Jira releases]
  end
  subgraph Results
    KV[(Forge storage<br/>incident-summary entity)]
    CM[Comment + issue panel]
    RV[Rovo agent + MCP tools]
    TG[(Teamwork Graph)]
  end
  A --> T1 --> Q --> M & CH --> CM
  B --> T2 --> Q --> S --> KV
  S --> TG
  D --> Q
  C --> RV
  KV --> M
  RV --> M & CH & KV
```

Key design choices:

- **Matching** loads up to 500 recent memories, picks the top 8 by keyword overlap (keywords count double), then asks Claude to rerank by symptom, system and likely cause. Up to 3 matches with confidence 0.6 or higher are shown. If the LLM fails, the top keyword matches are used.
- **Slow work runs in the background.** UI functions are limited to 25 seconds, so matching for new incidents, summaries, panel refreshes and the backfill run on an async events queue (consumer timeout 600 s). New incidents have their own slots, so a running backfill never delays them. Rovo and MCP calls answer directly. Matching results are cached per incident, so opening the panel never triggers an AI call.
- **"Resolved" means** a resolution is set **or** the status moves to a Done category. Free Jira Service Management templates often close tickets without a resolution. Moves between two Done statuses are skipped.
- **"What changed"** lists Jira Service Management change tickets (`[System] Change` or `Change`) by their Change start date, plus Jira releases released in the window (day precision). Changes are labelled as candidates, not proven causes.
- **Internal by default:** comments are posted as internal notes, so customers on the help center never see root causes or staff names.
- **Security:** the issue panel reads the issue as the viewing user, so it only works for people who can see the issue. Rovo action inputs are validated before use.

## Forge modules

| Module | Key | Purpose |
|---|---|---|
| `jira:issuePanel` | `incident-memory-panel` | UI Kit panel on incident tickets |
| `jira:adminPage` | `incident-memory-admin` | Setup check, backfill, status |
| `trigger` | `incident-created-trigger` | `avi:jira:created:issue` |
| `trigger` | `incident-resolved-trigger` | `avi:jira:updated:issue` |
| `trigger` | `app-installed-trigger` | `avi:forge:installed:app`, queues the backfill |
| `consumer` | `job-consumer` | Queue `incident-memory-jobs`: summarize, analyze, scan |
| `rovo:agent` | `incident-memory-agent` | Rovo agent with 4 actions |
| `action` | 4 keys above | Reusable read-only actions |
| `rovo:mcp` | `incident-memory-mcp` | Exposes the actions as MCP tools |
| `graph:connector` | `incident-memory-connector` | Writes memories to Teamwork Graph |
| `llm` | `incident-memory-llm` | Forge LLM, model family `claude` |
| `storage.entities` | `incident-summary` | Indexed by resolution date and project |

Scopes: `read:jira-work`, `write:jira-work` (comments), `storage:app`, `read:object:jira`, `write:object:jira`, `delete:object:jira` (Teamwork Graph).

## Install

**Judges:** use the installation link in the Devpost submission, then follow [docs/TESTING_GUIDE.md](docs/TESTING_GUIDE.md).

Requirements on the site:
- Jira Service Management with a project that has an **Incident** issue type (any IT service management template).
- For the Rovo agent: **Rovo** turned on for the site.
- Optional: change tickets (full IT service management template) or Jira releases, for the "What changed" section.
- Optional: an org admin connects the Teamwork Graph connector in Atlassian Administration: Apps, Sites, your site, Connected apps, Incident Memory, Connections, Connect.

## Develop

Requires Node.js 22.23.4+ or 24.22.1+ and the Forge CLI (`npm install -g @forge/cli`).

```bash
cd incident-memory
npm install
npm test
forge lint
forge deploy -e development --non-interactive
forge install -e development --site <your-site>.atlassian.net -p Jira --non-interactive
forge logs -e development -s 15m
```

Project layout:

```
incident-memory/
  manifest.yml
  resources/agent/prompt.txt       Rovo agent instructions
  src/frontend/index.jsx           Issue panel (UI Kit)
  src/frontend/admin.jsx           Admin page (UI Kit)
  src/resolvers/                   Panel and admin resolvers
  src/triggers/                    Created, updated and installed triggers
  src/queue/jobs.js                Background queue: summarize, analyze, scan
  src/rovo/actions.js              Rovo / MCP action handlers
  src/lib/summarize.js             LLM summary of a resolved incident
  src/lib/match.js                 Similar-incident matching
  src/lib/changes/                 Change tickets and Jira releases
  src/lib/memoryStore.js           Forge custom entity storage
  src/lib/graphConnector.js        Teamwork Graph connector
  test/                            Unit tests (npm test, Node's built-in runner)
```

## Data and access

- Only incident issue types get a memory or a comment. The issue panel only appears on Jira Service Management projects.
- Comments are internal notes on Jira Service Management: agents see them, customers do not. The issue panel is visible to agents who can see the incident.
- The Rovo agent and MCP tools read Jira as the app (Forge documents `asUser()` for UI Kit modules only). Anyone who can use Rovo on the site can ask for incident memories (symptom, failed attempts, root cause, fix, fixer). Install it where incident knowledge may be shared with everyone who uses Rovo.
- AI spend guard: the app prices the tokens each Forge LLM call reports. At $1 in a calendar month (Forge variable `LLM_ALERT_USD`) Jira emails the admins who opened the admin page; at $5 (`LLM_STOP_USD`) it emails again and stops AI calls until next month. The admin page shows the month's spend and has a "Send test alert" button. Jira only sends the email if outgoing mail is on for the site.
- With `LLM_ENABLED=false` (Forge variable), no AI calls are made: summaries use a basic heuristic and matching uses keywords only. The admin page can re-summarize those memories once the AI is back on.

## Teamwork Graph connector documentation

Atlassian asks connector apps to document the following.

- **Data scope:** one `atlassian:document` per resolved incident that Incident Memory has summarized. Content: incident key and title, symptom, what was tried and failed, root cause, fix, who fixed it (display name), keywords. Each document is associated with its Jira incident (`issueIdOrKeys`). Source data comes only from the same Jira site; nothing is fetched from outside Atlassian.
- **Permissions:** documents are visible to the whole workspace (`ATLASSIAN_WORKSPACE`). They summarize incidents on the same site, which are normally visible to the IT team. `replicatesPermissions` is `false`; do not connect the connector if incident content must stay restricted to specific projects.
- **Sync behaviour:** `upsert`. On connect, all saved memories are sent (batches of 100). After that, each newly resolved incident is sent right after its memory is saved (incremental). An incident that is reopened and resolved again keeps its first memory.
- **Data deletion:** disconnecting the connector deletes its data from Teamwork Graph (handled by Atlassian). Uninstalling the app removes Forge storage per Atlassian's retention policy.
- **Customer controls:** an org admin connects or disconnects the connector in Atlassian Administration. The app works fully without it.

## Known limitations

- Atlassian has no read API or event for Jira deployment data in Forge, and a single Forge app cannot hold both Jira and Bitbucket modules outside the Global Apps EAP, so Bitbucket deploys are not a change source yet.
- Jira releases have day precision only, so they are shown as "released <date>" instead of hours before.
- External MCP clients (`https://mcp.atlassian.com/forge/<appId>`) could not be verified on the Forge demo site: the OAuth consent screen listed no supported site. The tools work from Rovo Studio agents.
- The app summarizes what is written in the ticket. If nobody writes what they tried, there is nothing to remember.

## License

[MIT](LICENSE). Copyright 2026 Hassan Nawaz Khan and Bilal Khan. Built for Atlassian Codegeist 2026. Use of the installed app is covered by [TERMS.md](TERMS.md).
