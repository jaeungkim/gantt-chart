import {
  HOVER_CARD_DELAY_MS,
  LINK_HANDLE_REACH,
  MIN_LABEL_INSIDE_WIDTH,
} from "shared/constants";
import { resizeEdgeAt, useGanttBarDrag } from "features/bars/hooks/useGanttBarDrag";
import { useGanttLinkDrag } from "features/dependencies/hooks/useGanttLinkDrag";
import { GanttDependencyChange } from "features/dependencies/types";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useGanttStore, useGanttStoreApi } from "shared/context";
import { GanttBarOptions, GanttGeometry, LinkAnchor } from "shared/types";
import {
  drawnWidth,
  GanttInteractionConfig,
  normalizeProgress,
  isMilestone,
  resolveTaskColors,
  resolveTaskInteraction,
  TaskTransformed,
} from "shared/task";
import type { WorkingCalendar } from "core/calendar";
import GanttHoverCard from "./GanttHoverCard";

interface GanttBarProps {
  currentTask: TaskTransformed;
  options: GanttBarOptions;
  interaction?: GanttInteractionConfig;
  calendar?: WorkingCalendar;
  autoScrollOnDrag: boolean;
  onDependencyCreate?: (change: GanttDependencyChange) => boolean | void;
  geometry: GanttGeometry;
  gapBefore: number;
  gapAfter: number;
}

export default function GanttBar({
  currentTask,
  options,
  interaction,
  calendar,
  autoScrollOnDrag,
  onDependencyCreate,
  geometry,
  gapBefore,
  gapAfter,
}: GanttBarProps) {
  const {
    onTasksChange,
    onTaskActivate,
    onTaskDoubleClick,
    showTooltip = true,
    tooltip,
  } = options;

  const { onPointerDown, consumeDragClick, canResize } = useGanttBarDrag(
    currentTask,
    { onTasksChange, autoScroll: autoScrollOnDrag },
    interaction,
    calendar
  );
  const { canMove, canCreateLink } = resolveTaskInteraction(currentTask, interaction);
  const [atResizeEdge, setAtResizeEdge] = useState(false);
  const [hovered, setHovered] = useState(false);
  const pointerXRef = useRef(0);

  const storeApi = useGanttStoreApi();
  const hoverCardTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const taskId = currentTask.id;
    return () => {
      clearTimeout(hoverCardTimer.current);
      if (storeApi.getState().hoveredTaskId === taskId) {
        storeApi.setState({ hoveredTaskId: null });
      }
    };
  }, [currentTask.id, storeApi]);

  const { startLink } = useGanttLinkDrag({
    task: currentTask,
    interaction,
    onTasksChange,
    onDependencyCreate,
    geometry,
  });

  const linkRoleClass = useGanttStore((store) => {
    const draft = store.linkDraft;
    if (!draft) return "";
    if (draft.hoverTaskId === currentTask.id) {
      return draft.rejection ? " link-invalid" : " link-valid";
    }
    if (draft.fromTaskId === currentTask.id) return " link-source";
    return "";
  });

  const linkHandles =
    canCreateLink &&
    (["start", "end"] as LinkAnchor[]).map((anchor) => (
      <span
        key={anchor}
        className={`gantt-link-handle ${anchor}${
          (anchor === "start" ? gapBefore : gapAfter) < LINK_HANDLE_REACH ? " crowded" : ""
        }`}
        onPointerDown={startLink(anchor)}
        onClick={(e) => e.stopPropagation()}
      />
    ));

  const liveOffset = useGanttStore((store) => store.dragOffsets[currentTask.id]);
  const dragMode = useGanttStore((store) =>
    store.barDrag?.task.id === currentTask.id ? store.barDrag.mode : null
  );
  const isDragging = dragMode !== null;
  const isSelected = useGanttStore(
    (store) => store.selectedTaskId === currentTask.id
  );
  const isHovered = useGanttStore((store) => store.hoveredTaskId === currentTask.id);
  const linking = useGanttStore((store) => store.linkDraft !== null);

  const finalLeft = currentTask.barLeft + (liveOffset?.offsetX ?? 0);
  const finalWidth = drawnWidth(currentTask, liveOffset?.offsetWidth);
  const labelOutside = finalWidth < MIN_LABEL_INSIDE_WIDTH;

  const milestone = isMilestone(currentTask);
  const progress = milestone ? null : normalizeProgress(currentTask.progress);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    pointerXRef.current = e.clientX;
    setAtResizeEdge(
      resizeEdgeAt(e.currentTarget.getBoundingClientRect(), e.clientX, "mouse") !== null
    );
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (consumeDragClick()) return;
    clearTimeout(hoverCardTimer.current);
    setHovered(false);
    onTaskActivate?.(currentTask, e);
  };

  const barCursor = (() => {
    if (dragMode === "bar") return "grabbing";
    if (dragMode || (atResizeEdge && canResize)) return "ew-resize";
    return canMove ? "grab" : "default";
  })();

  const showHoverCard = showTooltip && hovered && !linking && !isDragging;

  useEffect(() => {
    if (!hovered) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHovered(false);
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [hovered]);

  const height = currentTask.isSummary ? geometry.summaryBarHeight : geometry.barHeight;
  const barStyle = {
    left: finalLeft,
    width: finalWidth,
    height,
    cursor: barCursor,
    "--gantt-bar-height": `${height}px`,
    "--gantt-label-room":
      liveOffset || gapAfter === Infinity
        ? undefined
        : `${gapAfter < LINK_HANDLE_REACH ? 0 : gapAfter}px`,
    ...resolveTaskColors(currentTask.color, progress !== null),
  } as CSSProperties;

  return (
    <div
      data-task-id={currentTask.id}
      className={`gantt-task-bar${isDragging ? " dragging" : ""}${
        isHovered ? " hovered" : ""
      }${labelOutside ? " compact" : ""}${
        currentTask.isSummary ? " summary" : ""
      }${milestone ? " gantt-milestone" : ""}${canResize ? "" : " no-resize"}${linkRoleClass}${
        isSelected ? " selected" : ""
      }${currentTask.className ? ` ${currentTask.className}` : ""}`}
      onPointerDown={onPointerDown}
      onClick={handleClick}
      onDoubleClick={(e) => onTaskDoubleClick?.(currentTask, e)}
      onMouseMove={handleMouseMove}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        storeApi.setState({ hoveredTaskId: currentTask.id });
        pointerXRef.current = e.clientX;
        clearTimeout(hoverCardTimer.current);
        hoverCardTimer.current = setTimeout(
          () => setHovered(true),
          HOVER_CARD_DELAY_MS
        );
      }}
      onPointerLeave={() => {
        storeApi.setState({ hoveredTaskId: null });
        setAtResizeEdge(false);
        clearTimeout(hoverCardTimer.current);
        setHovered(false);
      }}
      style={barStyle}
    >
      {progress !== null && (
        <div
          className="gantt-progress-fill"
          style={{ width: `${progress}%` }}
        />
      )}

      <span
        className={`gantt-task-name${labelOutside ? " outside" : ""}`}
      >
        {currentTask.name}
      </span>

      {linkHandles}

      {showHoverCard && (
        <GanttHoverCard task={currentTask} formatDate={tooltip} pointerXRef={pointerXRef} />
      )}
    </div>
  );
}
