# Decisions

Resolved [VERIFY] items and design choices (requirements §17.6). Newest first.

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
