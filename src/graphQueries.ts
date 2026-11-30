/**
 * Teamwork Graph persisted queries registered against this Forge app
 * (see docs/GRAPH_QUERIES.md). Keys are not secrets: a key only runs for the
 * app it was registered to, and always as the viewing user.
 */
export const GRAPH_QUERIES = {
  /** Issue ARIs (List) -> each issue with its linked pull requests and deployments. */
  releaseDevArtifacts: '5b930c4e-7db8-4908-89ba-230936098790',
};

/** Max rows per page for persisted queries (Teamwork Graph limit). */
export const GRAPH_PAGE_SIZE = 25;
