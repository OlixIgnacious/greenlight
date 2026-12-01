/**
 * A link that opens in a new browser tab from inside the Forge Custom UI iframe.
 *
 * The iframe is sandboxed without popup permission, so a plain
 * <a target="_blank"> click does nothing. Forge's router.open() asks the host
 * page to open the URL instead (Jira shows its own "leaving Atlassian" prompt
 * for external sites such as GitHub).
 *
 * The real href is kept so the link still shows its destination on hover,
 * can be copied, and stays accessible to screen readers and keyboards.
 */
import type { MouseEvent, ReactNode } from 'react';
import { router } from '@forge/bridge';

export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  const open = (event: MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle modified clicks (for example "open in new window")
    // as far as the sandbox allows; take over plain clicks.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    router.open(href).catch(() => {
      // The host refused (for example an unsupported URL): fall back to a direct attempt.
      window.open(href, '_blank', 'noopener,noreferrer');
    });
  };
  return (
    <a href={href} target="_blank" rel="noreferrer" onClick={open} className={className}>
      {children}
    </a>
  );
}
