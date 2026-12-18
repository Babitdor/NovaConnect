import type { Task } from './api';

export type SessionGroup = { label: string | null; tasks: Task[] };

/**
 * NovaCode sessions by the NovaCode they belong to. With one NovaCode open there
 * is a single unlabelled group, exactly the list the app always showed; with
 * several (each in its own folder) every group gets its folder name as a header.
 * Order is kept: the first NovaCode, which holds the connection, comes first.
 */
export function groupSessions(tasks: Task[]): SessionGroup[] {
  const groups: SessionGroup[] = [];
  for (const task of tasks) {
    const label = task.group ?? null;
    const known = groups.find((g) => g.label === label);
    if (known) known.tasks.push(task);
    else groups.push({ label, tasks: [task] });
  }
  return groups.length > 1 ? groups : groups.map((g) => ({ ...g, label: null }));
}
