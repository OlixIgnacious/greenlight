/**
 * ProviderClient backed by @forge/bridge. Both calls run as the viewing user,
 * so results respect their Jira permissions.
 */
import { requestJira, requestTeamworkGraph } from '@forge/bridge';

export const forgeClient = {
  async jiraGet(path) {
    const response = await requestJira(path, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
      throw new Error(`Jira request failed (${response.status}) for ${path.split('?')[0]}`);
    }
    return response.json();
  },
  async graph(query, variables) {
    return requestTeamworkGraph(query, variables);
  },
};
