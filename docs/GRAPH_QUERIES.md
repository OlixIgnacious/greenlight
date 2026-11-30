# Teamwork Graph persisted queries

New Forge apps cannot send raw Cypher at runtime. Greenlight's Cypher queries are **registered once** against the app, and the app runs them by key with `customQuery(queryKey, queryParams)`. Queries are owned by the app; only an app contributor can register them.

Status: **drafts, not yet validated.** The relationship names come from the docs' "Jira work item links external pull request" style names converted to snake_case. TWG Labs validates them before registration.

## Q1 `greenlight_issueDevArtifacts` (one issue; safe baseline)

Parameters: `issueAri` (ARI, required)

```cypher
MATCH (issue:JiraWorkItem {ari: $issueAri})-[:jira_work_item_links_external_pull_request]->(pr:ExternalPullRequest)
OPTIONAL MATCH (pr)-[:external_pull_request_has_external_commit]->(commit:ExternalCommit)
OPTIONAL MATCH (deployment:ExternalDeployment)-[:external_deployment_has_external_commit]->(commit)
RETURN pr, collect(DISTINCT commit) AS commits, collect(DISTINCT deployment) AS deployments
```

## Q2 `greenlight_releaseDevArtifacts` (many issues in one call; the goal)

Parameters: `issueAris` (JSON, required): a JSON array of issue ARIs. Whether `UNWIND` over a JSON parameter is allowed is the main thing to test.

```cypher
UNWIND $issueAris AS issueAri
MATCH (issue:JiraWorkItem {ari: issueAri})-[:jira_work_item_links_external_pull_request]->(pr:ExternalPullRequest)
OPTIONAL MATCH (pr)-[:external_pull_request_has_external_commit]->(commit:ExternalCommit)
OPTIONAL MATCH (deployment:ExternalDeployment)-[:external_deployment_has_external_commit]->(commit)
RETURN issueAri, pr, collect(DISTINCT commit) AS commits, collect(DISTINCT deployment) AS deployments
```

If Q2 is rejected, Greenlight runs Q1 per issue with a concurrency cap (the requirements' K1 risk).

## Test data

- Site: `ashwinisharma0807.atlassian.net`, issue **KAN-1** (issue id `10000`).
- ARI: `ari:cloud:jira:a2f6c688-99e0-4d3f-a2d8-e93dfc94b053:issue/10000`
- Repo `OlixIgnacious/greenlight-demo`: PR #1 (merged 30 Nov) with 3 KAN-1 commits, shipped by the "Deploy" workflow to the `production` environment (run 46480425434, success).

Expected result for KAN-1: one row with PR #1 (status `MERGED`), 3+ commits, and 1 production deployment with state successful.

## How to register (you, as the app contributor)

1. Open https://teamwork-graph.atlassian.com/query-builder and select the site **ashwinisharma0807** in the right-hand panel.
2. Paste **Q1**. Set the parameter `issueAri` to the KAN-1 ARI above and run it. Check that it returns PR #1, its commits and the deployment.
   - If it says a relationship doesn't exist, copy the exact error here. I'll fix the names.
3. Register Q1 against the Forge app **greenlight** (app id `6181f869-9fb9-4630-b63e-995ddecc0518`), name `greenlight_issueDevArtifacts`, parameter `issueAri` type ARI, required.
4. Repeat with **Q2** (`issueAris` type JSON, value `["<the KAN-1 ARI>"]`).
5. Paste the returned `queryKey` values here; they go into the app's config. Allow about a minute before the app can run a newly registered query.

## Scopes the app needs for these queries

`read:graph:issue:jira`, `read:graph:pull-request:external`, `read:graph:commit:external`, `read:graph:deployment:external`. A missing scope returns empty results, not an error.
