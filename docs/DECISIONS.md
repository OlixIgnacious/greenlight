# Decisions

Resolved [VERIFY] items and design choices (requirements §17.6). Newest first.

## 2026-12-01 (overview, round 2): dependencies, recent releases, trends, emails, gadget

- **Departments for the demo:** project categories Commerce (GL) and Payments (PAY), created by `seed-jira.mjs`. GL 2.3.0 is due 2026-11-28 (overdue, Green, undecided) and 2.4.0 is due 2026-12-05.
- **Cross-team dependencies:** each saved verdict also stores `blockedBy` (keys of other projects from G5 gaps; keys only). The overview groups them by blocking project. With a department filter, it keeps a dependency when either side is in that department, so Payments shows as blocking Commerce. Projects the viewer can't see appear as a bare key.
- **Recently shipped:** released versions from the last 90 days, each with its latest *effective* decision and outcome. "Shipped without a Greenlight decision" is flagged, because leadership wants to see that.
- **Trends:** quarterly calibration by decision date (latest effective decision per release).
- **Small samples:** rates with fewer than 3 judged releases carry an "early data" label.
- **Epics on the overview:** opt-in ("Include epics"), up to 20 open epics per project, with the epic's due date as its release date.
- **Approval emails:** Forge can't send email, so Greenlight uses Jira's `POST /issue/{key}/notify` as the user. It sends to the listed approvers (or the project lead), never the decider when approvers must be someone else, and emails the decider when the decision is reviewed. The anchor work item is a release item a gap is about, stored on the decision as `notifyIssueKey`.
  - Verified that the request goes through. The demo site answers 403 "Outgoing emails disabled.", and the page now says so instead of failing silently.
- **Dashboard gadget:** `jira:dashboardGadget` on the same Custom UI bundle (`moduleKey` dispatch). It shows the next 30 days in brief with a link to the overview. Verified on a private dashboard, "Greenlight leadership view", on the main site.

## 2026-12-01 (governance): decision approvals and the stakeholder overview

- **Approvals live on the decision.** A decision that needs approval gets `approval: { status: 'pending', requiredBecause }`. An approve or reject updates that same KVS record (same key), keeping the log append-only per decision. Rules are pure in `src/domain/governance.ts` and checked again in the `recordDecision` / `reviewDecision` resolvers.
- **Defaults:**
  - anyone with project access may decide
  - shipping against Red needs approval
  - with no approvers listed, project admins approve
  - nobody approves their own decision

  No-go never needs approval. Defaults apply without any setup, so the GL demo needs no configuration.
- **Effect:** an unapproved decision writes `shipAllowed: false` (and `approval`) to the Jira project property, so `check-ship` blocks. Calibration uses the latest *effective* decision, so pending and rejected calls are left out.
- **Overview = `jira:globalPage`** sharing the Custom UI bundle; `main.tsx` picks the view by `moduleKey`.
- **Departments are Jira project categories**, an existing concept admins already maintain. There's no new setting.
- **Stored verdicts, not live checks:** the overview can't run the full check for every release on load. The rate limit would hit at 4–5 calls per release, and some releases have 10k+ items. Whenever someone opens a release, its verdict is saved as counts only (`verdict:<project>:<release>`). The overview marks them out of date after 24 h and offers Check / Check all (15 at a time, 2 in parallel) in the viewer's browser.
- **Privacy:** `getOverview` lists projects as the user (`project/search`) and drops everything else. It runs admin checks only for projects with pending approvals.
- **Verified live (dev):**
  - main site: GL verdicts on the overview, Check (2.3.0 → GREEN), Open → release, approval settings render
  - demo site PLAT: departments from categories, overdue release flagged; Go with risk on Amber under the stricter rule went to *Waiting for approval*, self-approval was blocked, and after allowing self-approval in settings it was approved from the overview with a note. PLAT settings were restored to the defaults afterwards.

## 2026-12-01 (E2E fixes)

See `docs/E2E.md` for the full run. Design changes from it:
- **Own writes vs staleness:** Greenlight records an issue's "updated" time before writing to it (KVS `touches:<project>`, pruned after 90 days). Evaluation treats an update within 10 minutes of Greenlight's write as Greenlight's own and uses the earlier time. Chained writes keep the original time.
- **Release size cap (500 items)** is now visible: a banner with the real count from `version/<id>/relatedIssueCounts`.
- **Issue panel shows outbound blocking:** an unfinished issue that "blocks" an issue with an unreleased fix version in another project gets a warning naming that release.

