---
name: greenlight-release-readiness
description: Check whether a Jira release is safe to ship, list its gaps, and look up past ship decisions and their outcomes, using the Greenlight Forge app's MCP tools.
---

# Greenlight: release readiness for agents

Greenlight is a Jira (Forge) app. It decides whether a release (a Jira fix version) is safe to ship by running deterministic rules over connected context: Jira work items and links, plus pull requests and deployments from the Atlassian Teamwork Graph. It also records the team's Go / No-go decisions and checks afterwards whether each decision turned out well.

All tools are **read-only** and run **as the calling user**, so results respect that user's Jira permissions. Recording a decision is deliberately not available to agents. A human does that in the Greenlight page in Jira.

## When to use which tool

| The user asks… | Call |
|----------------|------|
| "Is GL 2.4.0 safe to ship?", "What's the risk on the next release?", "Can we release?" | `get-release-readiness` |
| "What's blocking 2.4.0?", "Show the blockers", "Which items have no code?" | `list-release-gaps` (use `severity: blocker` for blockers only) |
| "Did we ship 2.2.0 against advice?", "How good are our ship decisions?", "What happened after the last release?" | `get-decision-history` |

## Inputs

- `projectKey` (required): the Jira project key, such as `GL`. If the user names a project but not its key, ask for the key.
- `versionName` (optional): the fix version name, such as `2.4.0`. If it's left out, readiness and gaps use the next unreleased version. If the version isn't found, the response lists `availableReleases`: offer those.
- `severity` (optional, gaps only): `blocker`, `warning` or `info`.

## Reading the results

- `verdict` is `RED` (at least one blocker), `AMBER` (warnings at or above the project's threshold, or scope changed after the freeze) or `GREEN`. It comes from rules, not AI: report it as-is and don't soften or override it.
- Each gap has a `rule` id:
  - **G1:** requirement page that no work item in the release links to
  - **G2:** done item without code
  - **G3:** merged code not in production
  - **G4:** done item with an open or declined PR
  - **G5:** blocked by another team
  - **G6:** stale item
  - **G7:** scope added after the freeze
- Gaps carry `links`. Cite them so the user can open the source.
- `checksNotRun` and `warnings` explain missing data. For example, with no code tool connected, the code checks are skipped. Mention this when it matters, and never present missing data as a pass.
- In history:
  - `outcome` is `good`, `bad` or `pending`, and `outcomeSignals` holds the bugs, incidents or failed deployments behind a bad outcome.
  - `againstVerdict: true` means the team shipped on Red or stopped on Green.
  - `approval` is `not_required`, `pending`, `approved` or `rejected`. A pending or rejected decision does not count yet, and pipelines will not ship on it.
- A release blocked by another team shows a G5 gap naming the other project's work item. Say which team is holding it up.
  - `seededDemoData: true` marks demo records. Say so if you quote them.

## Answering well

- Lead with the verdict and the single most important reason. Then list the blockers, with links.
- If asked "should we ship?", give the verdict and the facts, and say that the decision is recorded by a person in Greenlight. Don't record or imply a decision yourself.
- If data is missing or a tool errors, say "unknown" rather than guessing.

## Access

- **Rovo:** add the Greenlight tools to a custom agent in Rovo Studio (Tools → Add tools → Connected apps → Greenlight).
- **External MCP clients (Preview, once a site admin enables external exposure):** endpoint `https://mcp.atlassian.com/forge/<appId>`.
