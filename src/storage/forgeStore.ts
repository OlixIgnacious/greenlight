/** KeyValueStore backed by Forge KVS, plus Jira GET helpers for backend code. */
import api, { assumeTrustedRoute } from '@forge/api';
import { kvs, WhereConditions } from '@forge/kvs';
import type { KeyValueStore } from './repository';

export const forgeStore: KeyValueStore = {
  get: <T>(key: string) => kvs.get<T>(key),
  set: <T>(key: string, value: T) => kvs.set(key, value),
  delete: (key: string) => kvs.delete(key),
  async list<T>(prefix: string) {
    const rows: { key: string; value: T }[] = [];
    let cursor: string | undefined;
    do {
      let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(100);
      if (cursor) query = query.cursor(cursor);
      const page = await query.getMany<T>();
      rows.push(...page.results.map((r) => ({ key: r.key, value: r.value })));
      cursor = page.nextCursor;
    } while (cursor);
    return rows;
  },
};

/**
 * Jira GET as the user or as the app. Paths are built by our own code from
 * validated ids (never from raw client input), so they are trusted routes.
 */
export function jiraGetter(as: 'user' | 'app') {
  return async (path: string): Promise<unknown> => {
    const requester = as === 'user' ? api.asUser() : api.asApp();
    const res = await requester.requestJira(assumeTrustedRoute(path), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Jira ${res.status} for ${path.split('?')[0]}`);
    return res.json();
  };
}

/**
 * Jira write (POST/PUT) as the user or the app. Returns parsed JSON (or null
 * for empty bodies); throws with Jira's status on failure.
 */
export function jiraWriter(as: 'user' | 'app') {
  return async (method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<unknown> => {
    const requester = as === 'user' ? api.asUser() : api.asApp();
    const res = await requester.requestJira(assumeTrustedRoute(path), {
      method,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      // DELETE carries no body.
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`Jira ${res.status} for ${method} ${path.split('?')[0]}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
}

/** Site base URL (for links in stored signals). */
export async function siteBase(as: 'user' | 'app'): Promise<string | undefined> {
  try {
    const info = (await jiraGetter(as)('/rest/api/3/serverInfo')) as { baseUrl?: string };
    return info.baseUrl;
  } catch {
    return undefined;
  }
}
