import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Trash2 } from "lucide-react";
import { OrphanReport, isValidWorkItemId } from "../../utils/orphans";
import { totalHours } from "../../utils/aggregate";

export interface OrphanCleanupResult {
  deleted: number;
  failed: number;
}

interface OrphanCleanupProps {
  orphans: OrphanReport;
  /** Project Administrators only; everyone else can review but not delete */
  canDelete: boolean;
  onCleanup: () => Promise<OrphanCleanupResult>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How an orphaned entry's missing work item is named wherever it is shown */
export function orphanLabel(workItemId: unknown): string {
  return isValidWorkItemId(workItemId) ? `#${workItemId} (deleted)` : "No work item id";
}

/**
 * Lists time entries whose work item is gone, and lets a Project
 * Administrator delete them.
 *
 * Deletion is permanent, so nothing happens on the first click: it opens the
 * list of exactly what will go, and only the second, explicit button deletes.
 */
export const OrphanCleanup: React.FC<OrphanCleanupProps> = ({
  orphans,
  canDelete,
  onCleanup,
}) => {
  const [reviewing, setReviewing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [result, setResult] = useState<OrphanCleanupResult | null>(null);
  const [error, setError] = useState("");

  const { entries, unverifiedCount } = orphans;
  if (entries.length === 0 && !result) return null;

  const hours = totalHours(entries);

  const handleDelete = async () => {
    setDeleting(true);
    setError("");
    try {
      setResult(await onCleanup());
      setReviewing(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Alert>
      <Trash2 className="h-4 w-4" />
      <AlertDescription className="space-y-2">
        {result && (
          <p>
            {plural(result.deleted, "orphaned entry", "orphaned entries")} deleted.
            {result.failed > 0 &&
              ` ${plural(result.failed, "entry", "entries")} could not be deleted — try again.`}
          </p>
        )}

        {entries.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <span>
              {plural(entries.length, "time entry", "time entries")} ({hours.toFixed(2)} h){" "}
              {entries.length === 1 ? "is" : "are"} logged against work items that no
              longer exist
              {canDelete ? "." : " — only project administrators can delete them."}
            </span>
            <Button size="sm" variant="outline" onClick={() => setReviewing((r) => !r)}>
              {reviewing ? "Hide" : canDelete ? "Review & clean up" : "Show entries"}
            </Button>
          </div>
        )}

        {reviewing && entries.length > 0 && (
          <div className="rounded-md border">
            <div className="max-h-56 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="px-3 py-1.5 text-left font-medium">Work item</th>
                    <th className="px-3 py-1.5 text-left font-medium">Logged by</th>
                    <th className="px-3 py-1.5 text-left font-medium">Date</th>
                    <th className="px-3 py-1.5 text-left font-medium">Activity</th>
                    <th className="px-3 py-1.5 text-right font-medium">Hours</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id} className="border-b last:border-0">
                      <td className="px-3 py-1.5">{orphanLabel(entry.workItemId)}</td>
                      <td className="px-3 py-1.5">{entry.userDisplayName}</td>
                      <td className="px-3 py-1.5">{entry.date}</td>
                      <td className="px-3 py-1.5">{entry.activityType}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums">
                        {entry.hours.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canDelete && (
              <div className="flex flex-wrap items-center gap-2 border-t p-2">
                <span className="text-xs text-muted-foreground">
                  This permanently deletes these entries for everyone who logged
                  them, and cannot be undone.
                </span>
                <div className="flex-1" />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setReviewing(false)}
                  disabled={deleting}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting
                    ? "Deleting..."
                    : `Delete ${plural(entries.length, "entry", "entries")}`}
                </Button>
              </div>
            )}
          </div>
        )}

        {error && <p className="text-destructive">{error}</p>}

        {unverifiedCount > 0 && entries.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {plural(unverifiedCount, "more entry is", "more entries are")} on work items
            that can't be read but aren't in the recycle bin — they may be restricted
            rather than deleted, so they aren't included here.
          </p>
        )}
      </AlertDescription>
    </Alert>
  );
};