## 2026-12-01 (acting on gaps): notify owners, fix tickets, decision write-back

- **Notify owners** (button on the gap list, inline confirmation): one Jira comment per affected issue **as the clicking user**, listing that issue's gaps, @-mentioning its assignee and linking back to the release in Greenlight. It covers the other team's blocking issue for G5 ("another team's release is waiting on this issue"). Info gaps are skipped. Each issue+gap pair is posted once (KVS `notified:<releaseId>`). Verified on the demo site (PLAT Alpha): comments on PLAT-30/39/48/57, mentioning the assignee; a second click posted nothing.
- **Create fix ticket** (button per gap): a Task **as the user**, with summary "Fix (<rule>): <gap title>", the gap detail and evidence links as description, label `greenlight-fix`, in the release for versions (in epic mode there's no fix version), linked "Relates" to the affected issues, and for G1 web-linked to the requirement page so the gap closes. Idempotent per gap (KVS `fix:<releaseId>:<gapId>`). Note: in a frozen release the new ticket counts as scope change (G7), which is honest. Verified: PLAT-33510.
- **Decision write-back:** every recorded decision is also written **as the app** to the Jira project property `greenlight.decision.<versionId>` (release, decision, shipAllowed, verdict, counts, reason, who, when). It's best effort, so a failure never loses the decision. `scripts/check-ship.mjs <PROJECT> <VERSION>` reads it and exits 0 (Go / Go with risk) or 1 (No-go or no decision) for CI. Verified: No-go on PLAT Alpha gave exit 1.
- **Scopes:** `write:jira-work` (comments, issues, links, all as the user from explicit buttons) and the narrow granular `write:project.property:jira` (the write-back; `write:jira-work` alone returned "401 scope does not match").
- **ADF lessons:** the document's `version` is a top-level field, not an attr, and empty text nodes are rejected (tests guard both).

## 2026-12-01 (G1 + Confluence): Confluence labels as an optional extra source

- Requirement pages now come from **both** the release's Related work (Jira, always) **and**, when Greenlight is also installed in Confluence, pages labelled with the requirements category and the release label (`requirements` + `release-gl-2-4-0` for release 2.4.0 of project GL; the project key is part of the label so two projects with a release of the same name do not share pages; Confluence labels can't contain dots or spaces, so anything other than `[a-z0-9_-]` becomes `-`). Found with a CQL search through `requestConfluence` / `api.asUser().requestConfluence` (scope `search:confluence`).
- **Optional by design:** if the Confluence call fails (app not installed in Confluence, or no access), the provider uses Related work alone, with no banner. Jira-only installs (judges) work unchanged. G1 is skipped only if both sources fail.
- The same page from both sources counts once (keyed by Confluence page id). Coverage is still "a release work item links to the page".
- Verified on GL: added a Confluence-only page "REQ: Gift card balance check" (labels only, linked from GL-16); 2.4.0 requirements covered went from 67% (2/3) to 75% (3/4), and G1 still flags "REQ: Buy now, pay later".
- Install note: on a site that wants the Confluence source, install the app into Confluence too (`forge install --product confluence`).

## 2026-12-01 (G1): requirement pages without a work item

- **Jira-only source, no Confluence install.** A release's requirement pages are its **Related work** links (Releases → version → Related work) whose category matches the "Requirements category" setting (the old `requirementLabel`, default "requirements"). Coverage = a release work item links to the page with an issue web link (remote link). Matching uses the Confluence page id when the URL has one (`/pages/<id>` or `pageId=`), else the normalised URL.
- Why not Confluence labels: that needs the app installed in Confluence plus Confluence scopes, and a second product install for judges. Related work is the release's own, explicit list of what it promises.
- G1 is skipped (and listed under "checks that could not run") in epic mode, or when related work can't be read. A release with no requirement links runs G1 with nothing to check, and the metric shows n/a.
- One remote-link call per release item, 6 at a time.
- Demo: `scripts/seed-requirements.mjs` creates Confluence space GLREQ with 4 requirement pages, attaches them to 2.3.0/2.4.0 as Requirements related work, and links them from the implementing issues. "REQ: Buy now, pay later" is deliberately unlinked, so 2.4.0 gets a G1 blocker (4 blockers; requirements covered 67%) while 2.3.0 stays Green at 100%.

