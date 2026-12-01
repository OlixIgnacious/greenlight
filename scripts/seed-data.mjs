/**
 * Demo dataset for Greenlight (requirements section 11). Shared by
 * seed-jira.mjs (creates the Jira side) and seed-github.mjs (creates the code
 * side in the demo repo). Every item has a stable `id` so the scripts are
 * idempotent: re-running finds existing issues by their seed label.
 *
 * code:
 *   'merged'           PR merged to main -> the Deploy workflow ships it to production
 *   'merged-no-deploy' PR merged with [no-deploy] -> merged but never deployed (G3)
 *   'open'             PR left open (G4 when the item is done)
 *   undefined          no code at all (G2 when the item is done)
 */

export const SEED_LABEL_PREFIX = 'gl-seed-';

/** `category` is the Jira project category, which the Greenlight overview shows as the department. */
export const PROJECTS = [
  { key: 'GL', name: 'Greenlight Demo (Checkout Web)', category: 'Commerce' },
  { key: 'PAY', name: 'Payments Platform (other team)', category: 'Payments' },
];

export const CATEGORIES = [
  { name: 'Commerce', description: 'Checkout and storefront teams' },
  { name: 'Payments', description: 'Payments platform teams' },
];

export const VERSIONS = [
  { name: '2.0.0', released: true, releaseDate: '2026-10-15', description: 'Historical release (seeded)' },
  { name: '2.1.0', released: true, releaseDate: '2026-11-01', description: 'Historical release (seeded)' },
  { name: '2.2.0', released: true, releaseDate: '2026-11-20', description: 'Historical release (seeded)' },
  // Due dates for the overview: 2.3.0 is just past due (Green, but nobody has decided), 2.4.0 is due in a few days.
  { name: '2.3.0', released: false, releaseDate: '2026-11-28', description: 'Clean release: expected Green' },
  { name: '2.4.0', released: false, releaseDate: '2026-12-05', description: 'Messy release: expected Red' },
];

/** status: 'todo' | 'inprogress' | 'done' (mapped to a transition with that status category). */
/** Late additions to 2.4.0: left out of the seeded scope freeze so G7 (scope creep) fires. */
export const LATE_ADDITIONS = ["240-10", "240-11", "240-12"];

