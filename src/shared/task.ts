export { normalizeProgress } from 'core/types';
export type {
  DependencyType,
  Task,
  TaskDependency,
} from 'core/types';

import dayjs from 'core/dates';
import { MIN_RESIZABLE_WIDTH } from 'shared/constants';
import type { Task, TaskDependency } from 'core/types';

/** The chart-wide interaction props as one type (there is no `interaction` prop); a task's own field of the same name wins. See https://gantt.jaeungkim.com/docs/ref/interaction-config */
export interface GanttInteractionConfig {
  /** Blocks every edit on every task (default false). Any `allowX` flag or a task's own `readOnly` beats it, and it never blocks reordering. */
  readOnly?: boolean;
  /** Dragging a bar along the timeline; allowed unless `readOnly`. */
  allowMove?: boolean;
  /** Dragging either bar edge and editing the detail panel's dates; allowed unless `readOnly`, never on a summary row. */
  allowResize?: boolean;
  /** Editing progress in the detail panel, as bars have no progress handle; allowed unless `readOnly`, never on a summary row. */
  allowProgressChange?: boolean;
  /** Drawing a dependency from or onto a bar; allowed unless `readOnly`, and the task at each end must allow it. */
  allowLinkCreate?: boolean;
  /** Selecting and deleting a dependency arrow, where the successor's flag decides; allowed unless `readOnly`. */
  allowLinkDelete?: boolean;
  /** Drawing a task below the last row, the Add task button and `addTask()`; allowed unless `readOnly`, chart-wide only, and needs `onTaskCreate`. */
  allowTaskCreate?: boolean;
  /** Dragging a task-list row to a new position or parent; opt-in (default `false`), and never a row lane-mates share. A move rewrites `sequence`, and `parentId` on a re-parent. */
  allowReorder?: boolean;
  /** Earliest date a drag or a built-in detail-panel edit can reach, as an ISO string read in UTC. A task's own value wins. */
  minDate?: string;
  /** Latest date a drag or a built-in detail-panel edit can reach, as an ISO string read in UTC. A task's own value wins. */
  maxDate?: string;
}

interface ResolvedTaskInteraction {
  canMove: boolean;
  canResize: boolean;
  canChangeProgress: boolean;
  canCreateLink: boolean;
  canDeleteLink: boolean;
  canReorder: boolean;
  minDate?: string;
  maxDate?: string;
}

export function resolveTaskInteraction(
  task: Task & { isSummary?: boolean },
  config: GanttInteractionConfig = {}
): ResolvedTaskInteraction {
  const resolve = (
    taskFlag: boolean | undefined,
    configFlag: boolean | undefined
  ): boolean => {
    if (taskFlag !== undefined) return taskFlag;
    if (task.readOnly !== undefined) return !task.readOnly;
    if (configFlag !== undefined) return configFlag;
    return !config.readOnly;
  };

  const canReorder =
    task.allowReorder ??
    (task.readOnly === true ? false : (config.allowReorder ?? false));

  const derived = task.isSummary === true;

  return {
    canMove: resolve(task.allowMove, config.allowMove),
    canResize:
      !derived &&
      resolve(task.allowResize, config.allowResize),
    canChangeProgress:
      !derived &&
      resolve(task.allowProgressChange, config.allowProgressChange),
    canCreateLink: resolve(task.allowLinkCreate, config.allowLinkCreate),
    canDeleteLink: resolve(task.allowLinkDelete, config.allowLinkDelete),
    canReorder,
    minDate: task.minDate ?? config.minDate,
    maxDate: task.maxDate ?? config.maxDate,
  };
}

export const isMilestone = (task: TaskTransformed): boolean =>
  !task.isSummary && task.barWidth <= 1 && dayjs(task.startDate).isSame(dayjs(task.endDate));

export const drawnWidth = (task: TaskTransformed, offsetWidth = 0): number =>
  Math.max(task.barWidth + offsetWidth, MIN_RESIZABLE_WIDTH);

export function canCreateTasks(
  config: GanttInteractionConfig = {}
): boolean {
  return config.allowTaskCreate ?? !config.readOnly;
}

interface TaskColorVars {
  '--gantt-bar-color'?: string;
  '--gantt-bar-color-hover'?: string;
  '--gantt-progress-color'?: string;
  '--gantt-bar-text-color'?: string;
}

export function resolveTaskColors(
  color: string | undefined,
  hasProgress: boolean
): TaskColorVars {
  const base = color?.trim();
  if (!base) return {};

  // oklab, because Chrome drops the hue of near-gray colors in oklch and paints them pink.
  const light = 'clamp(0, (l - 0.5637) * 1e6, 1)';
  // A darker shade of a dark color needs less chroma too, or it leaves sRGB and paints as the bar color.
  const chroma = `max(0.75, ${light})`;
  const bar = hasProgress ? `oklab(from ${base} max(l, ${light} * (0.63 + 0.3 * l)) a b)` : base;

  return {
    '--gantt-bar-color': bar,
    '--gantt-bar-color-hover': `color-mix(in srgb, ${bar} 86%, #000)`,
    '--gantt-progress-color': `oklab(from ${base} calc(l * 0.75 + ${light} * 0.45 * (1 - l)) calc(a * ${chroma}) calc(b * ${chroma}))`,
    '--gantt-bar-text-color': `oklab(from ${base} calc(1 - ${light}) 0 0 / 1)`,
  };
}

/** A `Task` plus the layout the chart computed, as the click, select and detail callbacks receive it; output only, so edit `tasks` instead. See https://gantt.jaeungkim.com/docs/ref/task */
export interface TaskTransformed extends Task {
  /** Bar's left edge in px from the timeline's start; `0` while the timeline has no cells or the task has no dates. */
  barLeft: number;
  /** Bar width in px, at least `1`; `0` while the timeline has no cells or the task has no dates. */
  barWidth: number;
  /** Nesting level, `0` at the root: from the `parentId` chain with `hierarchy` on, from the `sequence` path otherwise. */
  depth: number;
  /** 1-based row number, shared by tasks packed onto one row; in the copy `onDetailChange` and `renderDetail` receive, it equals `originalOrder`. */
  order: number;
  /** 1-based position in `sequence` order, before lanes or collapsed parents change the rows. */
  originalOrder: number;
  /** Whether the task has children while `hierarchy` is on; its dates roll up, so resize and progress editing are off and a move takes the subtree along. */
  isSummary?: boolean;
}

export interface RenderedDependency extends TaskDependency {
  sourceId: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  d: string;
}
