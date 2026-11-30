/**
 * Greenlight project page: temporary "graph check" view.
 *
 * Proves the end-to-end data path before the real readiness page is built:
 *   1. Read the project's issues from Jira (as the viewing user).
 *   2. Build their ARIs and run the persisted Teamwork Graph query
 *      `greenlight_releaseDevArtifacts` once for all of them.
 *   3. Show the raw response. `collect(...)` columns come back as
 *      CypherQueryResultListNode { nodes: [CypherQueryResultNode] }.
 */
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { CodeBlock, Heading, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { requestJira, requestTeamworkGraph, view } from '@forge/bridge';
import { GRAPH_PAGE_SIZE, GRAPH_QUERIES } from '../graphQueries';

/** GraphQL wrapper that runs a persisted Cypher query by key. */
const CUSTOM_QUERY = `
  query greenlight_releaseDevArtifacts($queryKey: String!, $queryParams: CypherRequestParams, $first: Int) {
    customQuery(queryKey: $queryKey, queryParams: $queryParams, first: $first) {
      edges {
        node {
          columns {
            key
            value {
              __typename
              ... on CypherQueryResultNode {
                id
                data {
                  __typename
                  ... on JiraWorkItem { key }
                }
              }
              ... on CypherQueryResultListNode {
                nodes {
                  __typename
                  ... on CypherQueryResultNode {
                    id
                    data {
                      __typename
                      ... on ExternalPullRequest { displayId title status url lastUpdatedAt }
                      ... on ExternalDeployment {
                        displayName state url lastUpdatedAt createdAt
                        environment { displayName type }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }`;

const App = () => {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    const run = async () => {
      const context = await view.getContext();
      const projectKey = context.extension?.project?.key;
      const cloudId = context.cloudId;

      // 1. Issues in this project (first 50 is plenty for this check).
      const jql = encodeURIComponent(`project = "${projectKey}" ORDER BY key ASC`);
      const searchRes = await requestJira(`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=50`, {
        headers: { Accept: 'application/json' },
      });
      const search = await searchRes.json();
      const issues = (search.issues || []).map((i) => ({ key: i.key, id: i.id }));
      const issueAris = issues.map((i) => `ari:cloud:jira:${cloudId}:issue/${i.id}`);

      // 2. One persisted-query call for all issues.
      const started = Date.now();
      const graph = await requestTeamworkGraph(CUSTOM_QUERY, {
        queryKey: GRAPH_QUERIES.releaseDevArtifacts,
        queryParams: { issueAris },
        first: GRAPH_PAGE_SIZE,
      }).catch((error) => ({ thrown: String(error?.message || error) }));
      const elapsedMs = Date.now() - started;

      setState({ status: 'done', projectKey, issues, issueAris, graph, elapsedMs });
    };
    run().catch((error) => setState({ status: 'error', message: String(error?.message || error) }));
  }, []);

  if (state.status === 'loading') return <Spinner label="Running the graph check" />;
  if (state.status === 'error') {
    return (
      <SectionMessage appearance="error" title="Graph check failed">
        <Text>{state.message}</Text>
      </SectionMessage>
    );
  }

  const failed = state.graph?.thrown || (state.graph?.errors && state.graph.errors.length > 0);
  return (
    <Stack space="space.200">
      <Heading size="medium">Greenlight: graph check</Heading>
      <SectionMessage
        appearance={failed ? 'error' : 'success'}
        title={failed ? 'The persisted query failed' : 'The persisted query ran'}
      >
        <Text>
          Project {state.projectKey}: {state.issues.length} issues sent in one call, answered in {state.elapsedMs} ms.
        </Text>
      </SectionMessage>
      <Heading size="small">customQuery response</Heading>
      <CodeBlock language="json" text={JSON.stringify(state.graph, null, 2)} />
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
