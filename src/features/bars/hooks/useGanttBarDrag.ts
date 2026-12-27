import {
  EDGE_THRESHOLD,
  GANTT_SCALE_CONFIG,
  MIN_RESIZABLE_WIDTH,
  MIN_TOUCH_RESIZABLE_WIDTH,
  TOUCH_EDGE_THRESHOLD,
} from "shared/constants";
import { Dayjs } from "dayjs";
import { useEffect, useRef } from "react";
import { useGanttStore, useGanttStoreApi } from "shared/context";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { GanttDragMode, GanttDragOffset } from "shared/types";
import {
  GanttInteractionConfig,
  isMilestone,
  resolveTaskInteraction,
  Task,
  TaskTransformed,
} from "shared/task";
import dayjs from "core/dates";
import type { WorkingCalendar } from "core/calendar";
import { armPointerGesture, suppressTouchScroll } from "shared/utils/pointerGesture";
import {
  clampDragDates,
  clampMoveDelta,
  collectMoveMembers,
  originShiftPx,
  pxBetweenDates,
  shiftByDragSteps,
  timelineRange,
  toDragBounds,
} from "features/timeline/utils/geometry";
import { collectSubtreeIds } from "core/tree";
import { edgeScrollVelocity, timelineEdges } from "features/timeline/utils/viewport";
import { scrollBehavior } from "features/timeline/hooks/useGanttScrollApi";

interface GanttBarDragOptions {
  onTasksChange?: (updatedTasks: Task[]) => void;
  autoScroll?: boolean;
}

export function resizeEdgeAt(
  rect: DOMRect,
  clientX: number,
  pointerType: string
): "left" | "right" | null {
  const touch = pointerType !== "mouse";
  const edge = touch ? TOUCH_EDGE_THRESHOLD : EDGE_THRESHOLD;
  const minWidth = touch ? MIN_TOUCH_RESIZABLE_WIDTH : MIN_RESIZABLE_WIDTH;
  if (rect.width < minWidth) return null;

  const relativeX = clientX - rect.left;
  if (relativeX <= edge) return "left";
  if (relativeX >= rect.width - edge) return "right";
  return null;
}

