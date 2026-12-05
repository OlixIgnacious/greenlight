/**
 * Match a release the way an agent is likely to name it: by its name ("2.4.0")
 * or by its Jira release id ("10104", the number in a Greenlight page URL such
 * as ".../release/10104"). Case-insensitive, whitespace ignored. A name wins
 * over an id, so a release literally named "10104" is still found by name.
 */
export function pickRelease<T extends { id: string; name: string }>(releases: T[], wanted: string): T | undefined {
  const needle = wanted.trim().toLowerCase();
  if (!needle) return undefined;
  return releases.find((r) => r.name.trim().toLowerCase() === needle) ?? releases.find((r) => String(r.id).trim() === needle);
}
