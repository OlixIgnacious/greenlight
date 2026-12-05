/**
 * App storage for decisions, scope baselines and settings (requirements §10).
 * Written against a tiny KeyValueStore interface so it can be unit tested with
 * an in-memory map and swapped for Forge SQL later. Values hold only ids,
 * keys, enums, timestamps and the decision reason: no issue content.
 *
 * Key schema:
 *   decision:{projectKey}:{releaseId}:{decidedAt}   append-only (an approval updates its own record)
 *   baseline:{releaseId}
 *   settings:{projectKey}
 *   governance:{projectKey}                         who decides and approves
 *   verdict:{projectKey}:{releaseId}                last checked verdict (overview page)
 */
import { DEFAULT_CONFIG, type RuleConfig } from '../domain/config';
import type { Decision } from '../domain/decision';
import { normalizeGovernance, type Governance } from '../domain/governance';
import type { VerdictRecord } from '../domain/portfolio';
import type { Baseline } from '../domain/types';

export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
  /** All entries whose key starts with `prefix`, in key order. */
  list<T>(prefix: string): Promise<{ key: string; value: T }[]>;
}

/** Baseline plus who froze it (shown in the UI). */
export interface StoredBaseline extends Baseline {
  frozenBy: string;
  /** True when written by the demo seeding step. */
  seeded?: boolean;
}

const KEY_PART = /^[A-Za-z0-9_-]{1,64}$/;

/** Guard against key injection: project keys and release ids are simple tokens. */
export function assertKeyPart(name: string, value: unknown): asserts value is string {
  if (typeof value !== 'string' || !KEY_PART.test(value)) throw new Error(`Invalid ${name}.`);
}

export class Repository {
  constructor(private readonly store: KeyValueStore) {}

  async saveDecision(decision: Decision): Promise<void> {
    assertKeyPart('project key', decision.projectKey);
    assertKeyPart('release id', decision.releaseId);
    await this.store.set(`decision:${decision.projectKey}:${decision.releaseId}:${decision.decidedAt}`, decision);
  }

  /** Decisions for one release, newest first. */
  async listDecisions(projectKey: string, releaseId: string): Promise<Decision[]> {
    assertKeyPart('project key', projectKey);
    assertKeyPart('release id', releaseId);
    const rows = await this.store.list<Decision>(`decision:${projectKey}:${releaseId}:`);
    return rows.map((r) => r.value).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  }

  /** Every decision in a project, newest first (History view). */
  async listProjectDecisions(projectKey: string): Promise<Decision[]> {
    assertKeyPart('project key', projectKey);
    const rows = await this.store.list<Decision>(`decision:${projectKey}:`);
    return rows.map((r) => r.value).sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  }

  /** Every decision on the site (scheduled outcome job). */
  async listAllDecisions(): Promise<Decision[]> {
    const rows = await this.store.list<Decision>('decision:');
    return rows.map((r) => r.value);
  }

  async getBaseline(releaseId: string): Promise<StoredBaseline | undefined> {
    assertKeyPart('release id', releaseId);
    return this.store.get<StoredBaseline>(`baseline:${releaseId}`);
  }

  /** Every stored scope freeze (personal data reporting). */
  async listBaselines(): Promise<StoredBaseline[]> {
    return (await this.store.list<StoredBaseline>('baseline:')).map((r) => r.value);
  }

  /** When the last personal data report finished (ISO time), if ever. */
  async getPrivacyLastRun(): Promise<string | undefined> {
    return this.store.get<string>('privacy:lastRun');
  }

  async setPrivacyLastRun(at: string): Promise<void> {
    await this.store.set('privacy:lastRun', at);
  }

  async saveBaseline(baseline: StoredBaseline): Promise<void> {
    assertKeyPart('release id', baseline.releaseId);
    await this.store.set(`baseline:${baseline.releaseId}`, baseline);
  }

  /** Saved settings merged over the defaults (so new settings get defaults). */
  async getSettings(projectKey: string): Promise<RuleConfig> {
    assertKeyPart('project key', projectKey);
    const saved = await this.store.get<Partial<RuleConfig>>(`settings:${projectKey}`);
    return { ...DEFAULT_CONFIG, ...(saved ?? {}) };
  }

  async saveSettings(projectKey: string, config: RuleConfig): Promise<void> {
    assertKeyPart('project key', projectKey);
    await this.store.set(`settings:${projectKey}`, config);
  }

  async resetSettings(projectKey: string): Promise<void> {
    assertKeyPart('project key', projectKey);
    await this.store.delete(`settings:${projectKey}`);
  }

  /** Who may decide and approve in a project (defaults when never saved). */
  async getGovernance(projectKey: string): Promise<Governance> {
    assertKeyPart('project key', projectKey);
    return normalizeGovernance(await this.store.get<Partial<Governance>>(`governance:${projectKey}`));
  }

  async saveGovernance(projectKey: string, governance: Governance): Promise<void> {
    assertKeyPart('project key', projectKey);
    await this.store.set(`governance:${projectKey}`, normalizeGovernance(governance));
  }

  /** Governance for every project that saved one (overview page). */
  async listGovernance(): Promise<Record<string, Governance>> {
    const rows = await this.store.list<Partial<Governance>>('governance:');
    return Object.fromEntries(rows.map((r) => [r.key.slice('governance:'.length), normalizeGovernance(r.value)]));
  }

  /** The last verdict someone saw for a release (written by the project and overview pages). */
  async saveVerdict(record: VerdictRecord): Promise<void> {
    assertKeyPart('project key', record.projectKey);
    assertKeyPart('release id', record.releaseId);
    await this.store.set(`verdict:${record.projectKey}:${record.releaseId}`, record);
  }

  async listVerdicts(): Promise<VerdictRecord[]> {
    return (await this.store.list<VerdictRecord>('verdict:')).map((r) => r.value);
  }

  /**
   * Forget everything recorded about a project's releases: every decision, each
   * release's scope freeze and last-seen verdict. Settings and governance are kept.
   * Used only to reset demo projects. Returns how many decisions were removed.
   */
  async clearReleaseState(projectKey: string, releaseIds: string[]): Promise<number> {
    assertKeyPart('project key', projectKey);
    const decisions = await this.listProjectDecisions(projectKey);
    for (const d of decisions) {
      await this.store.delete(`decision:${d.projectKey}:${d.releaseId}:${d.decidedAt}`);
    }
    for (const releaseId of releaseIds) {
      assertKeyPart('release id', releaseId);
      await this.store.delete(`baseline:${releaseId}`);
      await this.store.delete(`verdict:${projectKey}:${releaseId}`);
    }
    return decisions.length;
  }
}

/** In-memory store for tests and local experiments. */
export class MemoryStore implements KeyValueStore {
  private readonly data = new Map<string, unknown>();
  async get<T>(key: string) {
    return this.data.get(key) as T | undefined;
  }
  async set<T>(key: string, value: T) {
    this.data.set(key, structuredClone(value));
  }
  async delete(key: string) {
    this.data.delete(key);
  }
  async list<T>(prefix: string) {
    return [...this.data.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ key, value: value as T }));
  }
}
