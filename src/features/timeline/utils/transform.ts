import { msPerPx } from "features/timeline/utils/viewport";
import { Dayjs } from "dayjs";
import { GanttBottomRowCell, GanttScaleKey } from "shared/types";
import { Task, TaskTransformed } from "shared/task";
import dayjs from "core/dates";
import { TaskTree } from "core/tree";
import { buildTaskOrder, sortTasksBySequence } from "core/reorder";

export function calculateDateOffsets(
  startDate: Dayjs,
  endDate: Dayjs,
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): { barLeft: number; barWidth: number } {
  if (!timelineTicks.length || (!startDate.isValid() && !endDate.isValid())) {
    return { barLeft: 0, barWidth: 0 };
  }

  const scale = msPerPx(scaleKey);
  const origin = timelineTicks[0].startDate.valueOf();
  const total = timelineTicks.reduce((sum, tick) => sum + tick.widthPx, 0);
  const toPx = (date: Dayjs, fallback: number) =>
    date.isValid()
      ? Math.min(total, Math.max(0, (date.valueOf() - origin) / scale))
      : fallback;

  const left = toPx(startDate, 0);
  return {
    barLeft: left,
    barWidth: Math.max(toPx(endDate, total) - left, 1),
  };
}

export function transformTasks(
  tasks: Task[],
  timelineTicks: GanttBottomRowCell[],
  selectedScale: GanttScaleKey,
  tree?: TaskTree
): TaskTransformed[] {
  const sortedTasks = sortTasksBySequence(tasks);
  const { depthOf } = tree ?? buildTaskOrder(sortedTasks, false);

  return sortedTasks.map((task, index) => {
    const order = index + 1;

    return {
      ...task,
      ...calculateDateOffsets(
        dayjs(task.startDate),
        dayjs(task.endDate),
        timelineTicks,
        selectedScale
      ),
      depth: depthOf.get(task.id) ?? 0,
      isSummary: (tree?.childIds.get(task.id)?.length ?? 0) > 0,
      order,
      originalOrder: order,
    };
  });
}