## 2026-12-01 (optional items): Rovo agent, app.rovo metadata, deep links, epic mode

- **Bundled `rovo:agent` "Greenlight"** on the same three read-only actions. Its prompt lives in `resources/agent/prompt.txt`. Verified on the demo site: asked about epic PLAT-2 it answered AMBER with the same 6 stale items the page shows (`docs/rovo-agent-epic.jpg`).
- **`app.rovo` metadata** added now (tag `glight`, description, keywords), ahead of the 5 Jan 2027 requirement for `rovo:mcp` apps.
- **Deep links:** the project page uses `view.createHistory()`. Choosing a release writes `/release/<id>` under the app URL, and on load that path selects the release. The issue panel opens its release with `router.navigate({ target: 'module', moduleKey: 'greenlight-project-page', projectKey, path })`. Verified: GL-21 → `.../release/10003` opened on 2.4.0.
- **Epic mode (S4):** open epics appear in the picker under "Epics". An epic's items are its children (`parent = KEY`). Epic ids are stored as `epic-<issueId>`, because version ids and issue ids are separate number spaces and can collide (KAN-1 and the KAN test version are both 10000). Decisions on epics stay pending, since epics have no release date or affects version. MCP tools accept an epic key as the release name.

## 2026-12-01 (later still): MCP tools for Rovo and external agents

- **Three read-only tools** in one `rovo:mcp` module: `get-release-readiness`, `list-release-gaps`, `get-decision-history` (all `actionVerb: GET`). Recording decisions is not exposed: writes stay in the UI behind an explicit human action.
- **Same engine as the UI, as the calling user:** backend `ProviderClient` over `api.asUser().requestJira` and `api.asUser().requestTeamworkGraph`, so agents see only what the user may see. Release lookup is by name (case-insensitive), defaulting to the next unreleased version; unknown names return the available releases.
- **Manifest gotchas:** action descriptions must be 255 characters or fewer, and must be quoted when they contain a colon.
- **`docs/skill.md`** tells external agents when to call which tool, how to read verdicts and gaps, and not to soften the rule-based verdict or imply a decision.
- **Verified live (1 Dec, Rovo demo site `<rovo-demo-site>`):** a draft Rovo Studio agent with the three tools answered "Is release Alpha in PLAT safe to ship?" with AMBER, the 4 stale items (with links), "no decisions yet", and the Jira-only explanation. So action handlers **can** call Jira and the Teamwork Graph via `api.asUser()`, and the cloud id lookup works. Screenshot: `docs/rovo-agent-answer.jpg`.
- **Fresh-site check passed on the same site:** PLAT "Alpha" shows AMBER in Jira-only mode with the banner and n/a metrics, and the persisted graph query runs on a second site without errors (risk K2 resolved). Screenshot: `docs/fresh-site-jira-only.jpg`.
- From 5 Jan 2027, apps with `rovo:mcp` must also define `app.rovo` metadata (after the hackathon; noted for later).

## 2026-12-01 (late night): seeded demo history

- **Backdated, labelled demo history** instead of recording decisions by hand (which would all be dated today and give a thin calibration view). `src/demo/demoHistory.ts` writes past decisions for 2.0.0 (Go on Green), 2.1.0 (Go with risk on Amber) and 2.2.0 (Go on Red, the override), and a scope freeze for 2.4.0 that excludes the three late additions, so G7 fires.
- **Guard rails:** the `seedDemoHistory` resolver refuses unless `getAppContext().environmentType === 'DEVELOPMENT'` and the caller is a project or Jira admin; the button is only shown in development (settings page). Production installs (what judges get) can never write it. Every seeded record has `seeded: true`, and the UI shows a "Seeded demo data" label on it.
- **Outcomes are not seeded.** They come from the normal outcome check on real Jira data: 2.2.0 is bad because of bugs GL-7 and GL-8 filed against it; 2.0.0 and 2.1.0 are good because their windows closed with no signals.
- **No new PRs for 2.0.0/2.1.0.** Any new merge to the demo repo's main branch would trigger a deployment that also ships GL-21's `[no-deploy]` commits and removes the G3 demo, so those releases are Jira-only.

