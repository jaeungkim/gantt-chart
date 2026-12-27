import { GANTT_SCALE_CONFIG, TIMELINE_SHIFT_BUFFER } from "shared/constants";
import { Dayjs } from "dayjs";
import {
  GanttBottomRowCell,
  GanttDragBounds,
  GanttDragMode,
  GanttLabelUnit,
  GanttLocaleOptions,
  GanttRangeExtension,
  GanttScaleKey,
  GanttTopHeaderGroup,
  GanttVisibleRange,
} from "shared/types";
import {
  GanttInteractionConfig,
  resolveTaskInteraction,
  Task,
  TaskTransformed,
} from "shared/task";
import dayjs, { startOfQuarter, startOfWeek } from "core/dates";
import { resolveFormatters, resolveLabelUnit } from "shared/utils/i18n";
import { msPerPx, NO_RANGE_EXTENSION } from "features/timeline/utils/viewport";
import { tickAxis, tickCellAt } from "./tickAxis";
import { transformTasks } from "./transform";
import { buildTaskTree, rollUpTasks } from "core/tree";

interface TimelineData {
  bottomCells: GanttBottomRowCell[];
  transformedTasks: TaskTransformed[];
}

export const OFF_DAY_KEY = "off";

export interface NonWorkingDay {
  key: string;
  label?: string;
  color?: string;
}

export interface NonWorkingRange {
  left: number;
  width: number;
  label?: string;
  color?: string;
}

export function originShiftPx(
  prevTicks: GanttBottomRowCell[],
  nextTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): number {
  if (!prevTicks.length || !nextTicks.length) return 0;

  return (
    calculateDateOffsetPx(prevTicks[0].startDate, nextTicks, scaleKey) ??
    0 - (calculateDateOffsetPx(nextTicks[0].startDate, prevTicks, scaleKey) ?? 0)
  );
}

export function computeNonWorkingRanges(
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey,
  nonWorkingDayAt: (date: Dayjs) => NonWorkingDay | null
): NonWorkingRange[] {
  const { tickUnit, unitPerTick } = GANTT_SCALE_CONFIG[scaleKey];
  if (tickUnit !== "day" && tickUnit !== "hour") return [];

  const daysPerTick = tickUnit === "day" ? unitPerTick : 1;

  const ranges: NonWorkingRange[] = [];
  let offset = 0;
  let prevKey: string | null = null;

  for (const tick of timelineTicks) {
    const dayWidth = tick.widthPx / daysPerTick;

    for (let day = 0; day < daysPerTick; day++) {
      const nonWorking = nonWorkingDayAt(tick.startDate.add(day, "day"));
      if (nonWorking) {
        if (nonWorking.key === prevKey) {
          ranges[ranges.length - 1].width += dayWidth;
        } else {
          ranges.push({
            left: offset + day * dayWidth,
            width: dayWidth,
            ...(nonWorking.label !== undefined && { label: nonWorking.label }),
            ...(nonWorking.color !== undefined && { color: nonWorking.color }),
          });
        }
      }
      prevKey = nonWorking?.key ?? null;
    }

    offset += tick.widthPx;
  }

  return ranges;
}

export function shiftByDragSteps(
  date: Dayjs,
  steps: number,
  scaleKey: GanttScaleKey
): Dayjs {
  const { dragStepUnit, dragStepAmount } = GANTT_SCALE_CONFIG[scaleKey];
  return date.add(steps * dragStepAmount, dragStepUnit);
}

export function pxBetweenDates(
  from: Dayjs,
  to: Dayjs,
  scaleKey: GanttScaleKey
): number {
  return to.diff(from) / msPerPx(scaleKey);
}

export function toDragBounds(
  min: string | undefined,
  max: string | undefined
): GanttDragBounds | null {
  if (!min && !max) return null;
  return { min: min ? dayjs(min) : undefined, max: max ? dayjs(max) : undefined };
}

