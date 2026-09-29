import type { TimeEntry } from '../models/TimeEntry';
// Type-only: the service imports this module, so a value import would cycle
import type { WorkItemMeta } from '../services/WorkItemMetadataService';

/**
 * Whether a stored work item id could name a real work item at all. Entries
 * written by a bug, or edited by hand, can carry 0, a string or nothing.
 */
export function isValidWorkItemId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id > 0;
}

export interface OrphanReport {
  /** Entries proven to have no work item, oldest first */
  entries: TimeEntry[];
  /**
   * Entries whose work item can't be read but isn't in the recycle bin. Azure
   * DevOps reports "no permission" and "permanently destroyed" identically, so
   * these are never treated as orphaned.
   */
  unverifiedCount: number;
}

/**
 * Finds entries whose work item provably no longer exists.
 *
 * Time entries live in extension storage, not on the work item, so deleting a
 * work item leaves its entries behind. An unreadable work item is not proof of
 * that — it may just be restricted — so an entry only counts as orphaned when
 * its id is invalid outright or its work item is in the recycle bin.
 *
 * @param deletedIds ids in this project's recycle bin; null when that lookup
 *   failed, in which case only invalid ids are treated as proven
 */
export function findOrphans(
  entries: TimeEntry[],
  metadata: Map<number, WorkItemMeta>,
  deletedIds: Set<number> | null
): OrphanReport {
  const orphans: TimeEntry[] = [];
  let unverifiedCount = 0;

  for (const entry of entries) {
    const invalid = !isValidWorkItemId(entry.workItemId);
    if (!invalid && metadata.has(entry.workItemId)) continue;

    if (invalid || deletedIds?.has(entry.workItemId)) {
      orphans.push(entry);
    } else {
      unverifiedCount++;
    }
  }

  orphans.sort((a, b) => a.date.localeCompare(b.date));
  return { entries: orphans, unverifiedCount };
}
