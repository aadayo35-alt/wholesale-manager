/**
 * Lightweight bot / scanner protection.
 *
 * The API of an installed shop is reachable from the local network, so it
 * should not act as a free open relay for scanners and crawlers. The filter
 * only rejects requests that clearly come from a well known crawler or a
 * vulnerability scanner - normal browsers, the PWA, the Tauri shell and the
 * mobile clients all pass through untouched.
 */
import type { NextFunction, Request, Response } from 'express';

/** User-agent fragments of crawlers and scanners that have no business here. */
const BLOCKED_AGENTS = [
  'googlebot',
  'bingbot',
  'duckduckbot',
  'slurp',
  'yandexbot',
  'baiduspider',
  'sogou',
  'exabot',
  'facebot',
  'ia_archiver',
  'semrushbot',
  'ahrefsbot',
  'mj12bot',
  'dotbot',
  'petalbot',
  'applebot',
  'bingpreview',
  'gptbot',
  'claudebot',
  'ccbot',
  'curl/',
  'wget/',
  'python-requests',
  'python-urllib',
  'go-http-client',
  'java/',
  'okhttp',
  'scrapy',
  'nikto',
  'sqlmap',
  'masscan',
  'zgrab',
  'nmap',
  'acunetix',
  'nessus',
  'wpscan',
];

/** Paths that are useful for a human browsing the app, so bots are ignored. */
const HUMAN_PATHS = ['/health', '/api/v1/health', '/api/v1/auth/config'];

function userAgentOf(req: Request): string {
  const header = req.headers['user-agent'];
  if (Array.isArray(header)) return header.join(' ');
  return header ?? '';
}

/**
 * Returns true when the request looks like it comes from a crawler or a
 * scanning tool.
 */
export function isBlockedAgent(req: Request): boolean {
  const path = req.path.toLowerCase();
  if (HUMAN_PATHS.some((allowed) => path === allowed)) return false;

  const agent = userAgentOf(req).toLowerCase();
  if (!agent) return false;
  return BLOCKED_AGENTS.some((needle) => agent.includes(needle));
}

export function botFilter(req: Request, res: Response, next: NextFunction): void {
  if (isBlockedAgent(req)) {
    res.status(403).json({
      error: {
        code: 'BLOCKED_AGENT',
        message: 'Automated requests are not accepted on this server',
      },
    });
    return;
  }
  next();
}
