/**
 * Data loading shared by the overview page and the dashboard gadget:
 * the stored part (projects the viewer can see, last verdicts, decisions) from
 * the resolver, plus each project's versions (and optionally open epics) read
 * from Jira as the viewer.
 */
import { useCallback, useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import type { ShippedRelease, UpcomingRelease } from '../../../src/domain/portfolio';
import { listEpics } from '../../../src/providers/jira';
import { client, getOverview, type OverviewData } from './api';

/** Projects whose versions we look up (one Jira call each, two with epics). */
export const MAX_PROJECTS = 60;
/** Open epics per project when epics are included. */
const MAX_EPICS = 20;

export type OverviewCtx = { cloudId: string; siteUrl: string; appId?: string; envId?: string };

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Run `fn` over items, `limit` at a time. */
export async function inBatches<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += limit) await Promise.all(items.slice(i, i + limit).map(fn));
}

/** Non-archived versions of a project, split into upcoming and shipped. */
async function projectVersions(projectKey: string): Promise<{ upcoming: UpcomingRelease[]; shipped: ShippedRelease[] }> {
  const page = (await client.jiraGet(
    `/rest/api/3/project/${encodeURIComponent(projectKey)}/version?status=released,unreleased&orderBy=-releaseDate&maxResults=100`,
  )) as { values?: { id: string; name: string; releaseDate?: string; released?: boolean; archived?: boolean }[] };
  const versions = (page.values ?? []).filter((v) => !v.archived);
  return {
    upcoming: versions
      .filter((v) => !v.released)
      .map((v) => ({ projectKey, releaseId: v.id, name: v.name, releaseDate: v.releaseDate, kind: 'version' as const })),
    shipped: versions.filter((v) => v.released).map((v) => ({ projectKey, releaseId: v.id, name: v.name, releaseDate: v.releaseDate })),
  };
}

export function useOverviewData(includeEpics: boolean) {
  const [ctx, setCtx] = useState<OverviewCtx | null>(null);
  const [data, setData] = useState<OverviewData | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingRelease[]>([]);
  const [shipped, setShipped] = useState<ShippedRelease[]>([]);
  const [progress, setProgress] = useState<string | null>('Loading projects…');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      const context = await view.getContext();
      const ids = /extension\/([^/]+)\/([^/]+)\//.exec(context.localId ?? '');
      if (live) setCtx({ cloudId: context.cloudId!, siteUrl: context.siteUrl, appId: ids?.[1], envId: ids?.[2] });
      const overview = await getOverview();
      if (!live) return;
      setData(overview);
      const projects = overview.projects.slice(0, MAX_PROJECTS);
      const up: UpcomingRelease[] = [];
      const done: ShippedRelease[] = [];
      let count = 0;
      await inBatches(projects, 6, async (p) => {
        try {
          const v = await projectVersions(p.key);
          up.push(...v.upcoming);
          done.push(...v.shipped);
          if (includeEpics) {
            const epics = await listEpics(client, p.key, MAX_EPICS).catch(() => []);
            up.push(
              ...epics.map((e) => ({ projectKey: p.key, releaseId: e.id, name: e.name, releaseDate: e.releaseDate, kind: 'epic' as const, epicKey: e.epicKey })),
            );
          }
        } catch {
          // A project whose versions can't be read is simply left out.
        }
        count += 1;
        if (live) setProgress(`Looking at releases in ${count} of ${projects.length} projects…`);
      });
      if (!live) return;
      setUpcoming(up);
      setShipped(done);
      setProgress(
        overview.projects.length > MAX_PROJECTS ? `Showing releases from the first ${MAX_PROJECTS} of ${overview.projects.length} projects.` : null,
      );
    })().catch((e) => live && setError(message(e)));
    return () => {
      live = false;
    };
  }, [includeEpics]);

  const updateData = useCallback((fn: (d: OverviewData) => OverviewData) => setData((d) => (d ? fn(d) : d)), []);
  return { ctx, data, upcoming, shipped, progress, error, updateData };
}

/** Open a release on its project's Greenlight page (deep link /release/<id>). */
export function openRelease(router: typeof import('@forge/bridge').router, ctx: OverviewCtx | null, projectKey: string, releaseId: string) {
  const path = `/release/${releaseId}`;
  router.navigate({ target: 'module', moduleKey: 'greenlight-project-page', projectKey, path }).catch(() => {
    if (ctx?.appId && ctx.envId) {
      router.navigate(`${ctx.siteUrl}/jira/software/projects/${projectKey}/apps/${ctx.appId}/${ctx.envId}${path}`).catch(() => undefined);
    }
  });
}
