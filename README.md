<div align="center">

<img src="marketplace/assets/logo-144.png" alt="Greenlight logo" width="96" height="96">

# Greenlight

**Is this release safe to ship?**

Greenlight answers that question from connected context across Jira, the Atlassian Teamwork Graph and Confluence. It records the team's Go / No-go decision, then checks whether the decision turned out right, so teams learn how good their ship calls really are.

![Atlassian Forge](https://img.shields.io/badge/Atlassian-Forge-0052CC?logo=atlassian&logoColor=white)
![Teamwork Graph](https://img.shields.io/badge/Teamwork%20Graph-persisted%20Cypher-6554C0)
![Rovo](https://img.shields.io/badge/Rovo-agent%20%2B%20MCP%20tools-8F7EE7)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Tests](https://img.shields.io/badge/tests-139%20passing-2EA44F)
![Egress](https://img.shields.io/badge/egress-none-2EA44F)

*Built for Atlassian Codegeist 2026: Apps for Software Teams*

![Greenlight readiness view: a Red release with its evidence graph](docs/readiness-2.4.0.jpg)

</div>

---

## Install

[**Install Greenlight on your Jira site**](https://developer.atlassian.com/console/install/6181f869-9fb9-4630-b63e-995ddecc0518?signature=AYABeD1Mh0gFfLm2CpJTMA%2FqGH4AAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB%2FKxIOCK3CcOJzCZhbUglWQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDLPVgh6zOHsCDQrFAwIBEIA7k%2F4C8T0FcdxKfhldILzJoDN0CrBhLZAXPkMy3ESjT7fNNgB4hVkPfmajdKjrLSCOrUotj9RYZ1vrAwkAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEMD0CGaG83rDpY22%2FMIe8rAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMOI%2BIJlTPob4mglSXAgEQgDvvVRpcf6%2FaZRp5cnEEiGVBCGuQMGRSZhusppNX%2BWCgH4NTCxe828tqm%2FtVgEEOkd710STSJyg0tzGfjAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAWCi8bI3KzlciQytMeBSx%2FYAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxCQNE1SCb1mo3w2AACARCAO9b0kpe7U7v3i4eZsVbS2DTFkTbk%2FztuEGDlsrYFnzzhgzI7WSwFylVk%2BKxFEoK5Uig%2FswJ6vq8A7NqAAgAAAAAMAAAQAAAAAAAAAAAAAAAAABTTqv4CLpy6zIpb6duKS%2Fz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL%2Ficx2mRhtCAfng2nahMC3cLRPkIQwi4gkoa07CMeq2bentRaFs2jpXDBhQdCUAiHcHI1%2BDGctH20QGCH0g3v43Nc%3D&product=jira)

Choose your site and accept the permissions. You need to be a Jira administrator. Then follow the [10-minute judge tour](docs/JUDGES.md): **Apps → Greenlight overview → Sample data → Create sample projects**.

---

## Contents

- [Why Greenlight](#why-greenlight)
- [Features](#features)
- [How it decides](#how-it-decides)
- [Architecture](#architecture)
- [Data sources](#data-sources)
- [Security and privacy](#security-and-privacy)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Decision approvals](#decision-approvals)
- [Overview for stakeholders](#overview-for-stakeholders)
- [Rovo and MCP](#rovo-and-mcp)
- [Gate deployments in CI](#gate-deployments-in-ci)
- [Demo data](#demo-data)
- [Development and testing](#development-and-testing)
- [Project structure](#project-structure)
- [Marketplace listing](#marketplace-listing)
- [Known limitations](#known-limitations)
- [Roadmap](#roadmap)

---

## Why Greenlight

Every release ends with someone asking *"can we ship?"* Today the answer comes from a go/no-go meeting, a checklist, and an hour of clicking through Jira, GitHub, CI and Confluence. It's often decided on gut feel, and nobody checks afterwards whether it was the right call.

| Today | What's missing |
|---|---|
| Jira's Releases page | No overall verdict; ignores blockers from other teams, scope creep and requirements; stores no decision |
| Release-notes and readiness apps | Describe a release instead of judging it; no decision, no follow-up |
| Checklists and go/no-go meetings | Manual and quickly out of date; ticked from memory, not evidence |
| AI summaries | Not repeatable, so they can't be audited for a ship decision |
| Retros | Rarely tied back to the decision that was made |

**Greenlight closes the loop:** *evidence → verdict → decision → outcome → calibration.*

## Features

| | |
|---|---|
| **Deterministic verdict** | Red / Amber / Green from seven rules over connected data. The same data always gives the same answer, and AI never decides. |
| **Evidence for every claim** | Each gap links to its issue, pull request, deployment or requirement page. |
| **Evidence graph** | Other teams' blockers → work items → pull requests → production deployments. Problem nodes get a colored ring *and* a rule badge, and a List view is the accessible alternative. |
| **Decision record** | Go, Go with risk or No-go. A reason is required when the call is risky or overrides Red. Each decision snapshots the verdict and gaps at that moment. |
| **Decision approvals** | Choose who may decide, and require a second person to approve risky calls (by default: shipping against Red). Until approved, the decision doesn't count and pipelines won't ship. |
| **Overview for stakeholders** | One page for leadership, plus a Jira dashboard gadget, covering the projects you can see, grouped by department:<ul><li>upcoming releases and their verdicts</li><li>who is blocking whom across teams</li><li>decisions waiting for approval</li><li>what shipped recently and how it went</li><li>decision quality per department and per quarter</li></ul> |
| **Outcome tracking** | After release: new bugs, incidents, and failed or rolled-back production deployments mark a decision *bad*; a clean outcome window marks it *good*. |
| **Calibration** | How often ship decisions on Green, Amber and Red verdicts went well, and what happened when the team overrode Red. |
| **Act on gaps** | **Notify owners** (one comment per affected issue, @-mentioning the assignee), **Create fix ticket** (a linked task in the release), **write the decision back to Jira** for deploy pipelines. |
| **Everywhere you work** | Project page, company-wide overview, issue panel ("this issue is blocking another team's release"), a bundled **Rovo agent**, and **MCP tools** for any agent. |
| **Releases or epics** | Check a Jira fix version, or an open epic and its children. |
| **Self-serve sample data** | One button creates two sample projects (a checkout team and the payments team that blocks it), five releases and past decisions, so a new site sees a Red release in about a minute. Jira-only, needs a Jira administrator. |
| **Honest about missing data** | Jira-only mode when no code tool is connected, "first 500 of N items" on huge releases, and "checks that could not run" listed with reasons. |

![History and calibration](docs/history-calibration.jpg)

## How it decides

### Rules

| ID | Gap | Severity | Source |
|----|-----|----------|--------|
| **G1** | Requirement page that no work item in the release links to | Blocker | Release *Related work* (Requirements category) + Confluence labels |
| **G2** | Done story, task or bug with no linked pull request | Warning | Teamwork Graph |
| **G2b** | In progress too long with no pull request | Info | Jira + Teamwork Graph |
| **G3** | Merged pull request not in a successful production deployment | Blocker | Teamwork Graph |
| **G4** | Done item whose pull request is open or declined | Warning | Teamwork Graph |
| **G5** | Blocked by an unfinished item owned by another project or team | Blocker | Jira issue links |
| **G6** | Unfinished item not updated for longer than the stale limit | Warning | Jira |
| **G7** | Items added after the scope freeze (blocker above the configured share) | Warning / Blocker | Scope freeze snapshot |

### Verdict

```mermaid
flowchart LR
    G[Gaps] --> B{Any blocker?}
    B -- yes --> RED["🔴 RED<br/>Not safe to ship"]
    B -- no --> W{"Warnings ≥ threshold<br/>or scope changed?"}
    W -- yes --> AMBER["🟠 AMBER<br/>Ship with care"]
    W -- no --> GREEN["🟢 GREEN<br/>Ready to ship"]
```

**Coverage metrics:** *done items with code*, *merged code in production* and *requirements covered*. Each shows "n/a" when the data isn't there, never a misleading 0%.

## Architecture

```mermaid
flowchart TB
    subgraph Surfaces["User and agent surfaces"]
        PP["Project page<br/>Custom UI · React + Vite"]
        OV["Overview + dashboard gadget<br/>departments · approvals · dependencies"]
        IP["Issue panel<br/>UI Kit"]
        SP["Settings page<br/>UI Kit"]
        AG["Rovo agent + MCP tools<br/>read-only actions"]
    end

    subgraph Core["Shared core: pure TypeScript, unit tested"]
        PR["Evidence providers<br/>Jira · Graph · Requirements"]
        RE["Rule engine<br/>G1–G7 · verdict · metrics"]
        DM["Decisions · outcomes<br/>calibration"]
    end

    subgraph Backend["Forge backend"]
        RS["Resolvers<br/>permission-checked"]
        ST[("Forge KVS<br/>decisions · approvals · freezes<br/>settings · verdicts · touches")]
        TR["Daily scheduled trigger<br/>outcome check"]
    end

    subgraph Atlassian["Atlassian Cloud"]
        JR["Jira REST<br/>versions · issues · links<br/>related work · comments"]
        TG["Teamwork Graph<br/>persisted Cypher query"]
        CF["Confluence search<br/>optional"]
        PROP["Jira project property<br/>greenlight.decision.&lt;id&gt;"]
    end

    CI["CI / deploy pipeline<br/>scripts/check-ship.mjs"]

    PP & IP & AG & OV --> PR
    PR --> RE --> DM
    PR -- as user --> JR & TG & CF
    PP & IP & SP & AG & OV --> RS
    RS --> ST
    RS -- "notify · fix ticket (as user)" --> JR
    RS -- "decision write-back (as app)" --> PROP
    TR -- "bugs · incidents (as app)" --> JR
    TR --> ST
    CI -- reads --> PROP
```

**Design principles**

- **Rules decide, AI explains.** The verdict is a pure function of the evidence (`src/domain/evaluate.ts`). The Rovo agent only puts tool output into words.
- **Read as the user.** The project page and issue panel collect evidence in the browser through `@forge/bridge`, as the viewing user. Results respect Jira permissions and avoid the 25-second resolver limit.
- **Mixed sources are normal.** Jira is the backbone (the graph has no query by fix version), and the graph supplies code and deployment data.
- **Honest degradation.** A missing data source becomes a skipped check with an explanation, never a false gap.

### Loading a release

```mermaid
sequenceDiagram
    autonumber
    actor PM as Release manager
    participant UI as Greenlight page (browser)
    participant BE as Forge resolvers
    participant J as Jira REST
    participant G as Teamwork Graph
    participant C as Confluence

    PM->>UI: Open release 2.4.0
    UI->>BE: getReleaseState
    BE-->>UI: settings, freeze, decisions, touches
    par Evidence, as the user
        UI->>J: Work items in the fix version (paged, up to 500)
        UI->>G: Persisted query: PRs and deployments (batches of 25)
        UI->>J: Related work (Requirements) and issue web links
        UI->>C: Pages labelled requirements + release-gl-2-4-0 (optional)
    end
    UI->>UI: Rule engine → gaps, verdict, metrics, graph
    UI-->>PM: Verdict, evidence graph, gaps
    PM->>UI: Record "No-go" with a reason
    UI->>BE: recordDecision (with snapshot)
    BE->>J: Write project property (for CI)
```

### Decision lifecycle

```mermaid
stateDiagram-v2
    [*] --> Approval: risky ship decision (e.g. Go on Red)
    [*] --> Pending: Go · Go with risk · No-go recorded
    Approval --> Pending: approved by someone else
    Approval --> Rejected: rejected
    Rejected --> [*]
    Pending --> Bad: bug, incident or failed deploy after release
    Pending --> Good: outcome window closes clean
    Bad --> [*]
    Good --> [*]
    note right of Pending
        Daily trigger checks Jira signals (as app).
        Viewing the release adds graph signals (as user).
    end note
```

## Data sources

| Data | Source | Identity |
|---|---|---|
| Releases, work items, statuses, issue links, changelog | Jira REST | User |
| Pull requests and deployments per work item | Teamwork Graph: persisted Cypher query `greenlight_releaseDevArtifacts` | User (the graph is user-only) |
| Requirement pages (G1) | Release *Related work* in the Requirements category, plus (optional) Confluence pages labelled `requirements` + `release-<projectkey>-<name>` (for example `release-gl-2-4-0`) | User |
| Decisions and approvals, scope freezes, settings, last verdict per release (counts and blocking project keys), notification log | Forge key-value storage | App |
| Outcome signals | Jira bugs and incidents (daily job); failed or rolled-back deployments (on view) | App / User |

See [docs/GRAPH_QUERIES.md](docs/GRAPH_QUERIES.md) for the Cypher query, how responses are parsed, and what we learned validating it.

## Security and privacy

- **Least-privilege scopes**, each justified in `manifest.yml`:
  - `read:jira-work`, `read:jira-user`
  - Teamwork Graph read scopes for issues, pull requests and deployments only
  - `search:confluence` (optional source)
  - `write:jira-work`, used only from explicit buttons
  - the narrow `write:project.property:jira` for the decision write-back
  - `storage:app`
- **Permission checks on every resolver:** the caller must be able to browse the project, and settings need project or Jira admin. The overview only includes projects the viewer can browse.
- **Separation of duties:** who may decide and approve is enforced on the server. By default nobody can approve their own decision.
- **Server-side authorship:** a decision's author comes from the Forge context, never from the client.
- **No egress, no external AI.** All assets are bundled with the app, and the Custom UI uses no inline styles.
- **Minimal storage.** App storage holds ids, keys, enums, timestamps, decision reasons and approval notes, plus each release's last verdict as counts. It never stores issue content. Collected evidence is cached in browser memory for 5 minutes.
- **Writes are opt-in.** Comments and fix tickets are made as the clicking user, only from explicit buttons, and repeat clicks don't duplicate them. Greenlight records its own writes so they never hide stale items.

## Getting started

**Prerequisites:** Node 22 or 24, the Forge CLI (`npm i -g @forge/cli`), and a Jira Cloud site where you're an admin.

```bash
npm install
npm run check          # typecheck, lint, tests and the Custom UI build
forge register         # once, for your own copy of the app
forge deploy --non-interactive -e development
forge install --non-interactive --site <site>.atlassian.net --product jira --environment development
# optional, for requirement pages found by Confluence labels:
forge install --non-interactive --site <site>.atlassian.net --product confluence --environment development
```

> Run `npm run build` (or `npm run check`) before every `forge deploy`, so `static/main/build` is current.

**First-run tips for a new site (for example, a judge's):**
- **Open the project page:** in a Jira project, open the **Greenlight** tab. The company-wide overview is under **Apps → Greenlight overview**.
- **Show the issue panel:** Jira hides a newly installed app's issue panel by default. On a work item, click the **Apps** icon under the title and choose **Greenlight**. Once opened it stays visible for everyone on that issue.
- **Approvals on a one-person site:** by default nobody can approve their own decision. If you are the only person, go to **Space settings → Apps → Greenlight → Decision approvals** and turn off *Approvers cannot approve their own decisions*, then approve from the release page or the overview.
- **Try it with sample data:** on **Apps → Greenlight overview**, open **Sample data** and press **Create sample projects** (Jira administrator, about a minute). It creates two small projects with a Red release 2.4.0 and past decisions, no GitHub or script needed. See [docs/JUDGES.md](docs/JUDGES.md) for a guided tour.
- **Empty History:** without sample data a fresh install shows an empty History tab until decisions are recorded.

**One-time Teamwork Graph setup.** New Forge apps can't send raw Cypher. Register the persisted query against your app in the [Teamwork Graph query builder](https://teamwork-graph.atlassian.com/query-builder), then put its key in `src/graphQueries.ts`. The steps are in [docs/GRAPH_QUERIES.md](docs/GRAPH_QUERIES.md).

**Code data.** For G2–G4, connect GitHub, Bitbucket or GitLab to Jira and put issue keys in branch names, PR titles or commit messages. Production deployments come from your CI's deployment events (for example, GitHub Actions environments).

## Configuration

Per project, in **Space settings → Apps → Greenlight** (project or Jira admins):

| Setting | Default | Used by |
|---|---|---|
| Stale after (days) | 7 | G6, G2b |
| Warnings before Amber | 3 | Verdict |
| Issue types that need code | Story, Task, Bug | G2, coverage |
| Production environment names | production, prod | G3 |
| Scope creep blocker (%) | 25 | G7 |
| Outcome window (days) | 7 | Outcomes |
| Requirement page label | requirements | G1 |

## Decision approvals

Also in **Space settings → Apps → Greenlight**, project admins choose:

| Setting | Default |
|---|---|
| Who can record decisions | Anyone who can see the project |
| When approval is needed | Shipping (Go or Go with risk) against a **Red** verdict. Alternatives: any ship decision not on Green, or never. No-go never needs approval. |
| Approvers | Project administrators |
| Approvers can't approve their own decisions | On |

A decision that needs approval shows **Waiting for approval** on the release and in the overview, and Greenlight **emails the approvers**. If no approvers are listed, it emails the project lead. Forge apps can't send email, so this uses Jira's own notification email on a work item in the release, sent only to those people. When the decision is approved or rejected, the person who made it gets an email too. If the site has outgoing email turned off, the page says the email wasn't sent. Until someone approves it:
- it doesn't count in calibration
- the Jira property says `shipAllowed: false`, so `check-ship` blocks the deploy

Approvers approve or reject it with an optional note, from the release or from the overview. The server checks every rule again (`src/domain/governance.ts`).

## Overview for stakeholders

**Apps → Greenlight overview** is a single page for engineering leadership, covering every project the viewer can browse:

- **Summary:**
  - upcoming releases, including overdue ones and those without a decision
  - last verdicts by colour
  - releases blocked by other teams
  - decisions waiting for approval
  - releases shipped in the last 90 days, how many went bad, and how many shipped without a decision
  - Red overrides
- **Waiting for approval:** approve or reject in place, if you're an approver.
- **Cross-team dependencies:** who is holding up whom, for example "PAY · Payments is blocking GL 2.4.0 (RED, Commerce)". This comes from the G5 rule and stores project keys only.
- **Upcoming releases:** department, release (with "Blocked by …" tags), due date, last verdict and when it was checked, decision and approval state. **Check** re-runs the full check as you; **Open** jumps to the release.
- **Recently shipped:** each release from the last 90 days with the decision that took effect, the verdict it was made on, and its outcome. It also flags releases that shipped without a Greenlight decision.
- **How good are our ship decisions?** Calibration per department and per project: the share of decisions that went well on Green, Amber and Red, Red overrides that went bad, and how many releases each department is blocking. Rates based on fewer than 3 judged releases are marked **early data**.
- **Are our ship decisions improving?** The same numbers by quarter.

**Filters:**
- **Department:** Jira project categories.
- **Due within:** 2 weeks to any time.
- **Include epics:** adds open epics, using each epic's due date.

**Dashboard gadget.** Add **Greenlight release readiness** to any Jira dashboard. It shows the next 30 days in brief:
- releases due
- Red verdicts
- releases blocked by other teams
- decisions waiting for approval
- recent bad outcomes
- the soonest five releases, with a link to the full overview

Verdicts on the overview are the last ones anyone saw. They're saved as counts only whenever a release is opened in Greenlight, and marked out of date after 24 hours. Checking every release live on load would mean hundreds of API calls, so the page uses these stored verdicts and offers **Check** for fresh ones.

## Rovo and MCP

Greenlight ships a **Rovo agent** and three **read-only MCP tools**. They use the same engine as the UI and run as the calling user.

| Tool | Answers |
|---|---|
| `get-release-readiness` | "Is GL 2.4.0 safe to ship?": verdict, reasons, metrics, top gaps, current decision |
| `list-release-gaps` | "What's blocking 2.4.0?": every gap with links, optionally filtered by severity |
| `get-decision-history` | "How good are our ship decisions?": decisions, outcomes, calibration |

Agents can't record decisions, by design. [docs/skill.md](docs/skill.md) tells external agents when and how to call the tools.

<p align="center"><img src="docs/rovo-agent-epic.jpg" alt="The Greenlight Rovo agent answering about an epic" width="85%"></p>

## Gate deployments in CI

Every recorded decision is written to the Jira project property `greenlight.decision.<versionId>`. A pipeline can check it before deploying:

```bash
node scripts/check-ship.mjs GL 2.4.0
```

| Exit code | Meaning |
|---|---|
| 0 | Go, or Go with risk (approved, if approval was needed) |
| 1 | No-go, waiting for or refused approval, or no decision recorded |
| 2 | Error (for example, unknown project or version) |

It needs `JIRA_SITE`, `JIRA_EMAIL` and `JIRA_API_TOKEN` (for example, as repository secrets).

## Demo data

The demo data is seeded into a real site. The app code is generic, with nothing hardcoded for the demo.

```bash
cp .env.example .env                 # site, email, Atlassian API token (gitignored)
node scripts/seed-jira.mjs           # projects GL + PAY (departments Commerce, Payments), versions 2.0.0–2.4.0 with dates, 35 issues
node scripts/seed-github.mjs         # branches, PRs, production deployments in the demo repo
node scripts/seed-requirements.mjs   # Confluence requirement pages: Related work + labels
```

Then open **GL → Space settings → Apps → Greenlight → Load demo history** (any environment). This writes past decisions and a scope freeze, each labelled "Seeded demo data". The button appears only in projects whose issues carry the `greenlight-demo` label (which the seed script adds), so a real project can never receive it, and the outcomes are computed from real Jira data, not seeded.

| Release | Expected |
|---|---|
| 2.3.0 | 🟢 Green: 100% code, 100% deployed, 100% requirements |
| 2.4.0 | 🔴 Red with 4 blockers: unimplemented requirement (G1), merged but not deployed (G3), cross-team blocker (G5), scope creep (G7). Also G2 and G4 warnings. |
| History | Go on Green and Amber went well; the Go-on-Red override on 2.2.0 went bad (bugs GL-7, GL-8) |

## Development and testing

```bash
npm test             # 139 Vitest unit tests
npm run typecheck    # tsc --noEmit (strict)
npm run lint         # ESLint
npm run build        # Custom UI
forge lint           # manifest checks
forge logs -e development --since 1h
```

- **Unit tests** cover:
  - every rule and its boundaries
  - the verdict and metrics
  - both providers (using recorded API responses)
  - outcomes and calibration
  - approvals and approval emails
  - the overview roll-up (dependencies, recent releases, quarterly trends)
  - the graph layout and storage
  - the Jira comment builders
- **End to end:** a full run on two sites (one with demo data, one fresh with Rovo) is written up in [docs/E2E.md](docs/E2E.md), including the five issues it found and fixed.
- **Design log:** verified platform facts and design choices are in [docs/DECISIONS.md](docs/DECISIONS.md).

## Project structure

```
greenlight/
├── manifest.yml          Forge modules, scopes, Rovo metadata
├── src/
│   ├── domain/           pure TypeScript: rules G1–G7, verdict, decisions, approvals, outcomes, overview roll-up
│   │   └── rules/        codeRules.ts (G2–G4), workRules.ts (G1, G5–G7)
│   ├── providers/        Jira, Teamwork Graph, requirements (Related work + Confluence), collector
│   ├── services/         outcome signals and refresh; gap actions (comments, fix tickets, write-back); approval emails
│   ├── storage/          repository over KVS (in-memory in tests)
│   ├── resolvers/        permission-checked Forge resolvers
│   ├── mcp/              Rovo / MCP actions
│   ├── triggers/         daily outcome job
│   ├── frontend/         UI Kit issue panel and settings page
│   └── demo/             demo history (demo projects only)
├── static/main/          Custom UI: project page, overview and dashboard gadget (React + Vite)
├── resources/agent/      Rovo agent prompt
├── scripts/              seed scripts and the check-ship CI gate
├── test/                 Vitest suites
├── docs/                 DECISIONS, E2E, GRAPH_QUERIES, skill.md, screenshots
└── marketplace/          listing copy, legal pages, privacy answers, logo, banner, highlight images
```

## Marketplace listing

The material for an Atlassian Marketplace listing is in [`marketplace/`](marketplace/):

| File | Contents |
|---|---|
| [listing.md](marketplace/listing.md) | Name, tagline, summary, three highlights, description, screenshot captions, links, and a pre-submission checklist |
| [privacy-policy.md](marketplace/privacy-policy.md) | What the app reads, stores and writes, where data lives, and user rights |
| [eula.md](marketplace/eula.md) | End user terms (a template; have it reviewed before you publish) |
| [support.md](marketplace/support.md) | Support contact, what to include, common questions |
| [security-privacy.md](marketplace/security-privacy.md) | Answers for the Marketplace Privacy & Security tab |
| [assets/](marketplace/assets/) | 144×144 logo, 1120×548 banner, highlight images at 1840×900 and 580×330, extra screenshots |

![Marketplace banner](marketplace/assets/banner-1120x548.png)

The images are generated from SVG sources and cropped screenshots by `python3 marketplace/assets/src/build_images.py` (it needs `rsvg-convert` and Pillow).

**Not yet listed.** Before you submit:
- fill in the vendor and contact placeholders
- host the legal pages publicly
- deploy to production
- move to stable Forge packages
- confirm with Atlassian that Teamwork Graph (Preview) apps can be listed

The full checklist is at the end of [listing.md](marketplace/listing.md#before-you-submit).

## Known limitations

- **G3 is checked by time.** GitHub for Atlassian links PRs and deployments to issues, not to commits. So "merged but not deployed" compares the deployment time with the PR's last update. A commit-level check runs when a source provides commit links.
- **Failed-deployment signals need a viewer.** The Teamwork Graph can only be read as a user, so those outcome signals are added when someone views the release. The daily job uses Jira signals.
- **Releases are capped at 500 items** per check, with a banner showing the real size.
- **Epics skip G1 and outcome tracking.** Epics have no Related work, release date or affects-version.
- **Requirement pages appear in the gap list**, not as nodes in the evidence graph.

## Roadmap

- Requirement pages as nodes in the evidence graph
- Opt-in Slack or email digests to gap owners
- Approval chains (several approvers) and per-department approval rules
- Commit-level G3 via a Teamwork Graph connector or the DevOps APIs
- Release comparison and calibration trends over time
- Production distribution and an Atlassian Marketplace listing

---

## License

[MIT](LICENSE)

---

<div align="center">
<sub>Greenlight: ship on evidence, not gut feel.</sub>
</div>
