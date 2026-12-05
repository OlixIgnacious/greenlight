# Privacy and security questionnaire: Greenlight

These are the answers for the Marketplace **Privacy & Security** tab, taken from the code (`manifest.yml`, `src/storage/`, `src/resolvers/`) as of this commit. Re-check them whenever storage, scopes or egress change. The questions are grouped as the tab groups them; adjust the wording to match the form.

## Data storage and processing

| Question | Answer |
|---|---|
| Does the app store End-User Data outside Atlassian products and services? | **No.** The app is built on Forge with no egress (no `external.fetch` permissions). All storage uses Forge hosted storage (KVS). |
| Does the app process End-User Data outside Atlassian? | **No.** Processing happens in the user's browser (Forge Custom UI / UI Kit) and in Forge functions. |
| Is the app eligible for "Runs on Atlassian"? | **Yes:** Forge-hosted, no egress, no remote back end. |
| What End-User Data does the app store? | Atlassian account ids (decision author, approver, scope freeze author, and the people listed as decision makers or approvers); free-text decision reasons (up to 2,000 characters) and approval notes (up to 1,000); project keys, release ids and names; issue keys; gap ids; timestamps; rule settings; each release's last verdict as counts and percentages. No issue content, code, names or email addresses. |
| Does the app store personal data? | **Yes, limited:** Atlassian account ids, and any personal information users type into a decision reason or approval note. |
| Does the app write data back to the Atlassian product? | **Yes:** (1) the decision to a Jira project property `greenlight.decision.<versionId>` (as the app); (2) comments and fix tickets, only when a user clicks the button (as that user); (3) approval emails sent through Jira's issue notify API to approvers and deciders (as the user). |
| Does the app log End-User Data? | **No intentional logging.** Logs contain counts and error messages only. Error text from Jira APIs may include keys or ids. |
| Does the app use AI or LLMs? | **No external AI.** Verdicts are computed by deterministic rules. The optional Rovo agent uses Atlassian Rovo; it reads the app's read-only tools and does not change data. |

## Data residency

| Question | Answer |
|---|---|
| Does the app support data residency? | **Yes,** to the extent Forge hosted storage does. All in-scope data is in Forge hosted storage, which follows the host site's data residency realm. Confirm the supported regions against Atlassian's current Forge data residency docs. |
| Supported regions | The regions supported by Forge hosted storage. |
| Does the app support data migration between realms? | Handled by Atlassian for Forge hosted storage. |

## Data retention and deletion

| Question | Answer |
|---|---|
| How long is data kept? | Until it is deleted or the app is uninstalled. Decisions are kept on purpose, to build calibration history. |
| What happens on uninstall? | Atlassian deletes the app's Forge storage under its Forge data retention policy. The project property stays in Jira until an admin removes it. |
| Can customers ask for deletion? | Yes, through [support email]. Project settings can be reset in the app. |
| GDPR / account closure | **Implemented.** A weekly scheduled trigger (`greenlight-privacy`, scope `report:personal-data`) reports every stored account id to Atlassian's personal data reporting API. For accounts Atlassian reports closed, Greenlight replaces the id with a fixed placeholder in decisions, approvals and scope freezes (`decidedBy`, `frozenBy`, `approval.reviewedBy`) and removes it from the decision-maker and approver lists. Free-text decision reasons and approval notes are written by users and are not searched; they are removed when the app is uninstalled. Covered by unit tests (`test/privacy.test.ts`). |

## Security

| Question | Answer |
|---|---|
| Authentication and authorisation | Forge handles authentication. Every resolver checks Jira permissions (browse project; project or Jira admin for settings). The decision author and approver come from the Forge context, never from the client. Who may decide and approve (including "not your own decision") is enforced on the server. The overview returns data only for projects the viewer can browse. |
| Least-privilege scopes | `read:jira-work`, `write:jira-work`, `write:project.property:jira`, `read:jira-user`, `search:confluence`, `storage:app`, `read:graph:issue:jira`, `read:graph:pull-request:external`, `read:graph:deployment:external`. Each is justified in `manifest.yml`. |
| Encryption in transit / at rest | Provided by Atlassian for Forge (TLS; encrypted Forge storage). |
| Third parties / sub-processors | **None** other than Atlassian. |
| Content Security Policy | Forge default. No inline styles, no remote scripts, and all assets are bundled. |
| Input validation | Storage key parts are checked against an allow-list pattern (`assertKeyPart`), reason length is capped, and the verdict, decision kind and severity are validated on the server. |
| Vulnerability disclosure contact | Open an issue at https://github.com/OlixIgnacious/greenlight/issues asking for a private contact; no details in public |
| Security program participation | [Marketplace Bug Bounty: yes / no] |
| Compliance certifications (SOC 2, ISO 27001) | **None.** |
| Data Processing Addendum (DPA) | [Available on request / not available] |

## Customer data the provider can access

| Question | Answer |
|---|---|
| Can the provider access customer data? | **No.** No egress, so no data reaches the provider. Forge logs, which are visible to the provider, contain no intentional personal or issue content. |
