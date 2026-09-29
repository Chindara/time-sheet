import React, { useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Trash2 } from "lucide-react";
import { TimeEntry } from "../../models/TimeEntry";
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
  onCleanup: (entries: TimeEntry[]) => Promise<OrphanCleanupResult>;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How an orphaned entry's missing work item is named wherever it is shown */
export function orphanLabel(workItemId: unknown): string {
  return isValidWorkItemId(workItemId) ? `#${workItemId} (deleted)` : "No work item id";
}

const EntryList: React.FC<{ entries: TimeEntry[]; label: (e: TimeEntry) => string }> = ({
  entries,
  label,
}) => (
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
            <td className="px-3 py-1.5">{label(entry)}</td>
            <td className="px-3 py-1.5">{entry.userDisplayName}</td>
            <td className="px-3 py-1.5">{entry.date}</td>
            <td className="px-3 py-1.5">{entry.activityType}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{entry.hours.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * Lists time entries whose work item is gone, and lets a Project
 * Administrator delete them.
 *
 * Two groups, deliberately kept apart: proven orphans (recycle bin, invalid
 * id), and unverified ones whose work item merely can't be read — probably
 * destroyed, possibly just restricted. Deletion is permanent, so nothing goes
 * on the first click, and the unverified group also needs an explicit
 * acknowledgement before its delete button unlocks.
 */
export const OrphanCleanup: React.FC<OrphanCleanupProps> = ({
  orphans,
  canDelete,
  onCleanup,
}) => {
  const [open, setOpen] = useState<"proven" | "unverified" | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [result, setResult] = useState<OrphanCleanupResult | null>(null);
  const [error, setError] = useState("");

  const { entries, unverified } = orphans;
  const showUnverified = canDelete && unverified.length > 0;
  if (entries.length === 0 && !showUnverified && !result) return null;

  const toggle = (group: "proven" | "unverified") => {
    setOpen((o) => (o === group ? null : group));
    setAcknowledged(false);
  };

  const handleDelete = async (targets: TimeEntry[]) => {
    setDeleting(true);
    setError("");
    try {
      setResult(await onCleanup(targets));
      setOpen(null);
      setAcknowledged(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  const footer = (targets: TimeEntry[], warning: string, needsAck: boolean) => (
    <div className="space-y-2 border-t p-2">
      {needsAck && (
        <label className="flex items-start gap-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          I've checked that these work items no longer exist. Deleting an entry on a
          work item that is only restricted loses someone's logged time.
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{warning}</span>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => setOpen(null)} disabled={deleting}>
          Cancel
        </Button>
        <Button
          size="sm"
          variant="destructive"
          onClick={() => handleDelete(targets)}
          disabled={deleting || (needsAck && !acknowledged)}
        >
          {deleting ? "Deleting..." : `Delete ${plural(targets.length, "entry", "entries")}`}
        </Button>
      </div>
    </div>
  );

  return (
    <Alert>
      <Trash2 className="h-4 w-4" />
      <AlertDescription className="space-y-2">
        {result && (
          <p>
            {plural(result.deleted, "entry", "entries")} deleted.
            {result.failed > 0 &&
              ` ${plural(result.failed, "entry", "entries")} could not be deleted — try again.`}
          </p>
        )}

        {entries.length > 0 && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {plural(entries.length, "time entry", "time entries")} (
                {totalHours(entries).toFixed(2)} h) {entries.length === 1 ? "is" : "are"}{" "}
                logged against work items that no longer exist
                {canDelete ? "." : " — only project administrators can delete them."}
              </span>
              <Button size="sm" variant="outline" onClick={() => toggle("proven")}>
                {open === "proven" ? "Hide" : canDelete ? "Review & clean up" : "Show entries"}
              </Button>
            </div>
            {open === "proven" && (
              <div className="rounded-md border">
                <EntryList entries={entries} label={(e) => orphanLabel(e.workItemId)} />
                {canDelete &&
                  footer(
                    entries,
                    "This permanently deletes these entries for everyone who logged them, and cannot be undone.",
                    false,
                  )}
              </div>
            )}
          </>
        )}

        {showUnverified && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {plural(unverified.length, "more entry", "more entries")} (
                {totalHours(unverified).toFixed(2)} h) {unverified.length === 1 ? "is" : "are"}{" "}
                on work items that can't be read and aren't in the recycle bin — most
                likely permanently deleted, but possibly restricted.
              </span>
              <Button size="sm" variant="outline" onClick={() => toggle("unverified")}>
                {open === "unverified" ? "Hide" : "Review unverified"}
              </Button>
            </div>
            {open === "unverified" && (
              <div className="rounded-md border border-amber-500/50">
                <EntryList entries={unverified} label={(e) => `#${e.workItemId} (unreadable)`} />
                {footer(
                  unverified,
                  "Open a few in All entries first: a destroyed work item says it does not exist.",
                  true,
                )}
              </div>
            )}
          </>
        )}

        {error && <p className="text-destructive">{error}</p>}
      </AlertDescription>
    </Alert>
  );
};
