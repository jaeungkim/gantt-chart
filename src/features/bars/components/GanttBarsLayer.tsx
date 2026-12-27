import type { VirtualItem } from "shared/virtual/window";
import GanttBar from "features/bars/components/GanttBar";
import { GanttDependencyChange } from "features/dependencies/types";
import { GanttBarOptions, GanttGeometry } from "shared/types";
import type { WorkingCalendar } from "core/calendar";
import { drawnWidth, GanttInteractionConfig, TaskTransformed } from "shared/task";
import { GanttRow } from "features/rows/utils/rows";
import { useShallow } from "zustand/shallow";
import { useGanttStore } from "shared/context";

interface GanttBarsLayerProps {
  rows: GanttRow[];
  virtualItems: VirtualItem[];
  isBarVisible: (barLeft: number, barWidth: number) => boolean;
  options: GanttBarOptions;
  interaction: GanttInteractionConfig;
  calendar?: WorkingCalendar;
  autoScrollOnDrag: boolean;
  onDependencyCreate?: (change: GanttDependencyChange) => boolean | void;
  geometry: GanttGeometry;
}

const gapBetween = (left?: TaskTransformed, right?: TaskTransformed) =>
  left && right ? right.barLeft - left.barLeft - drawnWidth(left) : Infinity;

export default function GanttBarsLayer({
  rows,
  virtualItems,
  isBarVisible,
  options,
  interaction,
  calendar,
  autoScrollOnDrag,
  onDependencyCreate,
  geometry,
}: GanttBarsLayerProps) {
  const draggedIds = useGanttStore(
    useShallow((store) => Object.keys(store.dragOffsets))
  );
  const held = useGanttStore((store) => store.barDrag?.task);

  const barWrap = (
    task: TaskTransformed,
    start: number,
    size: number,
    gapBefore = Infinity,
    gapAfter = Infinity
  ) => (
    <div
      key={task.id}
      className="gantt-bar-wrap"
      style={{
        height: `${size - 1}px`,
        transform: `translateY(${start}px)`,
      }}
    >
      <GanttBar
        currentTask={task}
        options={options}
        interaction={interaction}
        calendar={calendar}
        autoScrollOnDrag={autoScrollOnDrag}
        onDependencyCreate={onDependencyCreate}
        geometry={geometry}
        gapBefore={gapBefore}
        gapAfter={gapAfter}
      />
    </div>
  );

  const bars = virtualItems.flatMap((virtualRow) => {
    const row = rows[virtualRow.index];
    if (!row) return [];

    return row.tasks.map((task, i) =>
      task.barWidth > 0 &&
      (draggedIds.includes(task.id) || isBarVisible(task.barLeft, task.barWidth))
        ? barWrap(
            task,
            virtualRow.start,
            virtualRow.size,
            gapBetween(row.tasks[i - 1], task),
            gapBetween(task, row.tasks[i + 1])
          )
        : null
    );
  });

  const heldIndex = held ? held.order - 1 : -1;
  const heldTask = rows[heldIndex]?.tasks.find((task) => task.id === held?.id);
  const first = virtualItems[0]?.index ?? 0;
  const last = virtualItems[virtualItems.length - 1]?.index ?? -1;
  if (!heldTask || (heldIndex >= first && heldIndex <= last)) return bars;

  const heldBar = barWrap(heldTask, heldIndex * geometry.rowHeight, geometry.rowHeight);
  return heldIndex < first ? [heldBar, ...bars] : [...bars, heldBar];
}