## 2026-12-01 (night): outcomes, History and calibration, issue panel

- **Outcome rule:** for a released version, any signal after the release date makes the decision **bad** immediately; no signals once `releaseDate + outcomeWindowDays` (default 7, a new setting) has passed makes it **good**; otherwise **pending**. With no release date, the window starts at the decision time. No-go decisions are judged the same way once the version ships, but labelled informational.
- **Signals:** `new_bug` = Bug with affects version = release, created on/after the release date; `incident` = same for an "Incident" issue type (skipped quietly where that type doesn't exist); `deployment_failed` / `rollback` = failed or rolled-back production deployments of release items. Signals are keyed by `type:ref`, so evaluations are idempotent (verified live: re-check → "0 decisions updated").
- **Two paths, because the graph is user-only:** a daily `scheduledTrigger` re-checks all decisions with **Jira signals as the app**; when a user views a released version that has decisions, the page passes the failed deployments its browser saw (from the evidence bundle) to the `refreshOutcomes` resolver, which also re-reads Jira as that user. History has a "Check outcomes now" button for the same thing.
- **Calibration counts each release once, by its latest decision**, so re-deciding a release doesn't inflate the numbers. "Overrides" = Go on a Red verdict.
- **Issue panel** reuses the same collection and rule engine (UI Kit, as the user). With several fix versions it uses the first unreleased one. Its link opens the Greenlight page on its default release, since a Custom UI page can't be deep-linked to a release yet.
- Not yet verified live: the daily trigger's first run (it shares the tested `refreshOutcomes` service; check `forge logs` after it has run).

## 2026-12-01 (later): Custom UI, graph, decisions, scope freeze, settings

- **Project page moved to Custom UI** (React + Vite in `static/main`, built to `static/main/build`). It reuses `src/domain` and `src/providers` unchanged. Styling uses Atlassian design tokens via `view.theme.enable()`, and there are **no inline styles** (SVG positions are attributes, everything else is a CSS class), so no `unsafe-inline` permission is needed. UI Kit stays for the settings page.
- **Evidence graph: deterministic column layout, no graph library.** Columns: other teams' blockers → work items → PRs → deployments. Rows put the worst-gap items first; other columns follow their first connected item. Deployments connect to the merged PRs they shipped, using the same check as G3. Problem nodes get a colored ring and a rule-id badge, so color is never the only signal. Nodes are focusable buttons; a List view is the accessible alternative. The model (`graphModel.ts`) is unit tested.
- **Decisions are append-only in KVS**; the newest is "current". The author comes from the resolver context (`context.accountId`), never from the client. The verdict snapshot comes from the client's evaluation and is shape-checked server-side; recomputing it on the server would need a second full evidence collection.
- **Reason rules:** Go with risk and No-go always need a reason; Go needs one only on a Red verdict. "Against verdict" = Go on Red or No-go on Green.
- **Permissions:** every resolver checks the caller's Jira permission on the project (`mypermissions`, as the user): BROWSE_PROJECTS to read or record, and ADMINISTER_PROJECTS **or global ADMINISTER** to change settings. Jira admins are not project admins by default on company-managed projects; found while testing.
- **No sticky decision bar.** Jira sizes the Custom UI iframe to its content, so `position: sticky` cannot keep the bar on screen. The decision panel sits right after the gap list instead.
- **Re-freeze needs a second click** (inline confirmation) instead of `window.confirm`, which is unreliable inside the sandboxed iframe.
- **Settings page uses plain controlled fields:** UI Kit's `useForm` has no `reset`/`setValue`, so saved values could not be loaded into it.

## 2026-12-01: providers and readiness page

- **Evidence is collected in the frontend** (`@forge/bridge` `requestJira` + `requestTeamworkGraph`, as the viewing user) through an injected `ProviderClient`, so providers are unit-tested with recorded response shapes and no Forge runtime. No 25 s resolver limit applies.
- **Jira-only detection.** If the graph call succeeds but returns no PRs and no deployments for any item in a release that has items, Greenlight treats code data as unavailable (code rules skipped, metrics n/a, banner explains how to connect a code tool) instead of flagging every done item under G2. Trade-off: a release whose team genuinely links no code at all also gets this banner, which is the right prompt anyway.
- **Graph batching.** Issue ARIs are sent in chunks of 25 (one result row per issue), at most 4 chunks in flight.
- **G3 and the merged-to-deployed metric share one function** (`mergedPrStatuses`), so the metric can never disagree with the gaps.
- **Deployment time** = the graph's `lastUpdatedAt` (when the run finished), falling back to `createdAt`.
- **Readiness page in UI Kit for now.** Faster to build and native-looking. The evidence graph (FR-4) needs Custom UI; decide at the 7–10 Dec milestone whether the whole page moves to Custom UI or the graph gets its own Custom UI view.
- **Demo data** (`scripts/`): `seed-jira.mjs` (user runs it; needs their API token in `.env`) creates GL/PAY, versions and ~29 issues; `seed-github.mjs` (gh CLI) creates branches/PRs in the demo repo. The repo's Deploy workflow skips `[no-deploy]` merges to produce G3 data; those merges run last so later deployments don't ship them.

## 2026-11-30 (later): graph validation in TWG Labs

- **No PR→commit or deployment→commit links in GitHub for Atlassian data.** Both relationships are valid Cypher but return 0 results; PRs, commits, branches and deployments are each linked to the issue instead. So **G3 runs in issue-level mode**: a merged PR is "not deployed" when no successful production deployment linked to the same issue happened after the PR's last update. Providers set `capabilities.commits = false`; the code path is the existing "approximate" mode. The exact commit mode stays in the engine for providers that do send commit links (e.g. a future connector).
- **Batching works.** `WHERE issue.ari IN $issueAris` with a List parameter returns a whole release in one call. `UNWIND` errors. This resolves risk K1.
- **Scopes.** Dropped `read:graph:commit:external` (no longer used).

- **New app.** `greenlight` (app id `6181f869-9fb9-4630-b63e-995ddecc0518`), separate from `greenlight-spike`, which stays as a reference.
- **Teamwork Graph access.** Preview; no EAP enrollment. Curated + persisted queries only (no raw Cypher). User-only: no `asApp()`. See `../greenlight-spike/docs/SPIKE_RESULTS.md`.
- **Data sources per type.** Jira REST for releases, work items, links and changelog; the graph for PRs, commits and deployments. Mixing sources is the normal mode.
- **G3 definition.** By commits: a merged PR is "not deployed" when any of its commits is missing from every successful production deployment. Approximate fallback (`lastUpdatedAt` vs deployment time) when commits are unavailable, marked `approximate` on the gap. Reason: the graph has no `mergedAt`.
- **G5 applies to unfinished items only.** A done item is no longer held up by its blocker. (The requirements did not say; this avoids noise.)
- **G7.** Removed items produce an `info` gap; additions to an empty baseline are a blocker.
- **Capabilities.** `EvidenceBundle.capabilities` says which data loaded. Rules whose data is missing are skipped and listed in `skippedRules`; metrics become `null` ("n/a"). This implements Jira-only mode (M9) without false gaps.
- **Determinism.** `evaluate(bundle, config, now)` takes `now` as input; gap ids are stable (`G2:GL-1`, `G3:<prId>`, `G4:<key>:<prId>`, `G5:<key>:<blocker>`, `G7:added:<frozenAt>`).
- **Fresh sites (D2).** Jira-only mode with onboarding; connector sample data only if ahead on 13 Dec.
- **G1 (D3)** is should-have. **Marketplace (D4)** cut.
- **Demo code data.** Private repo `OlixIgnacious/greenlight-demo` via GitHub for Atlassian; `.github/workflows/deploy.yml` simulates production deployments (with a `failure` option for outcome signals).

## Dependency advisories (checked 2026-12-05)

`npm audit --omit=dev` reports 10 findings (8 high, 2 moderate). None is in code Greenlight wrote or calls:

- **`@atlaskit/adf-schema` → `@atlaskit/editor-prosemirror` → `prosemirror-view`** (an XSS in paste handling) comes in through `@forge/react` and `@forge/bridge`, Atlassian's own packages. Greenlight has no rich-text editor and never pastes into a ProseMirror view. The only suggested fix is a major downgrade of `@forge/react`, which would break the app, so it is not taken. It clears when Atlassian updates its packages.
- **`glob` and `minimatch`** (moderate, pattern-matching denial of service) are transitive and only see developer-controlled patterns.

Fixed during this review: `markdown-it` (via `npm audit fix`). Re-run `npm audit --omit=dev` before each release.