export const ISSUES = [
  // ---- PAY: another team's work that blocks GL ----
  { id: 'pay-1', project: 'PAY', type: 'Story', status: 'inprogress', summary: 'Expose refund status API for checkout' },
  { id: 'pay-2', project: 'PAY', type: 'Task', status: 'done', summary: 'Rotate payment gateway credentials' },
  { id: 'pay-3', project: 'PAY', type: 'Story', status: 'todo', summary: 'Support partial captures' },

  // ---- 2.0.0 and 2.1.0: older releases for the History view. Jira only, no new PRs:
  // any new merge to main would deploy GL-21's [no-deploy] commits and remove the G3 demo.
  { id: '200-1', project: 'GL', version: '2.0.0', type: 'Story', status: 'done', summary: 'Checkout redesign: new step indicator' },
  { id: '200-2', project: 'GL', version: '2.0.0', type: 'Task', status: 'done', summary: 'Move checkout to the new design system' },
  { id: '200-3', project: 'GL', version: '2.0.0', type: 'Bug', status: 'done', summary: 'Back button resets the cart' },
  { id: '210-1', project: 'GL', version: '2.1.0', type: 'Story', status: 'done', summary: 'PayPal express checkout' },
  { id: '210-2', project: 'GL', version: '2.1.0', type: 'Story', status: 'done', summary: 'Order confirmation email redesign' },
  { id: '210-3', project: 'GL', version: '2.1.0', type: 'Task', status: 'done', summary: 'Cache shipping rates for 10 minutes' },

  // ---- 2.2.0: shipped; later bugs make the "Go" decision look bad ----
  { id: '220-1', project: 'GL', version: '2.2.0', type: 'Story', status: 'done', code: 'merged', summary: 'Guest checkout: remember shipping address' },
  { id: '220-2', project: 'GL', version: '2.2.0', type: 'Story', status: 'done', code: 'merged', summary: 'Show delivery estimate on cart page' },
  { id: '220-3', project: 'GL', version: '2.2.0', type: 'Task', status: 'done', code: 'merged', summary: 'Upgrade address autocomplete library' },
  { id: '220-4', project: 'GL', version: '2.2.0', type: 'Bug', status: 'done', code: 'merged', summary: 'Promo code field loses focus on mobile' },
  { id: '220-5', project: 'GL', version: '2.2.0', type: 'Story', status: 'done', code: 'merged', summary: 'Apple Pay button on product page' },
  { id: '220-6', project: 'GL', version: '2.2.0', type: 'Task', status: 'done', code: 'merged', summary: 'Add checkout funnel analytics events' },
  // Bugs found after 2.2.0 shipped (affects version 2.2.0): outcome signals.
  { id: '220-bug-1', project: 'GL', affectsVersion: '2.2.0', type: 'Bug', status: 'todo', summary: 'Saved address not applied for returning guests' },
  { id: '220-bug-2', project: 'GL', affectsVersion: '2.2.0', type: 'Bug', status: 'inprogress', summary: 'Apple Pay sheet shows wrong total with promo code' },

  // ---- 2.3.0: clean -> Green ----
  { id: '230-1', project: 'GL', version: '2.3.0', type: 'Story', status: 'done', code: 'merged', summary: 'One-page checkout layout' },
  { id: '230-2', project: 'GL', version: '2.3.0', type: 'Story', status: 'done', code: 'merged', summary: 'Inline card validation messages' },
  { id: '230-3', project: 'GL', version: '2.3.0', type: 'Task', status: 'done', code: 'merged', summary: 'Lazy-load payment SDK' },
  { id: '230-4', project: 'GL', version: '2.3.0', type: 'Bug', status: 'done', code: 'merged', summary: 'Tax rounding off by one cent for EU' },
  { id: '230-5', project: 'GL', version: '2.3.0', type: 'Story', status: 'done', code: 'merged', summary: 'Order summary sticky on desktop' },
  { id: '230-6', project: 'GL', version: '2.3.0', type: 'Task', status: 'done', code: 'merged', summary: 'Checkout accessibility labels' },

  // ---- 2.4.0: messy -> Red ----
  { id: '240-1', project: 'GL', version: '2.4.0', type: 'Story', status: 'done', code: 'merged', summary: 'Split payments between two cards' },
  { id: '240-2', project: 'GL', version: '2.4.0', type: 'Story', status: 'done', code: 'merged', summary: 'Gift card balance check' },
  { id: '240-3', project: 'GL', version: '2.4.0', type: 'Task', status: 'done', code: 'merged', summary: 'Rate-limit promo code attempts' },
  { id: '240-4', project: 'GL', version: '2.4.0', type: 'Bug', status: 'done', code: 'merged', summary: 'Currency symbol wrong for CHF' },
  // G2: done, no code
  { id: '240-5', project: 'GL', version: '2.4.0', type: 'Story', status: 'done', summary: 'Show refund status in order history' },
  { id: '240-6', project: 'GL', version: '2.4.0', type: 'Task', status: 'done', summary: 'Update checkout terms copy' },
  // G3: merged but never deployed
  { id: '240-7', project: 'GL', version: '2.4.0', type: 'Story', status: 'done', code: 'merged-no-deploy', summary: 'Save card for later (tokenised)' },
  // G4: done but PR still open
  { id: '240-8', project: 'GL', version: '2.4.0', type: 'Bug', status: 'done', code: 'open', summary: 'Address form crashes on long postcodes' },
  // G5: blocked by another team's unfinished item
  { id: '240-9', project: 'GL', version: '2.4.0', type: 'Story', status: 'inprogress', blockedBy: 'pay-1', summary: 'Refund button in order details' },
  // Late additions (G7 once scope is frozen before they are added; becomes stale later, G6)
  { id: '240-10', project: 'GL', version: '2.4.0', type: 'Story', status: 'todo', summary: 'Buy now, pay later option' },
  { id: '240-11', project: 'GL', version: '2.4.0', type: 'Task', status: 'todo', summary: 'Checkout A/B test harness' },
  { id: '240-12', project: 'GL', version: '2.4.0', type: 'Story', status: 'todo', summary: 'Address lookup for Ireland (Eircode)' },
];
