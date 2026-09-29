import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, CalendarRange, RefreshCw } from "lucide-react";
import { TimeEntry } from "../../models/TimeEntry";
import { TeamIteration, WorkItemMeta } from "../../services/WorkItemMetadataService";
import { exportService } from "../../services/ExportService";
import { formatDateToISO } from "../../utils/dateUtils";
import { hoursByUser } from "../../utils/aggregate";
import {
  buildBreakdown,
  buildSummary,
  GroupBy,
  GROUP_BY_LABELS,
} from "../../utils/breakdown";
import { ACTIVITY_ORDER } from "../../utils/activityColors";
import { buildContributorColors, contributorColor } from "../../utils/contributorColors";
import { ProjectFilters, ProjectFiltersState } from "./ProjectFilters";
import { ProjectKpis } from "./ProjectKpis";
import { BreakdownTable } from "./BreakdownTable";
import { ContributorBars, ContributorTotal } from "./ContributorBars";
import { DailyHoursChart, DailyPoint, DailySeries } from "./DailyHoursChart";
import { ActivityDonutChart } from "../TimesheetReport/ActivityDonutChart";
import { ReportsPanel, ReportDefinition } from "./ReportsPanel";
import { OrphanCleanup, OrphanCleanupResult } from "./OrphanCleanup";
import { EntriesTable } from "./EntriesTable";
import { OrphanReport } from "../../utils/orphans";

const CLOSED_STATES = ["Closed", "Done", "Completed", "Resolved", "Removed"];

/**
 * The breakdown table groups by feature. It used to be switchable, but the
 * other groupings are all answered elsewhere on the page — contributor by the
 * contributor bars and the stacked daily chart, activity by the donut — so the
 * control was three ways of re-reading panels already on screen.
 */
const BREAKDOWN_GROUP_BY: GroupBy = "feature";

const Panel: React.FC<{
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  bodyClassName?: string;
}> = ({ title, subtitle, children, bodyClassName = "p-4" }) => (
  <section className="overflow-hidden rounded-md border bg-card">
    <div className="flex items-center gap-3 border-b px-4 py-2.5">
      <h2 className="text-sm font-semibold">{title}</h2>
      {subtitle && (
        <span className="text-xs text-muted-foreground">{subtitle}</span>
      )}
    </div>
    <div className={bodyClassName}>{children}</div>
  </section>
);

function defaultFilters(): ProjectFiltersState {
  return {
    // All time by default: the report is a project overview, and anything
    // narrower makes a project with historical entries look empty on first open
    userIds: [],
    activityTypes: [],
    iterationPaths: [],
  };
}

export interface ProjectTimesheetViewProps {
  projectName: string;
  /** Entries already attributed to this project — the basis for everything shown */
  projectEntries: TimeEntry[];
  metadata: Map<number, WorkItemMeta>;
  /** Entries that could not be tied to any project, disclosed rather than folded in */
  unattributedCount: number;
  /** True while work item titles are still being resolved */
  isResolvingMetadata?: boolean;
  /** Message from a failed work item lookup, surfaced above the report */
  metadataError?: string | null;
  /** True when work item lookup is broken outright, not merely permission-trimmed */
  endpointFailed?: boolean;
  /** A load error worth showing while some data is still on screen */
  error?: string;
  /** Cross-project reports offered from the Reports panel */
  reports?: ReportDefinition[];
  /** The team's scheduled sprints; selecting one filters the report to its dates */
  iterations?: TeamIteration[];
  /** The user's entries whose work item is gone, offered for cleanup */
  orphans?: OrphanReport | null;
  /** Project Administrators may delete orphaned entries */
  canDeleteEntries?: boolean;
  onCleanupOrphans?: (entries: TimeEntry[]) => Promise<OrphanCleanupResult>;
  /** Deletes one orphaned or unverified entry; offered to administrators only */
  onDeleteOrphan?: (entry: TimeEntry) => Promise<void>;
  /** Web URL of a work item, for links out of the hub */
  workItemUrl?: (id: number) => string;
  onRefresh: () => void;
  onRetry: () => void;
}

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09-21" → "21 Sep", read from the string so no timezone can shift it */
function formatShortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-").map(Number);
  return `${day} ${SHORT_MONTHS[month - 1]}`;
}

