# Devpost submission: Greenlight

Copy each section into the matching field of the Devpost "Enter a Submission" form. Items in **[brackets]** need you; everything else is ready.

## Links

| Field | Link |
|---|---|
| Demo video (public YouTube, under 5 minutes) | **[YouTube URL, after upload]** |
| Installation link for judges | **[Generate in the developer console → Distribution → "Start sharing your app"]**<br>https://developer.atlassian.com/console/myapps/6181f869-9fb9-4630-b63e-995ddecc0518/manage/distribution |
| Judge instructions (also paste into the Devpost "instructions" field) | https://github.com/OlixIgnacious/greenlight/blob/main/docs/JUDGES.md *(works only once the repository is public; the same text is in this file)* |
| Source code | https://github.com/OlixIgnacious/greenlight *(currently private)* |
| Documentation (README) | https://github.com/OlixIgnacious/greenlight#readme |
| Privacy policy | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/privacy-policy.md |
| End user terms | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/eula.md |
| Support | https://github.com/OlixIgnacious/greenlight/blob/main/marketplace/support.md |
| Rovo / MCP skill file | https://github.com/OlixIgnacious/greenlight/blob/main/docs/skill.md |
| Marketplace listing or review ticket (for the Marketplace bonus prize) | **[not submitted yet]** |
| Forge app id | `ari:cloud:ecosystem::app/6181f869-9fb9-4630-b63e-995ddecc0518` |

## Category and bonus prizes

- **Category:** Apps for Software Teams.
- **Best apps with Teamwork Graph integration:** yes. See "Teamwork Graph" below.
- **Best Agents (Rovo):** yes. Modules `rovo:agent` and three reusable `action` modules.
- **Best app with Atlassian MCP:** yes. Module `rovo:mcp` exposing three read-only tools.
- **Best Marketplace published app:** not yet. Only enter this after the listing is submitted and you have the listing link or review ticket.

## Tagline

Is this release safe to ship? Greenlight answers from connected context, records the Go / No-go call, and checks afterwards whether it was right.

## Inspiration

Every release ends with someone asking "can we ship?". The answer comes from a meeting, a checklist and an hour of clicking through Jira, the code host, CI and Confluence. It is often decided on gut feel, and nobody checks afterwards whether it was the right call. Jira's release page has no overall verdict, release-note apps describe a release instead of judging it, and AI summaries are not repeatable enough to audit a ship decision.

## What it does

Greenlight closes the loop: **evidence → verdict → decision → outcome → calibration.**

- **Deterministic verdict.** Seven rules over connected data give Red, Amber or Green: requirements nobody implemented (G1), done work without a pull request (G2), merged code not in production (G3), open or declined pull requests on done items (G4), blockers owned by other teams (G5), stale work (G6) and scope added after the freeze (G7). The same data always gives the same answer. AI never decides.
- **Evidence for every claim.** Each gap links to its issue, pull request, deployment or requirement page. An evidence graph shows other teams' blockers → work items → pull requests → production deployments.
- **Decision record with approvals.** Go, Go with risk or No-go, with a reason when the call is risky. Shipping against Red can require a second person's approval; until then the decision does not count and the CI gate (`check-ship`) blocks the deploy.
- **Overview for leaders** and a Jira dashboard gadget: upcoming releases, who blocks whom across teams, decisions waiting for approval, what shipped and how it went.
- **Outcome tracking and calibration.** After release, new bugs, incidents and failed or rolled-back deployments mark a decision bad; a clean window marks it good. The History view shows how often decisions on each verdict went well, and what happened when the team overrode Red.
- **Everywhere you work:** project page, issue panel (which also warns when an issue blocks another team's release), a Rovo agent, MCP tools for any agent, and a decision write-back to Jira for pipelines.
- **Honest about missing data.** No code tool connected? It runs its Jira checks and lists the checks it skipped, instead of reporting false gaps.
- **Self-serve sample data.** One button creates two sample projects with a messy release, so a new site can see everything in about a minute.

## How we built it

Forge, TypeScript (strict), Custom UI (React + Vite) for the project page and overview, UI Kit for the issue panel and settings, Forge key-value storage for decisions, and a daily and a weekly scheduled trigger. The rule engine is pure TypeScript with 139 unit tests.

### How it meets the technology requirement

- **Forge modules:** `jira:projectPage`, `jira:globalPage`, `jira:dashboardGadget`, `jira:issuePanel`, `jira:projectSettingsPage`, `rovo:agent`, `rovo:mcp`, `action` (x3), `scheduledTrigger` (x2).
- **Runs on Atlassian:** no egress, no external AI, no external storage.
- **Jira:** releases, work items, links and permission checks via REST, as the viewing user.
- **Teamwork Graph:** a persisted Cypher query (`greenlight_releaseDevArtifacts`) returns each work item's pull requests and deployments, read as the viewing user in batches of 25 and combined with Jira data. This is what turns "is it merged?" into "is it in production?".
- **Rovo and MCP:** the agent and the three MCP tools (`get-release-readiness`, `list-release-gaps`, `get-decision-history`) share the exact engine of the UI and run as the calling user. They are read-only on purpose: an agent can explain a decision but never make one.

## Challenges

- The Teamwork Graph is user-only, so a scheduled job cannot read it. Outcome checks are split: the daily job reads Jira signals as the app, and graph signals (failed deployments) are added whenever someone views a release.
- New apps cannot send raw Cypher, so the pull request and deployment lookup is a registered persisted query.
- Pull requests and deployments link to issues, not commits, so "merged but not deployed" compares times and says so on screen.
- Greenlight's own comments would reset an issue's "updated" time and hide a stale-work gap, so it records the previous time and ignores its own writes.

## Accomplishments

An auditable verdict with evidence, a real approval and separation-of-duties flow enforced on the server, a CI gate, a calibration view that shows whether ship decisions improve, and a first-run experience that works on a site with no data. 139 tests, least-privilege scopes, personal data reporting and a Marketplace-ready listing pack.

## What we learned

Deterministic rules plus honest degradation earn more trust than a clever summary. A missing data source must become a visible "skipped check", never a false gap.

## What's next

Requirement pages as graph nodes, commit-level G3 through a graph connector, approval chains, opt-in digests to gap owners, and a Marketplace listing.

## Built with

Atlassian Forge, Jira, Teamwork Graph, Rovo (agent and MCP), Confluence (optional), TypeScript, React, Vite, Vitest.

## Instructions for judges

Paste the contents of `docs/JUDGES.md` here, or the short version:

1. Install with the link, choose a Jira site where you are admin.
2. **Apps → Greenlight overview → Sample data → Create sample projects.** About a minute. It opens release 2.4.0 (RED).
3. Explore the verdict, evidence graph and gaps. Record **Go** (a reason is required, then it waits for approval).
4. On a one-person site: **Project settings (GLS) → Apps → Greenlight → Decision approvals →** turn off *Approvers cannot approve their own decisions*, then approve from **Apps → Greenlight overview**.
5. Open a work item in GLS, click the **Apps** icon under the title, choose **Greenlight**.
6. Rovo: **Ask Rovo → Greenlight**, "Is the next release safe to ship?" with project key GLS.

Full table in `docs/JUDGES.md`.
