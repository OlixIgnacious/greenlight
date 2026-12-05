/**
 * Personal data reporting (Atlassian's user privacy rules for Marketplace apps).
 *
 * Greenlight stores Atlassian account ids (who recorded a decision, who
 * approved it, who froze a scope, and the people named as decision makers or
 * approvers). Atlassian requires apps that store account ids to report them
 * about once a week; Atlassian answers which accounts were CLOSED, and the app
 * must then erase the personal data it holds for them.
 *
 * What we hold per account is the id only (names and emails are looked up live
 * and never stored), so "erase" means:
 *   - replace the id with a fixed placeholder on stored decisions, approvals and
 *     scope freezes (the record of WHAT was decided stays; WHO is forgotten), and
 *   - remove the id from the decision-maker and approver lists.
 * Free-text decision reasons are written by users and cannot be searched for
 * personal data; the privacy policy says so.
 *
 * Everything here takes its dependencies as arguments, so it is unit tested
 * without Forge. The scheduled trigger wires in the real report function.
 */
import type { Decision } from '../domain/decision';
import type { Governance } from '../domain/governance';
import type { Repository, StoredBaseline } from '../storage/repository';

/** Stored in place of an account id once Atlassian reports the account closed. */
export const ERASED_ACCOUNT = 'closed-account';

/** Atlassian's rule for a valid account id; "unknown" is documented as invalid to report. */
const ACCOUNT_ID = /^[A-Za-z0-9:_-]{1,128}$/;

/** One account to report: the id and when we obtained it. */
export interface AccountReport {
  accountId: string;
  updatedAt: string;
}

/** Atlassian's answer for one account. */
export interface AccountStatus {
  accountId: string;
  status: 'updated' | 'closed';
}

/** Sends accounts to Atlassian and returns the ones it has news about. */
export type ReportFn = (accounts: AccountReport[]) => Promise<AccountStatus[]>;

function reportable(accountId: unknown): accountId is string {
  return typeof accountId === 'string' && accountId !== 'unknown' && accountId !== ERASED_ACCOUNT && ACCOUNT_ID.test(accountId);
}

/**
 * Every account id we hold, each with the OLDEST time we obtained it (Atlassian
 * asks for the oldest retrieval time when one account appears in several places).
 * Accounts that only appear in the decision-maker and approver lists have no
 * timestamp, so they are reported as fetched now.
 */
export function collectAccounts(
  decisions: Decision[],
  baselines: StoredBaseline[],
  governance: Record<string, Governance>,
  now: string,
): AccountReport[] {
  const oldest = new Map<string, string>();
  const see = (accountId: unknown, at: string) => {
    if (!reportable(accountId)) return;
    const known = oldest.get(accountId);
    if (known === undefined || at < known) oldest.set(accountId, at);
  };
  for (const d of decisions) {
    see(d.decidedBy, d.decidedAt);
    see(d.approval?.reviewedBy, d.approval?.reviewedAt ?? d.decidedAt);
  }
  for (const b of baselines) see(b.frozenBy, b.frozenAt);
  for (const g of Object.values(governance)) {
    for (const id of [...g.deciders, ...g.approvers]) see(id, now);
  }
  return [...oldest].map(([accountId, updatedAt]) => ({ accountId, updatedAt }));
}

/** What an erase pass changed (counts only, for the log). */
export interface EraseSummary {
  decisions: number;
  freezes: number;
  governance: number;
}

/** Forget closed accounts everywhere we store them. */
export async function eraseAccounts(repo: Repository, closed: Set<string>): Promise<EraseSummary> {
  const summary: EraseSummary = { decisions: 0, freezes: 0, governance: 0 };
  if (closed.size === 0) return summary;

  for (const d of await repo.listAllDecisions()) {
    let changed = false;
    if (closed.has(d.decidedBy)) {
      d.decidedBy = ERASED_ACCOUNT;
      changed = true;
    }
    if (d.approval?.reviewedBy && closed.has(d.approval.reviewedBy)) {
      d.approval = { ...d.approval, reviewedBy: ERASED_ACCOUNT };
      changed = true;
    }
    if (changed) {
      await repo.saveDecision(d);
      summary.decisions += 1;
    }
  }

  for (const b of await repo.listBaselines()) {
    if (closed.has(b.frozenBy)) {
      await repo.saveBaseline({ ...b, frozenBy: ERASED_ACCOUNT });
      summary.freezes += 1;
    }
  }

  for (const [projectKey, g] of Object.entries(await repo.listGovernance())) {
    const deciders = g.deciders.filter((id) => !closed.has(id));
    const approvers = g.approvers.filter((id) => !closed.has(id));
    if (deciders.length !== g.deciders.length || approvers.length !== g.approvers.length) {
      await repo.saveGovernance(projectKey, { ...g, deciders, approvers });
      summary.governance += 1;
    }
  }
  return summary;
}

/** Atlassian's default cycle: do not report the same accounts more often than this. */
export const MIN_CYCLE_MS = 6.9 * 24 * 60 * 60 * 1000;

export interface PrivacyRunResult {
  skipped: boolean;
  reported: number;
  closed: number;
  erased: EraseSummary;
}

/**
 * One reporting cycle: skip if we reported recently, otherwise report every
 * stored account, erase the closed ones, and remember when we ran.
 */
export async function runPersonalDataReport(args: { repo: Repository; report: ReportFn; now: string }): Promise<PrivacyRunResult> {
  const { repo, report, now } = args;
  const last = await repo.getPrivacyLastRun();
  if (last && Date.parse(now) - Date.parse(last) < MIN_CYCLE_MS) {
    return { skipped: true, reported: 0, closed: 0, erased: { decisions: 0, freezes: 0, governance: 0 } };
  }
  const accounts = collectAccounts(await repo.listAllDecisions(), await repo.listBaselines(), await repo.listGovernance(), now);
  const statuses = await report(accounts);
  const closed = new Set(statuses.filter((s) => s.status === 'closed').map((s) => s.accountId));
  const erased = await eraseAccounts(repo, closed);
  // "updated" accounts need no action: we keep only ids, never profile data.
  await repo.setPrivacyLastRun(now);
  return { skipped: false, reported: accounts.length, closed: closed.size, erased };
}
