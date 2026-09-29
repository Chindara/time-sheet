import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ExternalLink, Trash2 } from "lucide-react";
import { TimeEntry } from "../../models/TimeEntry";
import { WorkItemMeta } from "../../services/WorkItemMetadataService";
import { orphanLabel } from "./OrphanCleanup";

const PAGE_SIZE = 50;

interface EntriesTableProps {
  /** Entries after the report's filters, so the list matches the totals */
  entries: TimeEntry[];
  metadata: Map<number, WorkItemMeta>;
  /** Entries whose work item is gone (see findOrphans) */
  orphanEntryIds: Set<string>;
  /** Entries whose work item can't be read and isn't in the recycle bin */
  unverifiedEntryIds: Set<string>;
  /** Deletes an orphaned or unverified entry; rejects with a message the row shows */
  onDeleteOrphan: (entry: TimeEntry) => Promise<void>;
  /** Web URL of a work item, so live entries can be deleted from its form */
  workItemUrl?: (id: number) => string;
}

/**
 * Every entry behind the report, one row each, for Project Administrators.
 *
 * Only orphaned entries are deleted here. A live entry links to its work item
 * instead: deleting from the form's Time Sheet tab also rewrites the work
 * item's Completed and Remaining Work, which the hub has no form to do.
 *
 * Deleting takes two clicks on the same row: the bin turns the row into a
 * confirmation, so a stray click deletes nothing.
 */
export const EntriesTable: React.FC<EntriesTableProps> = ({
  entries,
  metadata,
  orphanEntryIds,
  unverifiedEntryIds,
  onDeleteOrphan,
  workItemUrl,
}) => {
  const [query, setQuery] = useState("");
  const [orphansOnly, setOrphansOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const workItemText = (entry: TimeEntry) => {
    if (orphanEntryIds.has(entry.id)) return orphanLabel(entry.workItemId);
    const meta = metadata.get(entry.workItemId);
    return meta ? `#${entry.workItemId} ${meta.title}` : `#${entry.workItemId} (unreadable)`;
  };

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return entries
      .filter(
        (entry) =>
          !orphansOnly || orphanEntryIds.has(entry.id) || unverifiedEntryIds.has(entry.id),
      )
      .filter(
        (entry) =>
          !needle ||
          [workItemText(entry), entry.userDisplayName, entry.activityType, entry.description ?? ""]
            .join(" ")
            .toLowerCase()
            .includes(needle),
      )
      .sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      );
  }, [entries, metadata, orphanEntryIds, unverifiedEntryIds, query, orphansOnly]);

  const handleDelete = async (entry: TimeEntry) => {
    setDeletingId(entry.id);
    setErrors((e) => {
      const next = { ...e };
      delete next[entry.id];
      return next;
    });
    try {
      await onDeleteOrphan(entry);
      setConfirmingId(null);
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [entry.id]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 border-b px-4 py-2.5">
        <Input
          placeholder="Search work item, person, activity or description"
          className="h-8 w-[320px]"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(PAGE_SIZE);
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={orphansOnly}
            onChange={(e) => {
              setOrphansOnly(e.target.checked);
              setLimit(PAGE_SIZE);
            }}
          />
          Orphaned &amp; unverified only (
          {entries.filter((e) => orphanEntryIds.has(e.id) || unverifiedEntryIds.has(e.id)).length})
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="px-3 py-2 text-left font-semibold">Date</th>
              <th className="px-3 py-2 text-left font-semibold">Work item</th>
              <th className="px-3 py-2 text-left font-semibold">Logged by</th>
              <th className="px-3 py-2 text-left font-semibold">Activity</th>
              <th className="px-3 py-2 text-left font-semibold">Description</th>
              <th className="px-3 py-2 text-right font-semibold">Hours</th>
              <th className="w-[1%] px-3 py-2" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((entry) => {
              const orphaned = orphanEntryIds.has(entry.id);
              const unverified = unverifiedEntryIds.has(entry.id);
              const deletable = orphaned || unverified;
              const confirming = confirmingId === entry.id;
              const deleting = deletingId === entry.id;

              return (
                <tr
                  key={entry.id}
                  className={`border-b last:border-0 ${confirming ? "bg-destructive/5" : "hover:bg-muted/20"}`}
                >
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{entry.date}</td>
                  <td className="max-w-[280px] px-3 py-2">
                    <div className="flex items-center gap-2">
                      {!orphaned && workItemUrl ? (
                        <a
                          href={workItemUrl(entry.workItemId)}
                          target="_blank"
                          rel="noreferrer"
                          className="truncate hover:underline"
                        >
                          {workItemText(entry)}
                        </a>
                      ) : (
                        <span className="truncate">{workItemText(entry)}</span>
                      )}
                      {orphaned && (
                        <span className="shrink-0 rounded border border-destructive/50 px-1.5 text-xs text-destructive">
                          Orphaned
                        </span>
                      )}
                      {unverified && (
                        <span
                          className="shrink-0 rounded border border-amber-500/60 px-1.5 text-xs text-amber-600 dark:text-amber-400"
                          title="Can't be read and isn't in the recycle bin — probably permanently deleted, possibly restricted"
                        >
                          Unverified
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{entry.userDisplayName}</td>
                  <td className="whitespace-nowrap px-3 py-2">{entry.activityType}</td>
                  <td className="max-w-[260px] truncate px-3 py-2 text-muted-foreground">
                    {entry.description}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">
                    {entry.hours.toFixed(2)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-1.5 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {!orphaned && workItemUrl && (
                        <a
                          href={workItemUrl(entry.workItemId)}
                          target="_blank"
                          rel="noreferrer"
                          title={
                            unverified
                              ? "Open the work item to check whether it still exists"
                              : "Open the work item to edit or delete this entry in its Time Sheet tab"
                          }
                          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Open
                        </a>
                      )}
                      {deletable &&
                        (confirming ? (
                          <>
                            {unverified && (
                              <span className="text-xs text-destructive">May be restricted</span>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7"
                              onClick={() => setConfirmingId(null)}
                              disabled={deleting}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              className="h-7"
                              onClick={() => handleDelete(entry)}
                              disabled={deleting}
                            >
                              {deleting ? "Deleting..." : "Delete"}
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title={unverified ? "Delete unverified entry" : "Delete orphaned entry"}
                            aria-label={`Delete ${entry.userDisplayName}'s ${unverified ? "unverified" : "orphaned"} entry on ${entry.date}`}
                            onClick={() => setConfirmingId(entry.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ))}
                    </div>
                    {errors[entry.id] && (
                      <div className="mt-1 text-xs text-destructive">{errors[entry.id]}</div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {rows.length === 0 && (
        <p className="p-6 text-center text-sm text-muted-foreground">No entries match.</p>
      )}

      {rows.length > limit && (
        <div className="flex items-center justify-center gap-3 border-t p-2 text-xs text-muted-foreground">
          Showing {limit} of {rows.length}
          <Button size="sm" variant="outline" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
            Show more
          </Button>
        </div>
      )}
    </div>
  );
};
