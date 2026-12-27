import { RefObject, useCallback, useLayoutEffect, useRef } from "react";
import dayjs from "core/dates";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { useGanttStoreApi } from "shared/context";
import { GanttBottomRowCell, GanttRangeExtension, GanttScaleKey, GanttVisibleRange } from "shared/types";
import { Task } from "shared/task";
import { OPENING_LEAD_PX } from "shared/constants";
import {
  calculateDateOffsetPx,
  computeTimelineData,
  findDateRangeFromTasks,
  originShiftPx,
} from "features/timeline/utils/geometry";
import { GanttZoomAnchor } from "features/timeline/types";

interface UseGanttTimelineSyncParams {
  rawTasks: Task[];
  selectedScale: GanttScaleKey;
  visibleRange: GanttVisibleRange | undefined;
  hierarchy: boolean;
  extension: GanttRangeExtension;
  scrollRef: RefObject<HTMLDivElement | null>;
  bottomRowCells: GanttBottomRowCell[];
  syncWindow: () => void;
  initialScrollTo?: "today" | string;
  viewportInsetPx: number;
  /** Start of the task the user last drew or added, so the chart does not scroll away from it to its opening position. */
  createdStartRef: RefObject<string | undefined>;
}

export function useGanttTimelineSync({
  rawTasks,
  selectedScale,
  visibleRange,
  hierarchy,
  extension,
  scrollRef,
  bottomRowCells,
  syncWindow,
  initialScrollTo,
  viewportInsetPx,
  createdStartRef,
}: UseGanttTimelineSyncParams): (
  scale: GanttScaleKey,
  anchor: GanttZoomAnchor
) => void {
  const scaleRef = useLatestRef(selectedScale);
  const cellsRef = useLatestRef(bottomRowCells);
  const syncWindowRef = useLatestRef(syncWindow);
  const openingRef = useLatestRef({ initialScrollTo, viewportInsetPx });

  const storeApi = useGanttStoreApi();

  const prevCellsRef = useRef<GanttBottomRowCell[]>([]);
  const prevScaleRef = useRef(selectedScale);
  const pendingScrollLeftRef = useRef<number | null>(null);
  const pendingAnchorRef = useRef<GanttZoomAnchor | null>(null);
  const openedRef = useRef<{ settled: boolean; hasTarget: boolean } | null>(null);
  const hasTarget = Boolean(initialScrollTo);

  useLayoutEffect(() => {
    const { bottomCells, transformedTasks } = computeTimelineData(
      rawTasks,
      selectedScale,
      visibleRange,
      hierarchy,
      extension
    );

    if (prevScaleRef.current !== selectedScale) {
      pendingScrollLeftRef.current = null;
    } else {
      const shift = originShiftPx(prevCellsRef.current, bottomCells, selectedScale);
      if (shift && scrollRef.current) {
        // Read before the timeline shrinks, because the browser then cuts scrollLeft to the new end.
        pendingScrollLeftRef.current =
          (pendingScrollLeftRef.current ?? scrollRef.current.scrollLeft) + shift;
      }
    }
    prevCellsRef.current = bottomCells;
    prevScaleRef.current = selectedScale;

    // Without dated tasks or two pinned ends, the range is a stand-in around today.
    const settled =
      Boolean(visibleRange?.start && visibleRange.end) ||
      transformedTasks.some((task) => task.barWidth > 0);
    const opened = openedRef.current;
    const opens = opened?.settled !== settled;
    if (bottomCells.length && (opens || (hasTarget && !opened.hasTarget))) {
      openedRef.current = { settled, hasTarget };
      if (!settled) createdStartRef.current = undefined;
      const createdStart = createdStartRef.current;
      const showsCreated =
        createdStart !== undefined &&
        transformedTasks.some((task) => dayjs(task.startDate).isSame(dayjs(createdStart)));
      if (!showsCreated) {
        const { initialScrollTo, viewportInsetPx } = openingRef.current;
        const target = dayjs(initialScrollTo === "today" ? undefined : initialScrollTo);
        if (initialScrollTo && calculateDateOffsetPx(target, bottomCells, selectedScale) !== null) {
          pendingAnchorRef.current = {
            date: target,
            viewportX: ((scrollRef.current?.clientWidth ?? 0) - viewportInsetPx) / 2,
          };
        } else if (opens) {
          pendingAnchorRef.current = {
            date: visibleRange?.start
              ? bottomCells[0].startDate
              : findDateRangeFromTasks(transformedTasks, Date.now()).minDate,
            viewportX: OPENING_LEAD_PX,
          };
        }
      }
    }

    storeApi.setState({ bottomRowCells: bottomCells, transformedTasks });
    storeApi.getState().clearAllDragOffsets();
  }, [rawTasks, selectedScale, visibleRange, hierarchy, extension, hasTarget, scrollRef, openingRef, createdStartRef, storeApi]);

  useLayoutEffect(() => {
    if (bottomRowCells !== prevCellsRef.current) return;
    const scrollEl = scrollRef.current;
    const anchor = pendingAnchorRef.current;

    if (anchor) {
      pendingAnchorRef.current = null;
      pendingScrollLeftRef.current = null;

      if (scrollEl && bottomRowCells.length) {
        const past = anchor.date.isBefore(bottomRowCells[0].startDate) ? 0 : scrollEl.scrollWidth;
        const px = calculateDateOffsetPx(anchor.date, bottomRowCells, scaleRef.current) ?? past;
        scrollEl.scrollLeft = Math.max(0, px - anchor.viewportX);
        syncWindowRef.current();
        return;
      }
    }

    const scrollLeft = pendingScrollLeftRef.current;
    if (scrollLeft === null) return;

    pendingScrollLeftRef.current = null;
    if (!scrollEl) return;
    scrollEl.scrollLeft = scrollLeft;
    syncWindowRef.current();
  }, [bottomRowCells, scrollRef, scaleRef, syncWindowRef]);

  return useCallback(
    (scale: GanttScaleKey, anchor: GanttZoomAnchor) => {
      if (scale === scaleRef.current) {
        if (storeApi.getState().selectedScale !== scale) {
          pendingAnchorRef.current = null;
          storeApi.getState().setSelectedScale(scale);
        }
        const scrollEl = scrollRef.current;
        const px = calculateDateOffsetPx(anchor.date, cellsRef.current, scale);
        if (scrollEl && px !== null) {
          scrollEl.scrollLeft = Math.max(0, px - anchor.viewportX);
        }
        return;
      }

      pendingAnchorRef.current = anchor;
      storeApi.getState().setSelectedScale(scale);
    },
    [storeApi, scrollRef, scaleRef, cellsRef]
  );
}
