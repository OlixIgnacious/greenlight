# Teamwork Graph persisted queries

New Forge apps cannot send raw Cypher at runtime. Greenlight's Cypher queries are **registered once** against the app, and the app runs them by key with `customQuery(queryKey, queryParams)`. Queries are owned by the app; only an app contributor can register them.

## Q1 `greenlight_releaseDevArtifacts` (validated 2026-11-30)

One call for a whole release. Parameter: `issueAris`, type **List** (a JSON array of issue ARIs).

```cypher
MATCH (issue:JiraWorkItem) WHERE issue.ari IN $issueAris
OPTIONAL MATCH (issue)-[:jira_work_item_links_external_pull_request]->(pr:ExternalPullRequest)
OPTIONAL MATCH (issue)-[:jira_work_item_links_external_deployment]->(d:ExternalDeployment)
RETURN issue, collect(DISTINCT pr) AS pullRequests, collect(DISTINCT d) AS deployments
```

Validated in TWG Labs on `ashwinisharma0807` with `["<KAN-1 ARI>"]`: returned KAN-1 with 1 pull request (#1) and 1 production deployment.

## What we learned while validating (TWG Labs, 30 Nov)

| Query shape | Result |
|-------------|--------|
| `issue -> jira_work_item_links_external_pull_request -> pr` | works (PR #1) |
| `issue -> jira_work_item_links_external_deployment -> d` | works (1 deployment) |
| `issue -> jira_work_item_links_external_commit -> c` | works (4 commits) |
| `issue -> jira_work_item_links_external_branch -> b` | works (1 branch) |
| `pr -> external_pull_request_has_external_commit -> c` | valid, but **0 results** |
| `d -> external_deployment_has_external_commit -> c` | valid, but **0 results** |
| `UNWIND $list AS x MATCH ...` (List or JSON type) | **error** ("There was an issue running this query") |
| `MATCH (n) WHERE n.ari IN $list` (List type) | **works** |
| `OPTIONAL MATCH (d)-[r]-(x) RETURN type(r)` (generic relationships) | 0 results |

Consequence: with GitHub for Atlassian data, PRs and deployments are linked to **issues**, not to each other through commits. So G3 runs in its issue-level mode (see `DECISIONS.md`).

## Test data

- Site `ashwinisharma0807.atlassian.net`, issue **KAN-1** (issue id `10000`), ARI `ari:cloud:jira:a2f6c688-99e0-4d3f-a2d8-e93dfc94b053:issue/10000`.
- Repo `OlixIgnacious/greenlight-demo`: PR #1 merged 30 Nov, shipped by the "Deploy" workflow to `production` (run 46480425434, success).

## How to register Q1 (you, as the app contributor)

1. In TWG Labs (https://teamwork-graph.atlassian.com/query-builder), with site **ashwinisharma0807** selected, the editor holds Q1 and a `$issueAris` parameter of type List.
2. Click **Save query** and register it against the Forge app **greenlight** (app id `6181f869-9fb9-4630-b63e-995ddecc0518`), name `greenlight_releaseDevArtifacts`, parameter `issueAris` (List, required).
3. Paste the returned `queryKey` into the chat. Allow about a minute before the app can run it.

## Scopes the app needs

`read:graph:issue:jira`, `read:graph:pull-request:external`, `read:graph:deployment:external`. A missing scope returns empty results, not an error.
