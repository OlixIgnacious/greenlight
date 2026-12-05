# Greenlight privacy policy

**Effective date:** 5 December 2026
**Provider:** Ashwini Sharma ("we", "us")
**Contact:** the GitHub issues page (https://github.com/OlixIgnacious/greenlight/issues)

This policy explains what data the Greenlight app for Jira ("Greenlight", "the app") processes, where it is kept, and your choices. It applies only to Greenlight. Your use of Atlassian products is covered by Atlassian's own privacy policy.

## Summary

- Greenlight runs entirely on Atlassian's Forge platform. It sends no data outside Atlassian, uses no external AI, and has no servers of its own.
- We (the provider) cannot see your data. It stays in your Atlassian site and in Forge storage that Atlassian operates for your site.
- The app stores very little: ids, keys, timestamps, settings, and the reasons people type for their ship decisions.

## Data the app reads

To check a release, Greenlight reads, as the person viewing it and within their Jira permissions:
- Jira data: releases (fix versions), epics, work items and their status, issue links, change history, release "Related work" links, and issue web links
- code data linked to work items through the Atlassian Teamwork Graph: pull requests and deployments
- optionally, Confluence page titles and labels used to find requirement pages for a release

This data is processed in your browser and in Forge functions to compute the verdict. It is not stored by the app. A short-lived copy (up to 5 minutes) is kept in the viewer's browser memory to avoid reloading.

A daily background job reads Jira bug and incident data for released versions, as the app, to check decision outcomes.

## Data the app stores

Greenlight stores the following in Forge hosted storage for your site:

| Data | Purpose |
|---|---|
| Ship decisions: decision type, the reason typed by the user, release id and name, verdict and gap ids at that time, timestamp, outcome signals (issue keys or deployment ids) | Decision history and calibration |
| Atlassian account id of the person who recorded a decision or froze a release's scope, and of anyone who approved or rejected a decision | Show who made and approved the decision |
| Approval settings: the account ids of people allowed to record and approve decisions, and an optional note typed by an approver | Decision approvals |
| Each release's last checked verdict: release id and name, release date, verdict level, gap counts and coverage percentages, the keys of other projects blocking it, time checked | The company-wide overview page and dashboard gadget |
| The key of one work item in the release, saved with a decision that needs approval | Sending approval emails through Jira |
| Scope freeze: release id, work item keys, timestamp | Detect scope changes (rule G7) |
| Project settings: rule thresholds and names | Configure the rules |
| Operational records: which gap notifications and fix tickets were already created, and when the app last updated an issue | Avoid duplicates; keep the app's own updates from hiding stale items |

The app does not store issue summaries, descriptions, comments, code, names, email addresses or other profile details.

Greenlight also writes each decision to a Jira project property (`greenlight.decision.<versionId>`), so your deployment pipelines can read it. That property is stored by Jira in your site.

## Data the app writes to Jira

Only when a user clicks the matching button, the app:
- posts a comment on affected work items, mentioning the assignee
- creates a fix ticket linked to a gap

These actions run as the user who clicked.

When a decision needs approval, Greenlight asks Jira to email the approvers, or the project lead if none are listed. When the decision is reviewed, Jira emails the person who made it. The email is Jira's own notification email, sent for a work item in the release to those people only. It contains the project, the release, the decision, its verdict, and the reason or note people typed.

## Sharing

We do not sell, share or transfer your data. No data leaves Atlassian's platform, and no third parties or sub-processors are involved beyond Atlassian.

The optional Greenlight Rovo agent uses Atlassian Rovo, which is governed by Atlassian's terms.

## Storage location, security and retention

- Stored data is held in Forge hosted storage, operated by Atlassian. It follows your site's data residency settings where Forge supports them.
- Atlassian encrypts it in transit and at rest.
- Data remains until it is deleted, or the app is uninstalled and Atlassian removes the app's storage under its Forge data retention rules.
- Project settings can be reset to defaults at any time in the app's settings page.

## Personal data and your rights

The personal data Greenlight stores is limited to Atlassian account ids and any personal information users choose to type into decision reasons or approval notes.

When an Atlassian account is closed, we handle the erasure through Atlassian's personal data reporting process. [TODO: the app does not do this yet. Implement personal data reporting before publishing this sentence.]

To access, correct or delete data, contact your site administrator or email us at the GitHub issues page (https://github.com/OlixIgnacious/greenlight/issues). Because we cannot access your site's data directly, a request may need your administrator's help.

## Children

Greenlight is a business tool and is not directed at children.

## Changes

We will post changes to this policy at this address and update the effective date.

## Contact

Ashwini Sharma, the GitHub issues page (https://github.com/OlixIgnacious/greenlight/issues)