/**
 * The whole project report, as a pure function of the data handed to it.
 *
 * Split from its container so the same component renders in Azure DevOps and in
 * the local preview harness — a second copy of this layout would drift from the
 * real one the moment either changed.
 */
export const ProjectTimesheetView: React.FC<ProjectTimesheetViewProps> = ({
  projectName,
  projectEntries,
  metadata,
  unattributedCount,
  isResolvingMetadata = false,
  metadataError = null,
  endpointFailed = false,
  error = "",
  reports = [],
  iterations = [],
  orphans = null,
  canDeleteEntries = false,
  onDeleteOrphan,
  workItemUrl,
  onCleanupOrphans,
  onRefresh,
  onRetry,
}) => {
  const [filters, setFilters] = useState<ProjectFiltersState>(defaultFilters);

  const today = formatDateToISO(new Date());

  /**
   * A selected iteration is a date window, not a work item attribute: it
   * filters by the day each entry was logged for, so time logged during the
   * sprint counts toward it whichever sprint its work item sits in now.
   * Iterations arrive sorted by start date, so this stays in calendar order.
   */
  const selectedIterations = useMemo(
    () => iterations.filter((it) => filters.iterationPaths.includes(it.path)),
    [iterations, filters.iterationPaths],
  );

  const orphanEntryIds = useMemo(
    () => new Set(orphans?.entries.map((e) => e.id) ?? []),
    [orphans],
  );
  const unverifiedEntryIds = useMemo(
    () => new Set(orphans?.unverified.map((e) => e.id) ?? []),
    [orphans],
  );

  /**
   * The range actually applied: first start to last finish of the selected
   * iterations, or else all time — the first to the last entry in this
   * project, so working-day maths stays meaningful.
   */
  const range = useMemo(() => {
    if (selectedIterations.length > 0) {
      return {
        start: selectedIterations[0].startDate,
        end: selectedIterations.reduce(
          (end, it) => (it.finishDate > end ? it.finishDate : end),
          selectedIterations[0].finishDate,
        ),
      };
    }

    const dates = projectEntries.map((e) => e.date).sort();
    return {
      start: dates[0] ?? today,
      end: dates[dates.length - 1] ?? today,
    };
  }, [selectedIterations, projectEntries, today]);

  // Several sprints need not be adjacent, so match each window, not the span
  const rangedEntries = useMemo(
    () =>
      selectedIterations.length > 0
        ? projectEntries.filter((entry) =>
            selectedIterations.some(
              (it) => entry.date >= it.startDate && entry.date <= it.finishDate,
            ),
          )
        : projectEntries.filter(
            (entry) => entry.date >= range.start && entry.date <= range.end,
          ),
    [projectEntries, selectedIterations, range.start, range.end],
  );

  /** How the selected iterations read in a subtitle or message */
  const iterationSummary =
    selectedIterations.length === 1
      ? selectedIterations[0].name
      : `${selectedIterations.length} iterations`;

  const outOfRangeCount = projectEntries.length - rangedEntries.length;

  // Remaining filters apply on top of the date range
  const filteredEntries = useMemo(
    () =>
      rangedEntries.filter((entry) => {
        if (filters.userIds.length > 0 && !filters.userIds.includes(entry.userId)) {
          return false;
        }
        if (
          filters.activityTypes.length > 0 &&
          !filters.activityTypes.includes(entry.activityType)
        ) {
          return false;
        }
        return true;
      }),
    [rangedEntries, filters.userIds, filters.activityTypes],
  );

  const summary = useMemo(
    () => buildSummary(filteredEntries, metadata, range.start, range.end),
    [filteredEntries, metadata, range.start, range.end],
  );

  const rows = useMemo(
    () => buildBreakdown(filteredEntries, metadata, BREAKDOWN_GROUP_BY, orphanEntryIds),
    [filteredEntries, metadata, orphanEntryIds],
  );

  const closedWorkItems = useMemo(() => {
    let closed = 0;
    new Set(filteredEntries.map((e) => e.workItemId)).forEach((id) => {
      const state = metadata.get(id)?.state;
      if (state && CLOSED_STATES.includes(state)) closed++;
    });
    return closed;
  }, [filteredEntries, metadata]);

  const contributors = useMemo<ContributorTotal[]>(() => {
    const names = new Map<string, string>();
    filteredEntries.forEach((e) => names.set(e.userId, e.userDisplayName));

    return Array.from(hoursByUser(filteredEntries).entries())
      .map(([userId, hours]) => ({
        userId,
        displayName: names.get(userId) ?? userId,
        hours,
      }))
      .sort((a, b) => b.hours - a.hours);
  }, [filteredEntries]);

  /** One point per day, carrying both the day's total and its per-contributor split */
  const dailyPoints = useMemo<DailyPoint[]>(() => {
    const byDate = new Map<string, DailyPoint>();

    filteredEntries.forEach((entry) => {
      let point = byDate.get(entry.date);
      if (!point) {
        point = { date: entry.date, hours: 0, byUser: {} };
        byDate.set(entry.date, point);
      }
      point.hours += entry.hours;
      point.byUser[entry.userId] =
        (point.byUser[entry.userId] ?? 0) + entry.hours;
    });

    return Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );
  }, [filteredEntries]);

  const activityHours = useMemo(() => {
    const hours = new Map<string, number>();
    filteredEntries.forEach((entry) => {
      hours.set(
        entry.activityType,
        (hours.get(entry.activityType) ?? 0) + entry.hours,
      );
    });

    // Emit in fixed palette order so donut colours stay stable
    const ordered = new Map<string, number>();
    ACTIVITY_ORDER.forEach((activity) => {
      const value = hours.get(activity);
      if (value !== undefined) ordered.set(activity, value);
    });
    hours.forEach((value, activity) => {
      if (!ordered.has(activity)) ordered.set(activity, value);
    });
    return ordered;
  }, [filteredEntries]);

  // Options come from the loaded data, so they never offer an empty filter
  const contributorOptions = useMemo(() => {
    const names = new Map<string, string>();
    projectEntries.forEach((e) => names.set(e.userId, e.userDisplayName));
    return Array.from(names.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [projectEntries]);

  /**
   * Colours are pinned to a contributor's slot in the project-wide list, not to
   * their position in the filtered set, so narrowing the contributor filter
   * never repaints the people who remain.
   */
  const contributorColors = useMemo(
    () => buildContributorColors(contributorOptions.map((o) => o.value)),
    [contributorOptions],
  );

  /**
   * Stack segments for the daily chart, in the same stable order as the colour
   * slots — so a day's segments keep their vertical order between renders —
   * limited to contributors who actually logged time in the current view.
   */
  const dailySeries = useMemo<DailySeries[]>(() => {
    const present = new Set(filteredEntries.map((e) => e.userId));
    return contributorOptions
      .filter((option) => present.has(option.value))
      .map((option) => ({
        userId: option.value,
        displayName: option.label,
        color: contributorColors.get(option.value) ?? contributorColor(0),
      }));
  }, [filteredEntries, contributorOptions, contributorColors]);

  const activityOptions = useMemo(() => {
    const present = new Set(projectEntries.map((e) => e.activityType as string));
    return ACTIVITY_ORDER.filter((activity) => present.has(activity)).map(
      (activity) => ({ value: activity, label: activity }),
    );
  }, [projectEntries]);

  /**
   * The team's sprints, labelled with their dates — the dates are what the
   * filter applies, so they are shown rather than left to be guessed.
   */
  const iterationOptions = useMemo(
    () =>
      iterations.map((it) => ({
        value: it.path,
        label: `${it.name} · ${formatShortDate(it.startDate)} – ${formatShortDate(it.finishDate)}`,
      })),
    [iterations],
  );

  /**
   * Pre-selects the current sprint, once, the first time the team's sprints
   * arrive — and never again after, so clearing the filter back to "All
   * iterations" sticks rather than being fought on the next render.
   */
  const appliedDefaultIterationRef = useRef(false);
  useEffect(() => {
    if (appliedDefaultIterationRef.current) return;

    const current = iterations.find((it) => it.isCurrent);
    if (!current) return;

    appliedDefaultIterationRef.current = true;
    setFilters((f) =>
      f.iterationPaths.length === 0 ? { ...f, iterationPaths: [current.path] } : f,
    );
  }, [iterations]);

  const showAllTime = () => setFilters((f) => ({ ...f, iterationPaths: [] }));

  const handleExport = () => {
    const safeProject = (projectName || "project").replace(/[^\w-]+/g, "-");

    exportService.exportTimeEntries(
      filteredEntries,
      `timesheet_${safeProject}_${range.start}_to_${range.end}.csv`,
      {
        metadata,
        summary: exportService.generateSummary(
          filteredEntries,
          range.start,
          range.end,
        ),
        contributorHours: hoursByUser(filteredEntries),
        userNames: new Map(
          filteredEntries.map((e) => [e.userId, e.userDisplayName]),
        ),
        orphanEntryIds,
      },
    );
  };

  const rangeSubtitle =
    selectedIterations.length > 0
    ? `${iterationSummary} · ${range.start} to ${range.end}`
    : projectEntries.length === 0
      ? "no entries yet"
      : `all time · ${range.start} to ${range.end}`;

  return (
    <div className="min-h-screen bg-background">
      <div className="border-b bg-card">
        <div className="flex flex-wrap items-end gap-4 p-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Time Sheet</h1>
            <p className="text-sm text-muted-foreground">
              All time logged in {projectName || "this project"} — every work
              item, every contributor.
            </p>
          </div>
          <div className="flex-1" />
          <div className="flex gap-2">
            <Button variant="outline" onClick={onRefresh}>
              <RefreshCw className="mr-2 h-4 w-4" />
              Refresh
            </Button>
            <Button onClick={handleExport} disabled={filteredEntries.length === 0}>
              Export CSV
            </Button>
            {reports.length > 0 && <ReportsPanel reports={reports} />}
          </div>
        </div>
      </div>

      <div className="space-y-3 p-6">
        {error && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <ProjectFilters
          filters={filters}
          onChange={setFilters}
          contributorOptions={contributorOptions}
          activityOptions={activityOptions}
          iterationOptions={iterationOptions}
        />

        {/* A failed lookup is not a permissions problem — say so, because the
            symptom is otherwise identical to every work item being restricted */}
        {metadataError && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              <strong>Work item details could not be loaded.</strong> Feature
              names, states and project scoping are unavailable until this is
              resolved — rows below are grouped by whatever could be read.
              <span className="mt-1 block font-mono text-xs opacity-80">
                {metadataError}
              </span>
            </AlertDescription>
          </Alert>
        )}

        {/* Entries we could not tie to any project are excluded, not folded in —
            disclose them so the totals are not quietly incomplete */}
        {unattributedCount > 0 && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              {unattributedCount}{" "}
              {unattributedCount === 1 ? "entry is" : "entries are"}{" "}
              excluded from this report: their work {
                unattributedCount === 1 ? "item" : "items"
              } could not be read, and they predate project tracking, so they
              cannot be attributed to {projectName || "this project"}.
            </AlertDescription>
          </Alert>
        )}

        {orphans && onCleanupOrphans && (
          <OrphanCleanup
            orphans={orphans}
            canDelete={canDeleteEntries}
            onCleanup={onCleanupOrphans}
          />
        )}

        {/* An empty range is a filter problem, not an empty project — say which */}
        {filteredEntries.length === 0 ? (
          <div className="rounded-md border bg-card p-10 text-center">
            {endpointFailed ? (
              /* Not an empty project — we simply cannot tell which entries
                 belong here, and guessing would show other projects' hours */
              <>
                <AlertCircle className="mx-auto mb-2 h-6 w-6 text-destructive" />
                <p className="text-sm font-medium">
                  Cannot determine which entries belong to this project
                </p>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  Work item lookup is failing, so entries cannot be attributed to
                  a project. Rather than risk showing another project's hours,
                  nothing is displayed. See the error above.
                </p>
                <Button className="mt-4" variant="outline" onClick={onRetry}>
                  Retry
                </Button>
              </>
            ) : projectEntries.length === 0 ? (
              <>
                <p className="text-sm font-medium">
                  No time logged in {projectName || "this project"} yet
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Open a work item in this project and use its Time Sheet tab to
                  log time.
                </p>
              </>
            ) : (
              <>
                <CalendarRange className="mx-auto mb-2 h-6 w-6 text-muted-foreground" />
                <p className="text-sm font-medium">
                  No time entries match the current filters
                </p>
                <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
                  {selectedIterations.length > 0 && outOfRangeCount > 0
                    ? `${outOfRangeCount} ${outOfRangeCount === 1 ? "entry falls" : "entries fall"} outside ${iterationSummary} (${range.start} to ${range.end}).`
                    : "Try clearing the contributor or activity filters."}
                </p>
                {selectedIterations.length > 0 && outOfRangeCount > 0 && (
                  <Button className="mt-4" onClick={showAllTime}>
                    Show all time
                  </Button>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            <ProjectKpis
              summary={summary}
              dailyHours={dailyPoints.map((p) => p.hours)}
            />

            <div className="grid items-start gap-3 lg:grid-cols-[1.85fr_1fr]">
              <div className="min-w-0 space-y-3">
                <Panel
                  title={`Time by ${GROUP_BY_LABELS[BREAKDOWN_GROUP_BY].toLowerCase()}`}
                  subtitle={
                    isResolvingMetadata
                      ? "resolving work item titles..."
                      : `${rows.length} row${rows.length === 1 ? "" : "s"} · ${summary.workItems} work item${summary.workItems === 1 ? "" : "s"}`
                  }
                  bodyClassName=""
                >
                  <BreakdownTable
                    rows={rows}
                    groupBy={BREAKDOWN_GROUP_BY}
                    totalWorkItems={summary.workItems}
                    totalClosedWorkItems={closedWorkItems}
                    metadataFailed={metadataError !== null}
                    workItemUrl={workItemUrl}
                    adminView={canDeleteEntries}
                  />
                </Panel>

                <Panel title="Hours per day" subtitle={rangeSubtitle}>
                  <DailyHoursChart points={dailyPoints} series={dailySeries} />
                </Panel>
              </div>

              <div className="space-y-3">
                <Panel title="Hours by activity">
                  <ActivityDonutChart
                    activityHours={activityHours}
                    totalHours={summary.totalHours}
                  />
                </Panel>

                <Panel title="Hours by contributor">
                  <ContributorBars
                    contributors={contributors}
                    totalHours={summary.totalHours}
                    colors={contributorColors}
                  />
                </Panel>
              </div>
            </div>

            {canDeleteEntries && onDeleteOrphan && (
              <Panel
                title="All entries"
                subtitle={`${filteredEntries.length} entr${filteredEntries.length === 1 ? "y" : "ies"} · administrators only`}
                bodyClassName=""
              >
                <EntriesTable
                  entries={filteredEntries}
                  metadata={metadata}
                  orphanEntryIds={orphanEntryIds}
                  unverifiedEntryIds={unverifiedEntryIds}
                  onDeleteOrphan={onDeleteOrphan}
                  workItemUrl={workItemUrl}
                />
              </Panel>
            )}
          </>
        )}
      </div>
    </div>
  );
};
