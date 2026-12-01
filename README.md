# Greenlight

**Is this release safe to ship?** Greenlight answers that question from connected context (Jira plus the Atlassian Teamwork Graph), records the team's Go / No-go decision with its reason, and later checks whether that decision turned out right. Over time a team sees how good its ship decisions really are.

A Forge app for Jira, built for Atlassian Codegeist 2026 (Apps for Software Teams).

![Readiness view for a Red release](docs/readiness-2.4.0.jpg)

## What it does

1. **Pick a release** (a Jira fix version, or an open epic and its children) on the project's Greenlight page.
2. **Greenlight collects the evidence**: work items, statuses and links from Jira; pull requests and deployments from the Teamwork Graph. Everything is read as the viewing user, so it respects their permissions.
3. **Deterministic rules find the gaps** and produce a verdict: Red, Amber or Green. Every gap links to its source. AI never decides the verdict.
4. **The evidence graph** shows blockers from other teams → work items → pull requests → deployments, with problem nodes ringed and labelled with the rule they broke.
5. **Record a decision**: Go, Go with risk, or No-go. A reason is required when the decision is risky or goes against a Red verdict. The decision is saved with a snapshot of the verdict and gaps at that moment.
6. **Outcomes are checked after release**: new bugs or incidents filed against the release, or failed or rolled-back production deployments, mark the decision bad. A clean outcome window marks it good.
7. **Act on gaps** (optional, from explicit buttons):
   - **Notify owners:** comment on each affected issue, mentioning its assignee
   - **Create fix ticket:** create a linked task in the release for a gap
   - **Write-back:** every decision is also saved to the Jira project, so a deploy pipeline can check it with `scripts/check-ship.mjs`
8. **History shows calibration**: how often ship decisions on Green, Amber and Red verdicts turned out well, and what happened when the team overrode a Red verdict.

![History and calibration](docs/history-calibration.jpg)

## Rules

| ID | Rule | Severity |
|----|------|----------|
| G1 | Requirement page (release "Related work" in the Requirements category, or a Confluence page labelled `requirements` + `release-<name>`) that no work item in the release links to | Blocker |
| G2 | Done story, task or bug with no linked pull request | Warning |
| G2b | In-progress item with no pull request for longer than the stale limit | Info |
| G3 | Merged pull request not in a successful production deployment | Blocker |
| G4 | Done item whose pull request is still open or was declined | Warning |
| G5 | Item blocked by an unfinished item from another project or team | Blocker |
| G6 | Unfinished item not updated for longer than the stale limit | Warning |
| G7 | Items added after the scope freeze (blocker above the configured share) | Warning / Blocker |

**Verdict:** Red if there is any blocker. Amber if there are no blockers but the warnings reach the threshold, or the scope changed after the freeze. Green otherwise.

**Coverage metrics:** done items with code, merged code in production, and requirements covered. Each shows "n/a" when there isn't enough data, never a misleading 0%.

**Jira-only mode:** when a release has no linked code data at all (for example, no GitHub or Bitbucket connected), the code rules are skipped with an explanation instead of reporting false gaps.

All thresholds are editable per project in **Space settings → Apps → Greenlight** (project or Jira admins only).

## How it works

| Data | Source |
|------|--------|
| Releases, work items, statuses, links, changelog | Jira REST (as the user) |
| Requirement pages | The release's "Related work" links in the Requirements category (Jira), plus, if Greenlight is also installed in Confluence, pages labelled `requirements` + `release-<name>` (e.g. `release-2-4-0`); matched to issue web links |
| Pull requests and deployments per work item | Teamwork Graph, one persisted Cypher query for the whole release (as the user) |
| Decisions, scope freezes, settings | Forge key-value storage (ids, keys and reasons only, no issue content) |
| Outcome signals | Jira bugs and incidents (daily scheduled job, as the app) plus failed deployments seen by users (the graph is user-only) |

Forge modules:
- **Project page:** Custom UI (React + Vite).
- **Issue panel:** UI Kit. Shows the release verdict and the gaps for that issue.
- **Project settings page:** UI Kit.
- **Daily scheduled trigger:** re-checks outcomes.
- **Rovo:** a bundled **Greenlight** agent and three read-only MCP tools (readiness, gaps, decision history) for Rovo agents and external MCP clients. See [docs/skill.md](docs/skill.md).

No external network calls and no external AI: the app is eligible for Runs on Atlassian. Writes happen only from explicit buttons (comments and fix tickets, as the user) plus the decision write-back (one project property).

