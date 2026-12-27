import { useMemo } from "react";
import { TaskTransformed } from "shared/task";
import { buildGanttRows, GanttRow } from "features/rows/utils/rows";
import { getVisibleTasks } from "core/tree";

interface UseGanttRowModelParams {
  tasks: TaskTransformed[];
  hierarchy: boolean;
  collapsedIds: ReadonlySet<string>;
}

interface GanttRowModel {
  rows: GanttRow[];
  tasks: TaskTransformed[];
}

export function useGanttRowModel({
  tasks,
  hierarchy,
  collapsedIds,
}: UseGanttRowModelParams): GanttRowModel {
  const visible = useMemo(
    () => (hierarchy ? getVisibleTasks(tasks, collapsedIds) : tasks),
    [hierarchy, collapsedIds, tasks]
  );

  return useMemo(() => {
    const rows = buildGanttRows(visible);
    return { rows, tasks: rows.flatMap((row) => row.tasks) };
  }, [visible]);
}