export function clampDragDates(
  mode: Exclude<GanttDragMode, "bar">,
  startDate: Dayjs,
  endDate: Dayjs,
  bounds: GanttDragBounds,
  scaleKey: GanttScaleKey
): { startDate: Dayjs; endDate: Dayjs } {
  const { min, max } = bounds;

  if (mode === "left") {
    let start = startDate;
    if (min && start.valueOf() < min.valueOf()) start = min;
    if (max && start.valueOf() > max.valueOf()) start = max;

    let latestStart = shiftByDragSteps(endDate, -1, scaleKey);
    if (min?.isBefore(endDate) && min.isAfter(latestStart)) latestStart = min;
    if (start.valueOf() > latestStart.valueOf()) start = latestStart;

    return { startDate: start, endDate };
  }

  let end = endDate;
  if (max && end.valueOf() > max.valueOf()) end = max;
  if (min && end.valueOf() < min.valueOf()) end = min;

  let earliestEnd = shiftByDragSteps(startDate, 1, scaleKey);
  if (max?.isAfter(startDate) && max.isBefore(earliestEnd)) earliestEnd = max;
  if (end.valueOf() < earliestEnd.valueOf()) end = earliestEnd;

  return { startDate, endDate: end };
}

interface MoveMember {
  start: Dayjs;
  end: Dayjs;
  bounds: GanttDragBounds;
}

export function collectMoveMembers(
  rawTasks: Task[],
  movingIds: Set<string>,
  target: TaskTransformed,
  interaction?: GanttInteractionConfig
): MoveMember[] {
  return rawTasks.flatMap((raw) => {
    if (!movingIds.has(raw.id)) return [];

    const task = raw.id === target.id ? target : raw;
    const { minDate, maxDate } = resolveTaskInteraction(task, interaction);
    const bounds = toDragBounds(minDate, maxDate);
    return bounds
      ? [{ start: dayjs(task.startDate), end: dayjs(task.endDate), bounds }]
      : [];
  });
}

export function clampMoveDelta(
  members: MoveMember[],
  requestedMs: number
): number {
  const lo = Math.min(0, requestedMs);
  const hi = Math.max(0, requestedMs);

  let delta = requestedMs;
  for (const { start, end, bounds } of members) {
    let allowed = requestedMs;
    if (bounds.max && bounds.max.diff(end) < allowed) allowed = bounds.max.diff(end);
    if (bounds.min && bounds.min.diff(start) > allowed) allowed = bounds.min.diff(start);
    allowed = Math.min(hi, Math.max(lo, allowed));
    if (Math.abs(allowed) < Math.abs(delta)) delta = allowed;
  }

  return delta;
}

export function calculateDateOffsetPx(
  date: Dayjs,
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): number | null {
  const range = timelineRange(timelineTicks, scaleKey);
  const inside =
    range && !date.isBefore(range.start) && date.isBefore(range.end);
  return inside ? pxBetweenDates(range.start, date, scaleKey) : null;
}

export function dateAtOffsetPx(
  offsetPx: number,
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): Dayjs | null {
  const range = timelineRange(timelineTicks, scaleKey);
  if (!range || offsetPx < 0) return null;

  const date = range.start.add(offsetPx * msPerPx(scaleKey), "millisecond");
  return date.isBefore(range.end) ? date : null;
}

export function timelineRange(
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): { start: Dayjs; end: Dayjs } | null {
  if (!timelineTicks.length) return null;

  const { tickUnit, unitPerTick } = GANTT_SCALE_CONFIG[scaleKey];
  const last = timelineTicks[timelineTicks.length - 1];

  return {
    start: timelineTicks[0].startDate,
    end: last.startDate.add(unitPerTick, tickUnit),
  };
}

interface DrawnRange {
  startDate: Dayjs;
  endDate: Dayjs;
  leftPx: number;
  widthPx: number;
}

export function snapDrawnRange(
  startPx: number,
  endPx: number,
  timelineTicks: GanttBottomRowCell[],
  scaleKey: GanttScaleKey
): DrawnRange | null {
  if (!timelineTicks.length) return null;

  const { tickUnit, unitPerTick } = GANTT_SCALE_CONFIG[scaleKey];
  const axis = tickAxis(timelineTicks);
  const first = tickCellAt(axis, Math.min(startPx, endPx));
  const last = tickCellAt(axis, Math.max(startPx, endPx));
  if (!first || !last) return null;

  return {
    startDate: timelineTicks[first.index].startDate,
    endDate: timelineTicks[last.index].startDate.add(unitPerTick, tickUnit),
    leftPx: first.left,
    widthPx: last.left + last.width - first.left,
  };
}

