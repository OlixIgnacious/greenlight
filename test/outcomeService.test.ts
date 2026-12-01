import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../src/domain/config';
import { buildDecision } from '../src/domain/decision';
import { refreshOutcomes } from '../src/services/outcomes';
import { graphSignals } from '../src/services/signals';
import { MemoryStore, Repository } from '../src/storage/repository';
import { bundle, deployment } from './fixtures';

const NOW = '2026-12-01T12:00:00.000Z';

function goDecision(releaseId: string) {
  return buildDecision({
    input: { decision: 'go', reason: '' },
    projectKey: 'GL',
    releaseId,
    releaseName: 'v',
    verdictAtTime: {
      level: 'green',
      reasons: [],
      counts: { blocker: 0, warning: 0, info: 0 },
      metrics: { itemToCodeCoverage: null, mergedToDeployedCoverage: null, requirementToItemCoverage: null },
    },
    gapIdsAtTime: [],
    decidedBy: 'acc',
    now: '2026-11-19T10:00:00.000Z',
  });
}

function fakeJira(versions: Record<string, object>, bugsByVersion: Record<string, string[]>) {
  const calls: string[] = [];
  const jiraGet = async (path: string) => {
    calls.push(path);
    const v = path.match(/\/version\/(\d+)$/);
    if (v) return versions[v[1]!];
    const jql = decodeURIComponent(path.split('jql=')[1]!.split('&')[0]!);
    const version = jql.match(/affectedVersion = (\d+)/)![1]!;
    if (jql.includes('Incident')) throw new Error('400 issue type Incident does not exist');
    return { issues: (bugsByVersion[version] ?? []).map((key) => ({ key, fields: { created: '2026-11-25T09:00:00.000+0000' } })) };
  };
  return { jiraGet, calls };
}

describe('refreshOutcomes', () => {
  it('marks released versions with new bugs as bad, clean ones as good, unreleased as pending', async () => {
    const repo = new Repository(new MemoryStore());
    for (const id of ['1', '2', '3']) await repo.saveDecision(goDecision(id));
    const { jiraGet } = fakeJira(
      {
        '1': { id: '1', name: '2.2.0', released: true, releaseDate: '2026-11-20' },
        '2': { id: '2', name: '2.1.0', released: true, releaseDate: '2026-11-20' },
        '3': { id: '3', name: '2.4.0', released: false },
      },
      { '1': ['GL-7', 'GL-8'] },
    );
    const summary = await refreshOutcomes({
      repo,
      jiraGet,
      decisions: await repo.listProjectDecisions('GL'),
      settingsFor: async () => DEFAULT_CONFIG,
      now: NOW,
      siteBase: 'https://x.atlassian.net',
    });
    expect(summary).toMatchObject({ releases: 3, errors: [] });
    const byRelease = Object.fromEntries((await repo.listProjectDecisions('GL')).map((d) => [d.releaseId, d.outcome]));
    expect(byRelease['1']).toMatchObject({ status: 'bad', signals: [{ ref: 'GL-7', url: 'https://x.atlassian.net/browse/GL-7' }, { ref: 'GL-8' }] });
    expect(byRelease['2']!.status).toBe('good');
    expect(byRelease['3']!.status).toBe('pending');
  });

  it('is idempotent and merges user-seen deployment failures', async () => {
    const repo = new Repository(new MemoryStore());
    await repo.saveDecision(goDecision('2'));
    const { jiraGet } = fakeJira({ '2': { id: '2', name: '2.1.0', released: true, releaseDate: '2026-11-20' } }, {});
    const args = { repo, jiraGet, settingsFor: async () => DEFAULT_CONFIG, now: NOW };

    const first = await refreshOutcomes({ ...args, decisions: await repo.listProjectDecisions('GL') });
    const second = await refreshOutcomes({ ...args, decisions: await repo.listProjectDecisions('GL') });
    expect([first.decisionsUpdated, second.decisionsUpdated]).toEqual([1, 0]);

    const failed = graphSignals(
      bundle({ deployments: [deployment('d9', { state: 'failed', deployedAt: '2026-11-22T00:00:00.000Z', url: 'https://ci/run/9' })] }),
    );
    await refreshOutcomes({ ...args, decisions: await repo.listProjectDecisions('GL'), extraSignals: { '2': failed } });
    const [d] = await repo.listProjectDecisions('GL');
    expect(d!.outcome).toMatchObject({ status: 'bad', signals: [{ type: 'deployment_failed', ref: 'd9' }] });
  });

  it('reports per-release errors without stopping the others', async () => {
    const repo = new Repository(new MemoryStore());
    await repo.saveDecision(goDecision('1'));
    await repo.saveDecision(goDecision('404'));
    const { jiraGet } = fakeJira({ '1': { id: '1', name: 'a', released: false } }, {});
    const summary = await refreshOutcomes({
      repo,
      jiraGet: async (p) => {
        if (p.endsWith('/404')) throw new Error('not found');
        return jiraGet(p);
      },
      decisions: await repo.listProjectDecisions('GL'),
      settingsFor: async () => DEFAULT_CONFIG,
      now: NOW,
    });
    expect(summary.errors).toEqual(['Release 404: not found']);
  });
});

describe('refreshOutcomes and epics', () => {
  it('leaves epic decisions pending without calling Jira for a version', async () => {
    const repo = new Repository(new MemoryStore());
    await repo.saveDecision(goDecision('epic-10040'));
    const calls: string[] = [];
    const summary = await refreshOutcomes({
      repo,
      jiraGet: async (p) => {
        calls.push(p);
        throw new Error('should not be called');
      },
      decisions: await repo.listProjectDecisions('GL'),
      settingsFor: async () => DEFAULT_CONFIG,
      now: NOW,
    });
    expect(calls).toEqual([]);
    expect(summary.errors).toEqual([]);
    expect((await repo.listProjectDecisions('GL'))[0]!.outcome.status).toBe('pending');
  });
});