### Project layout

```
src/domain/      pure TypeScript: types, rules G1–G7, verdict, metrics, decisions, outcomes, calibration
src/providers/   Jira and Teamwork Graph evidence collection (injected client, unit tested)
src/services/    outcome signals and outcome refresh, shared by resolvers and the scheduled job
src/storage/     repository over a key-value interface (Forge KVS in production, in-memory in tests)
src/resolvers/   thin Forge resolvers with permission checks
src/triggers/    daily outcome job
src/frontend/    UI Kit issue panel and settings page
src/demo/        development-only demo history seeding
static/main/     Custom UI project page (React + Vite)
scripts/         demo data seeding for Jira and GitHub
test/            Vitest unit tests
docs/            DECISIONS.md (design log), GRAPH_QUERIES.md (Teamwork Graph queries)
```

## Setup

You need Node 22 or 24, the Forge CLI (`npm i -g @forge/cli`), and a Jira Cloud site where you're an admin.

```bash
npm install
npm run check          # typecheck, lint, tests and the Custom UI build
forge register         # once, if you are deploying your own copy of the app
forge deploy --non-interactive -e development
forge install --non-interactive --site <your-site>.atlassian.net --product jira --environment development
# optional, for requirement pages found by Confluence labels (G1):
forge install --non-interactive --site <your-site>.atlassian.net --product confluence --environment development
```

Run `npm run build` (or `npm run check`) before every `forge deploy`, so the Custom UI in `static/main/build` is up to date.

**Teamwork Graph query:** new Forge apps can't send raw Cypher, so the query Greenlight uses must be registered once against your app in the Teamwork Graph query builder. Then put its key in `src/graphQueries.ts`. See [docs/GRAPH_QUERIES.md](docs/GRAPH_QUERIES.md) for the query and the steps.

**Code data:** for the code rules (G2–G4), connect GitHub, Bitbucket or GitLab to Jira (for example with the GitHub for Atlassian app) and include issue keys in branch names, PR titles or commit messages. Deployments are picked up from your CI's deployment events (for example GitHub Actions environments).

## Demo data

The demo data is seeded into a real site. The app code itself is generic, with nothing hardcoded for the demo.

```bash
cp .env.example .env              # your site, email and Atlassian API token (never committed)
node scripts/seed-jira.mjs        # projects GL + PAY, versions 2.0.0 to 2.4.0, 35 issues
node scripts/seed-github.mjs      # branches, PRs and production deployments in the demo repo
node scripts/seed-requirements.mjs # Confluence requirement pages: release "Related work" + labels (G1)
```

Then, in the **development** install, open GL **Space settings → Apps → Greenlight → Load demo history**. This writes labelled past decisions for 2.0.0–2.2.0 and a scope freeze for 2.4.0. It refuses to run in any other environment, every seeded record shows a "Seeded demo data" label, and the outcomes are computed from real Jira data rather than seeded.

Expected results:
- **2.3.0 is Green.**
- **2.4.0 is Red**, with:
  - a requirement page no work item implements
  - merged code not deployed
  - a blocker from the PAY team
  - scope creep after the freeze
  - done items without code
  - an open PR on a done item
- **History** shows Go decisions on Green and Amber turning out well, and the Go-on-Red override on 2.2.0 turning out bad (bugs GL-7 and GL-8).

## Gate deployments on the decision

Every recorded decision is written to the Jira project property `greenlight.decision.<versionId>`. In CI:

```bash
node scripts/check-ship.mjs GL 2.4.0   # exit 0 = Go / Go with risk, exit 1 = No-go or no decision
```

It needs `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN` (for example as repository secrets).

## Development

```bash
npm test             # Vitest unit tests
npm run typecheck    # tsc --noEmit
npm run lint         # ESLint
npm run build        # Custom UI build
forge lint           # manifest and Forge checks
forge logs -e development --since 1h
```

Design decisions and verified platform facts are logged in [docs/DECISIONS.md](docs/DECISIONS.md).

## Known limitations

- PR→commit and deployment→commit links are not in GitHub for Atlassian data, so G3 compares deployment times with the PR's last update. Commit-level checking runs only when a data source provides those links.
- The Teamwork Graph can only be read as a user, so failed-deployment outcome signals are added when someone views the release. The daily job uses Jira signals only.
- G1 runs for versions only. Epics have no related work.