export function findDateRangeFromTasks(
  tasks: Task[],
  emptyAt = NaN
): { minDate: Dayjs; maxDate: Dayjs } {
  let minTime = Infinity;
  let maxTime = -Infinity;

  for (const task of tasks) {
    for (const date of [task.startDate, task.endDate]) {
      const time = date ? dayjs(date).valueOf() : NaN;
      if (Number.isNaN(time)) continue;
      minTime = Math.min(minTime, time);
      maxTime = Math.max(maxTime, time);
    }
  }
  if (minTime === Infinity) minTime = maxTime = emptyAt;

  return {
    minDate: dayjs(minTime),
    maxDate: dayjs(maxTime),
  };
}

/** Keeps an open-ended date such as 9999-12-31 from building a timeline too long to draw. */
export const MAX_TIMELINE_CELLS = 120_000;

function createBottomRowCells(
  rangeStart: Dayjs,
  rangeEnd: Dayjs,
  selectedScale: GanttScaleKey
): GanttBottomRowCell[] {
  const { tickAlign, tickUnit, unitPerTick } = GANTT_SCALE_CONFIG[selectedScale];

  const cells: GanttBottomRowCell[] = [];
  let current = tickAlign
    ? groupStartDate(rangeStart, tickAlign)
    : rangeStart.startOf(tickUnit);

  while (current.isBefore(rangeEnd) && cells.length < MAX_TIMELINE_CELLS) {
    const next = current.add(unitPerTick, tickUnit);
    cells.push({
      startDate: current,
      widthPx: pxBetweenDates(current, next, selectedScale),
    });
    current = next;
  }

  return cells;
}

function groupStartDate(
  date: Dayjs,
  labelUnit: GanttLabelUnit,
  firstDayOfWeek?: number
): Dayjs {
  if (labelUnit === "quarter") return startOfQuarter(date);
  if (labelUnit === "week") return startOfWeek(date, firstDayOfWeek);
  return date.startOf(labelUnit);
}

export function createTopHeaderGroups(
  bottomCells: GanttBottomRowCell[],
  selectedScale: GanttScaleKey,
  localeOptions?: GanttLocaleOptions
): GanttTopHeaderGroup[] {
  const labelUnit = resolveLabelUnit(selectedScale, localeOptions);
  const { header } = resolveFormatters(selectedScale, localeOptions);

  const groups: GanttTopHeaderGroup[] = [];
  for (const cell of bottomCells) {
    const label = header(
      groupStartDate(cell.startDate, labelUnit, localeOptions?.firstDayOfWeek)
    );
    const last = groups[groups.length - 1];
    if (last?.label === label) {
      last.widthPx += cell.widthPx;
    } else {
      groups.push({ label, widthPx: cell.widthPx });
    }
  }

  return groups;
}

export function computeTimelineData(
  rawTasks: Task[],
  selectedScale: GanttScaleKey,
  visibleRange?: GanttVisibleRange,
  hierarchy = false,
  extension: GanttRangeExtension = NO_RANGE_EXTENSION
): TimelineData {
  const fixedStart = visibleRange?.start;
  const fixedEnd = visibleRange?.end;

  const tree = hierarchy ? buildTaskTree(rawTasks) : undefined;
  const tasks = tree ? rollUpTasks(rawTasks, tree) : rawTasks;

  let rangeStart = fixedStart;
  let rangeEnd = fixedEnd;

  if (!rangeStart || !rangeEnd) {
    const fitted = findDateRangeFromTasks(tasks, Date.now());
    const minDate = fixedEnd?.isBefore(fitted.minDate) ? fixedEnd : fitted.minDate;
    const maxDate = fixedStart?.isAfter(fitted.maxDate) ? fixedStart : fitted.maxDate;
    const { tickUnit, unitPerTick } = GANTT_SCALE_CONFIG[selectedScale];
    const buffer = TIMELINE_SHIFT_BUFFER * unitPerTick;
    rangeStart =
      rangeStart ?? minDate.subtract(buffer + extension.before * unitPerTick, tickUnit);
    rangeEnd = rangeEnd ?? maxDate.add(buffer + extension.after * unitPerTick, tickUnit);
  }

  const bottomCells = createBottomRowCells(
    rangeStart,
    rangeEnd,
    selectedScale
  );
  const transformedTasks = transformTasks(
    tasks,
    bottomCells,
    selectedScale,
    tree
  );

  return { bottomCells, transformedTasks };
}
