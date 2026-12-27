import { pxPerMs } from "features/timeline/utils/viewport";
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
): { barMarginLeftAmount: number; barWidthSize: number } {
  if (!timelineTicks.length) {
    return { barMarginLeftAmount: 0, barWidthSize: 0 };
  }

  const rate = pxPerMs(scaleKey);
  const origin = timelineTicks[0].startDate.valueOf();
  const total = timelineTicks.reduce((sum, tick) => sum + tick.widthPx, 0);
  const toPx = (date: Dayjs, fallback: number) =>
    date.isValid()
      ? Math.min(total, Math.max(0, (date.valueOf() - origin) * rate))
      : fallback;

  const left = toPx(startDate, 0);
  return {
    barMarginLeftAmount: left,
    barWidthSize: Math.max(toPx(endDate, total) - left, 1),
  };
}

function calculateTaskDepth(
  parentOf: ReadonlyMap<string, string | null>,
  id: string
): number {
  const seen = new Set<string>();
  for (
    let cursor = parentOf.get(id);
    cursor && !seen.has(cursor);
    cursor = parentOf.get(cursor)
  ) {
    seen.add(cursor);
  }
  return seen.size;
}

export function transformTasks(
  tasks: Task[],
  timelineTicks: GanttBottomRowCell[],
  selectedScale: GanttScaleKey,
  tree?: TaskTree
): TaskTransformed[] {
  const sortedTasks = sortTasksBySequence(tasks);
  const { parentOf } = tree ?? buildTaskOrder(sortedTasks, false);

  return sortedTasks.map((task, index) => {
    const depth = calculateTaskDepth(parentOf, task.id);
    const isSummary = (tree?.childIds.get(task.id)?.length ?? 0) > 0;
    const order = index + 1;

    const { barMarginLeftAmount, barWidthSize } = calculateDateOffsets(
      dayjs(task.startDate),
      dayjs(task.endDate),
      timelineTicks,
      selectedScale
    );

    return {
      ...task,
      barLeft: barMarginLeftAmount,
      barWidth: barWidthSize,
      depth,
      isSummary,
      order,
      originalOrder: order,
    };
  });
}
