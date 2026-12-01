/**
 * The two transport functions providers need, injected so providers stay
 * testable without Forge. In the app they wrap `requestJira` and
 * `requestTeamworkGraph` from `@forge/bridge` (both run as the viewing user).
 */
export interface ProviderClient {
  /** GET a Jira REST path (e.g. "/rest/api/3/project/GL/versions") and return parsed JSON. Throws on non-2xx. */
  jiraGet(path: string): Promise<unknown>;
  /** Run a Teamwork Graph GraphQL request and return the raw `{ data, errors }` body. */
  graph(query: string, variables?: Record<string, unknown>): Promise<GraphResponse>;
  /**
   * GET a Confluence REST path (e.g. "/wiki/rest/api/search?cql=...").
   * Optional: only works when Greenlight is also installed in Confluence.
   */
  confluenceGet?(path: string): Promise<unknown>;
}

export interface GraphResponse {
  data?: unknown;
  errors?: { message: string }[];
}

/** Error message from anything thrown, without stack traces. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
