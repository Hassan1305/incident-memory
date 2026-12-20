---
name: incident-memory
description: Use the Incident Memory MCP tools to answer "have we seen this incident before?", find what was tried and failed on similar past incidents, the fix and who fixed it, and list changes made shortly before an incident in Jira Service Management.
license: See TERMS.md in the Incident Memory repository
compatibility: Needs the Incident Memory Forge app installed on a Jira Service Management site, with its MCP tools exposed to external clients by a site admin.
metadata:
  app: Incident Memory
  mcp-endpoint: https://mcp.atlassian.com/forge/b226a930-c6ef-4aa7-9ff5-e7c56a502ccf
---

# Incident Memory

Incident Memory remembers resolved incidents in Jira Service Management: the symptom, what was tried and failed, the root cause, the fix, and who fixed it. It also knows which change tickets and Jira releases happened shortly before an incident. Use it so an on-call team does not repeat work that already failed last time.

## Connect

1. A site or org admin turns on external MCP access for the app: Atlassian Administration, Apps, Sites, your site, Connected apps, Incident Memory, then enable the tools.
2. Add this remote MCP server to your agent or client:
   `https://mcp.atlassian.com/forge/b226a930-c6ef-4aa7-9ff5-e7c56a502ccf`
3. Sign in when the client opens the Atlassian consent screen, and pick your Jira site.

The client may show the tool names with a prefix. The four tools are:

| Tool | Use it when | Inputs |
|---|---|---|
| `find-similar-incidents` | "Have we seen this before?", "Is this a known issue?", or the user describes symptoms | `issueKey` (for example ITO-123) and/or `description` (free text symptoms) |
| `get-incident-memory` | The user asks what fixed a specific past incident or what was learned from it | `issueKey` of a resolved incident |
| `get-recent-changes` | "What changed?", "What was deployed?", "What could have caused this?" | `issueKey`, optional `hours` (default 24, max 168) |
| `list-recent-incidents` | The user wants an overview of recently resolved incidents | optional `days` (default 30), optional `projectKey` |

All tools only read data. None of them change Jira.

## How to work

- For a new incident, call `find-similar-incidents` first, then `get-recent-changes` for the same issue key.
- If the user gives symptoms but no issue key, pass them as `description`.
- Call `get-incident-memory` only for a specific past incident the user asks about, or to get full details of the best match.

## How to answer

- Lead with the best matching past incident, its match confidence, and its fix.
- Always list what was tried and failed before, so the team does not try it again.
- Name who fixed it, so the team knows who to ask.
- Present changes before the incident as candidates, not proven causes.
- Cite issue keys (for example ITO-123) for every incident and change you mention.
- Only state facts the tools return. If nothing matches, say so, and suggest writing what was tried in the ticket comments so it is remembered when the incident is resolved.
- Keep answers short: bullet points, no long introduction.

## Example

User: "Checkout is throwing 500s and customers cannot pay. Seen this before? ITO-9655"

1. `find-similar-incidents` with `issueKey: ITO-9655`
2. `get-recent-changes` with `issueKey: ITO-9655`

Answer shape:

- **Best match:** ITO-9648 "Checkout API timeouts and 500s during flash sale" (78% match)
- **Tried and failed:** restarted the checkout service; added a read replica
- **Root cause:** database connection pool too small for the traffic
- **Fix:** raised the pool maximum and added an alert. Fixed by the engineer named in the result.
- **Changed before this incident:** the change tickets and releases returned, marked as candidates only