export function useGanttBarDrag(
  task: TaskTransformed,
  options: GanttBarDragOptions,
  interaction?: GanttInteractionConfig,
  calendar?: WorkingCalendar
) {
  const storeApi = useGanttStoreApi();
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const pendingGestureRef = useRef<(() => void) | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const optionsRef = useLatestRef(options);
  const selectedScale = useGanttStore((s) => s.selectedScale);

  useEffect(
    () => () => {
      pendingGestureRef.current?.();
      cleanupRef.current?.();
    },
    [selectedScale]
  );

  const { basePxPerDragStep } = GANTT_SCALE_CONFIG[selectedScale];

  const { canMove, minDate, maxDate, ...rights } = resolveTaskInteraction(
    task,
    interaction
  );
  const canResize = rights.canResize && !isMilestone(task);

  const detectDragMode = (
    e: React.PointerEvent<HTMLDivElement>
  ): GanttDragMode | null => {
    const edge = canResize
      ? resizeEdgeAt(e.currentTarget.getBoundingClientRect(), e.clientX, e.pointerType)
      : null;
    return edge ?? (canMove ? "bar" : null);
  };

  const onPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (draggingRef.current) return;
    movedRef.current = false;
    pendingGestureRef.current?.();
    pendingGestureRef.current = null;

    const mode = detectDragMode(e);
    if (!mode) return;

    const element = e.currentTarget;
    const { pointerId, pointerType } = e;

    pendingGestureRef.current = armPointerGesture(
      { pointerType, pointerId, clientX: e.clientX, clientY: e.clientY },
      (clientX) => {
        pendingGestureRef.current = null;
        startDrag(mode, pointerId, pointerType, clientX, element);
      }
    );
  };

  const startDrag = (
    mode: GanttDragMode,
    pointerId: number,
    pointerType: string,
    initialClientX: number,
    element: HTMLDivElement
  ) => {
    const scrollEl = element.closest<HTMLElement>(
      ".gantt-scroll-container"
    );

    const rawTasks = storeApi.getState().rawTasks;
    const taskIds = task.isSummary
      ? collectSubtreeIds(rawTasks, task.id)
      : [task.id];
    const movingIds = new Set(taskIds);

    const bounds = toDragBounds(minDate, maxDate);
    const boundedMembers = collectMoveMembers(rawTasks, movingIds, task, interaction);

    draggingRef.current = true;
    const taskStart = dayjs(task.startDate);
    const taskEnd = dayjs(task.endDate);
    const initialCells = storeApi.getState().bottomRowCells;
    const initialScrollLeft = scrollEl?.scrollLeft ?? 0;
    const drawn = timelineRange(initialCells, selectedScale);
    const initialStartDate =
      drawn &&
      (!taskStart.isValid() || (mode === "left" && !taskStart.isAfter(drawn.start)))
        ? drawn.start
        : taskStart;
    const initialEndDate =
      drawn &&
      (!taskEnd.isValid() || (mode === "right" && !taskEnd.isBefore(drawn.end)))
        ? drawn.end
        : taskEnd;
    let dragSteps = 0;
    let lastClientX = initialClientX;
    let autoScrollPx = 0;
    let newStartDate = initialStartDate;
    let newEndDate = initialEndDate;

    storeApi.setState({ barDrag: { task, mode } });
    try {
      element.setPointerCapture(pointerId);
    } catch {}

    const releaseTouchScroll =
      pointerType === "mouse" ? null : suppressTouchScroll();

    const applyMove = () => {
      const pointerPx = lastClientX - initialClientX;
      if (!movedRef.current && Math.abs(pointerPx) < basePxPerDragStep / 2) return;

      const scrolledPx =
        (scrollEl?.scrollLeft ?? 0) -
        initialScrollLeft -
        originShiftPx(initialCells, storeApi.getState().bottomRowCells, selectedScale);
      const rawSteps = Math.round((pointerPx + scrolledPx) / basePxPerDragStep);

      const maxShrinkSteps = Math.max(
        0,
        Math.floor((task.barWidth - basePxPerDragStep) / basePxPerDragStep)
      );
      let steps = rawSteps;
      if (mode === "left") steps = Math.min(rawSteps, maxShrinkSteps);
      if (mode === "right") steps = Math.max(rawSteps, -maxShrinkSteps);
      if (mode === "left" && initialStartDate !== taskStart) steps = Math.max(steps, 0);
      if (mode === "right" && initialEndDate !== taskEnd) steps = Math.min(steps, 0);

      if (steps === dragSteps) return;
      dragSteps = steps;
      movedRef.current = true;

      if (steps === 0) {
        storeApi.getState().clearDragOffsets(taskIds);
        return;
      }

      const shift = (date: Dayjs) => shiftByDragSteps(date, steps, selectedScale);
      newStartDate = mode === "right" ? initialStartDate : shift(initialStartDate);
      newEndDate = mode === "left" ? initialEndDate : shift(initialEndDate);

      if (calendar?.skipsNonWorkingDays) {
        const anchor =
          mode === "right" ? newEndDate.subtract(1, "millisecond") : newStartDate;
        const snapped = dayjs(calendar.snapForward(anchor.toDate()));

        if (mode !== "left") newEndDate = newEndDate.add(snapped.diff(anchor), "millisecond");
        if (mode === "bar" || (mode === "left" && snapped.isBefore(newEndDate))) {
          newStartDate = snapped;
        }
        if (steps < 0 && newStartDate.isAfter(initialStartDate)) newStartDate = initialStartDate;
        if (steps < 0 && newEndDate.isAfter(initialEndDate)) newEndDate = initialEndDate;
      }

      if (mode === "bar") {
        const deltaMs = clampMoveDelta(boundedMembers, newStartDate.diff(initialStartDate));
        newStartDate = initialStartDate.add(deltaMs, "millisecond");
        newEndDate = initialEndDate.add(deltaMs, "millisecond");
      } else if (bounds) {
        ({ startDate: newStartDate, endDate: newEndDate } = clampDragDates(
          mode,
          newStartDate,
          newEndDate,
          bounds,
          selectedScale
        ));
      }

      const offsetX = pxBetweenDates(initialStartDate, newStartDate, selectedScale);
      const offsetWidth =
        pxBetweenDates(initialEndDate, newEndDate, selectedScale) - offsetX;

      const offsets: Record<string, GanttDragOffset> = {};
      for (const id of taskIds) {
        offsets[id] =
          id === task.id
            ? {
                offsetX,
                offsetWidth,
                offsetStartDate: newStartDate,
                offsetEndDate: newEndDate,
              }
            : { offsetX, offsetWidth: 0 };
      }

      storeApi.getState().setDragOffsets(offsets);
    };

    let autoScrollFrame: number | null = null;
    let velocity = 0;

    const stopAutoScroll = () => {
      if (autoScrollFrame !== null) cancelAnimationFrame(autoScrollFrame);
      autoScrollFrame = null;
      velocity = 0;
    };

    const undoAutoScroll = () => {
      if (!scrollEl || !autoScrollPx) return;

      scrollEl.scrollBy({ left: -autoScrollPx, behavior: scrollBehavior() });
      autoScrollPx = 0;
    };

    const runAutoScroll = () => {
      autoScrollFrame = null;
      if (!scrollEl || velocity === 0) return;

      const before = scrollEl.scrollLeft;
      scrollEl.scrollLeft = before + velocity;
      const moved = scrollEl.scrollLeft - before;

      if (moved !== 0) {
        autoScrollPx += moved;
        applyMove();
      }

      autoScrollFrame = requestAnimationFrame(runAutoScroll);
    };

    const updateAutoScroll = (clientX: number) => {
      if (optionsRef.current.autoScroll === false || !scrollEl) return;

      const { left, right } = timelineEdges(scrollEl);
      velocity = edgeScrollVelocity(clientX, left, right);
      // A bar grabbed near an edge and pulled away from it must not scroll back toward it.
      if (velocity * (clientX - initialClientX) <= 0) velocity = 0;

      if (velocity === 0) {
        stopAutoScroll();
      } else if (autoScrollFrame === null) {
        autoScrollFrame = requestAnimationFrame(runAutoScroll);
      }
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;

      lastClientX = moveEvent.clientX;
      applyMove();
      if (movedRef.current) updateAutoScroll(moveEvent.clientX);
    };

    const detachListeners = () => {
      stopAutoScroll();
      scrollEl?.removeEventListener("scroll", applyMove);
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerCancel);
      document.removeEventListener("keydown", handleKeyDown, true);
      releaseTouchScroll?.();
      cleanupRef.current = null;
    };

    const endDrag = () => {
      undoAutoScroll();
      draggingRef.current = false;
      storeApi.setState({ barDrag: null });
      storeApi.getState().clearDragOffsets(taskIds);
    };

    const cancelDrag = () => {
      movedRef.current = true;
      detachListeners();
      endDrag();
    };

    const handlePointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId === pointerId) cancelDrag();
    };

    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      cancelDrag();
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointerId) return;

      detachListeners();

      const unchanged =
        newStartDate.isSame(initialStartDate) && newEndDate.isSame(initialEndDate);
      if (dragSteps === 0 || unchanged) {
        endDrag();
        return;
      }

      const deltaMs = newStartDate.diff(initialStartDate);
      const shiftDate = (date: string) =>
        dayjs(date).isValid()
          ? dayjs(date).add(deltaMs, "millisecond").toISOString()
          : date;

      draggingRef.current = false;
      storeApi.setState({ barDrag: null });

      const draggedTasks = storeApi.getState().rawTasks.map((t) => {
        if (!movingIds.has(t.id)) return t;

        switch (mode) {
          case "bar":
            return {
              ...t,
              startDate: shiftDate(t.startDate),
              endDate: shiftDate(t.endDate),
            };

          case "left":
            return {
              ...t,
              startDate: newStartDate.toISOString(),
            };

          case "right":
            return {
              ...t,
              endDate: newEndDate.toISOString(),
            };
        }
      });

      storeApi.setState({ rawTasks: draggedTasks });
      optionsRef.current.onTasksChange?.(draggedTasks);
    };

    cleanupRef.current = cancelDrag;
    scrollEl?.addEventListener("scroll", applyMove, { passive: true });
    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerCancel);
    document.addEventListener("keydown", handleKeyDown, true);
  };

  const consumeDragClick = (): boolean => {
    if (!movedRef.current) return false;
    movedRef.current = false;
    return true;
  };

  return {
    canResize,
    onPointerDown,
    consumeDragClick,
  };
}
