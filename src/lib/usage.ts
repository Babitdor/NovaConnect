import type { Usage } from './api';

/** How the usage ring and sheet word their numbers. */
export const count = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n);

/** "resets in 3h 20m"; empty when the reset is unknown or already past. `resetsAt` is epoch seconds. */
export function resetsIn(resetsAt: number | null | undefined, now = Date.now()): string {
  const seconds = (resetsAt ?? 0) - Math.floor(now / 1000);
  if (seconds <= 0) return '';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `resets in ${days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`}`;
}

/** The share the usage ring shows, 0 to 1: the context window when there is one, else the fullest plan limit. */
export function headline(usage: Usage | undefined): number | null {
  if (usage?.context?.window) return usage.context.used / usage.context.window;
  const shares = usage?.plans.flatMap((plan) => plan.windows.map((w) => w.used)) ?? [];
  return shares.length ? Math.max(...shares) : null;
}
