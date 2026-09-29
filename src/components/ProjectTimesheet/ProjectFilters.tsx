import React from "react";
import { Label } from "@/components/ui/label";
import { MultiSelect, MultiSelectOption } from "@/components/ui/multi-select";
import { Button } from "@/components/ui/button";

export interface ProjectFiltersState {
  userIds: string[];
  activityTypes: string[];
  /** Selected sprints, which also set the report's dates; empty is all time */
  iterationPaths: string[];
}

interface ProjectFiltersProps {
  filters: ProjectFiltersState;
  onChange: (filters: ProjectFiltersState) => void;
  contributorOptions: MultiSelectOption[];
  activityOptions: MultiSelectOption[];
  iterationOptions: MultiSelectOption[];
  disabled?: boolean;
}

export const ProjectFilters: React.FC<ProjectFiltersProps> = ({
  filters,
  onChange,
  contributorOptions,
  activityOptions,
  iterationOptions,
  disabled,
}) => {
  const set = <K extends keyof ProjectFiltersState>(
    key: K,
    value: ProjectFiltersState[K],
  ) => onChange({ ...filters, [key]: value });

  const hasActiveFilters =
    filters.userIds.length > 0 ||
    filters.activityTypes.length > 0 ||
    filters.iterationPaths.length > 0;

  return (
    <div className="rounded-md border bg-card p-4">
      <div className="flex flex-wrap items-end gap-3">
        {/* Iteration */}
        <div className="space-y-1.5">
          <Label htmlFor="iteration" className="text-xs text-muted-foreground">
            Iteration
          </Label>
          <MultiSelect
            id="iteration"
            className="w-[240px]"
            options={iterationOptions}
            selected={filters.iterationPaths}
            onChange={(iterationPaths) => set("iterationPaths", iterationPaths)}
            allLabel="All iterations"
            disabled={disabled || iterationOptions.length === 0}
          />
        </div>

        {/* Contributors */}
        <div className="space-y-1.5">
          <Label htmlFor="contributors" className="text-xs text-muted-foreground">
            Contributors
          </Label>
          <MultiSelect
            id="contributors"
            className="w-[170px]"
            options={contributorOptions}
            selected={filters.userIds}
            onChange={(userIds) => set("userIds", userIds)}
            allLabel={`All ${contributorOptions.length || ""}`.trim()}
            disabled={disabled}
          />
        </div>

        {/* Activity types */}
        <div className="space-y-1.5">
          <Label htmlFor="activities" className="text-xs text-muted-foreground">
            Activity
          </Label>
          <MultiSelect
            id="activities"
            className="w-[170px]"
            options={activityOptions}
            selected={filters.activityTypes}
            onChange={(activityTypes) => set("activityTypes", activityTypes)}
            allLabel="All types"
            disabled={disabled}
          />
        </div>

        {hasActiveFilters && (
          <Button
            variant="ghost"
            onClick={() =>
              onChange({ userIds: [], activityTypes: [], iterationPaths: [] })
            }
            disabled={disabled}
          >
            Clear all
          </Button>
        )}
      </div>
    </div>
  );
};
