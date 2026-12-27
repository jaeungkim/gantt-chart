import { RefObject, useCallback, useLayoutEffect, useMemo, useRef } from "react";
import { GanttBottomRowCell, GanttGeometry, GanttScaleKey } from "shared/types";
import { TaskTransformed } from "shared/task";
import dayjs from "core/dates";
import { rollUpTasks } from "core/tree";
import {
  calculateDateOffsetPx,
  dateAtOffsetPx,
  findDateRangeFromTasks,
} from "features/timeline/utils/geometry";
import { fitScale, growthMarginPx } from "features/timeline/utils/viewport";
import { GanttScrollApi, GanttScrollOptions, GanttZoomAnchor } from "features/timeline/types";
import { GANTT_SCALE_CONFIG, HEADER_HEIGHT } from "shared/constants";
import { useGanttStoreApi } from "shared/context";
import { useLatestRef } from "shared/hooks/useLatestRef";

interface UseGanttScrollApiParams {
  scrollRef: RefObject<HTMLDivElement | null>;
  bottomRowCells: GanttBottomRowCell[];
  transformedTasks: TaskTransformed[];
  hierarchy: boolean;
  selectedScale: GanttScaleKey;
  viewportInsetPx: number;
  growsLeft: boolean;
  zoomTo: (scale: GanttScaleKey, anchor: GanttZoomAnchor) => void;
  geometry: GanttGeometry;
}

type ScrollCall = (
  scroll: Pick<GanttScrollApi, "scrollToDate" | "scrollToTask">
) => void;

export function scrollBehavior(options?: GanttScrollOptions): ScrollBehavior {
  const reduceMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  return options?.smooth === false || reduceMotion ? "auto" : "smooth";
}

export function useGanttScrollApi({
  scrollRef,
  bottomRowCells,
  transformedTasks,
  hierarchy,
  selectedScale,
  viewportInsetPx,
  growsLeft,
  zoomTo,
  geometry,
}: UseGanttScrollApiParams): GanttScrollApi {
  const { rowHeight } = geometry;
  const storeApi = useGanttStoreApi();

  const behaviorTo = useCallback(
    (el: HTMLElement, left: number, options?: GanttScrollOptions) =>
      // Ticks added on the left move scrollLeft, and that stops an animation that starts or ends near them.
      growsLeft && Math.min(el.scrollLeft, left) <= growthMarginPx(el.clientWidth - viewportInsetPx)
        ? "auto"
        : scrollBehavior(options),
    [growsLeft, viewportInsetPx]
  );

  const scrollToDateNow = useCallback(
    (date: string | Date, options?: GanttScrollOptions) => {
      const el = scrollRef.current;
      const px = calculateDateOffsetPx(dayjs(date), bottomRowCells, selectedScale);
      if (!el || px === null) return;

      const viewportPx = el.clientWidth - viewportInsetPx;
      const left = Math.max(0, options?.align === "start" ? px : px - viewportPx / 2);

      el.scrollTo?.({ left, behavior: behaviorTo(el, left, options) });
    },
    [scrollRef, bottomRowCells, selectedScale, viewportInsetPx, behaviorTo]
  );

  const scrollToTaskNow = useCallback(
    (taskId: string, options?: GanttScrollOptions) => {
      const task = transformedTasks.find((candidate) => candidate.id === taskId);
      if (!task) return;

      const el = scrollRef.current;
      if (!el) return;

      const rowTop = (task.order - 1) * rowHeight;
      const visibleHeight = el.clientHeight - HEADER_HEIGHT;
      const outOfView =
        rowTop < el.scrollTop ||
        rowTop + rowHeight > el.scrollTop + visibleHeight;

      const viewportPx = el.clientWidth - viewportInsetPx;
      const left = task.barWidth
        ? Math.max(
            0,
            options?.align === "start"
              ? task.barLeft
              : task.barLeft + (task.barWidth - viewportPx) / 2
          )
        : el.scrollLeft;

      el.scrollTo?.({
        top: outOfView
          ? Math.max(0, rowTop - visibleHeight / 2 + rowHeight / 2)
          : el.scrollTop,
        left,
        behavior: behaviorTo(el, left, options),
      });
    },
    [transformedTasks, scrollRef, viewportInsetPx, rowHeight, behaviorTo]
  );

  const scrollNow = useMemo(
    () => ({ scrollToDate: scrollToDateNow, scrollToTask: scrollToTaskNow }),
    [scrollToDateNow, scrollToTaskNow]
  );

  const renderedRef = useLatestRef({ selectedScale, bottomRowCells, scrollNow });

  const isCurrent = useCallback(() => {
    const state = storeApi.getState();
    return (
      state.selectedScale === renderedRef.current.selectedScale &&
      state.bottomRowCells === renderedRef.current.bottomRowCells
    );
  }, [storeApi, renderedRef]);

  const callsRef = useRef<ScrollCall[]>([]);

  const request = useCallback(
    (call: ScrollCall) => {
      if (isCurrent()) call(renderedRef.current.scrollNow);
      // Chrome adds one more frame of a running glide to a jump, so ask again after that frame.
      if (growsLeft) requestAnimationFrame(() => call(renderedRef.current.scrollNow));
      if (callsRef.current.push(call) > 1) return;

      queueMicrotask(() => {
        if (isCurrent()) callsRef.current = [];
      });
    },
    [isCurrent, renderedRef, growsLeft]
  );

  useLayoutEffect(() => {
    const calls = callsRef.current;
    if (!calls.length || !isCurrent()) return;

    callsRef.current = [];
    calls.forEach((call) => call(scrollNow));
  }, [isCurrent, scrollNow]);

  const scrollToDate = useCallback(
    (date: string | Date, options?: GanttScrollOptions) =>
      request((scroll) => scroll.scrollToDate(date, options)),
    [request]
  );

  const scrollToToday = useCallback(
    (options?: GanttScrollOptions) => scrollToDate(new Date(), options),
    [scrollToDate]
  );

  const scrollToTask = useCallback(
    (taskId: string, options?: GanttScrollOptions) =>
      request((scroll) => scroll.scrollToTask(taskId, options)),
    [request]
  );

  const setScale = useCallback(
    (scale: GanttScaleKey) => {
      if (!Object.prototype.hasOwnProperty.call(GANTT_SCALE_CONFIG, scale)) return;

      const el = scrollRef.current;
      const viewportX = el
        ? Math.max(0, el.clientWidth - viewportInsetPx) / 2
        : 0;
      const date = el
        ? dateAtOffsetPx(el.scrollLeft + viewportX, bottomRowCells, selectedScale)
        : null;

      if (!date) {
        storeApi.getState().setSelectedScale(scale);
        return;
      }
      zoomTo(scale, { date, viewportX });
    },
    [
      scrollRef,
      viewportInsetPx,
      bottomRowCells,
      selectedScale,
      storeApi,
      zoomTo,
    ]
  );

  const zoomToFit = useCallback(() => {
    const el = scrollRef.current;
    if (!el?.clientWidth) return;

    // From the store, because an app's effect for new tasks runs before the chart has drawn them.
    const { rawTasks } = storeApi.getState();
    const { minDate, maxDate } = findDateRangeFromTasks(hierarchy ? rollUpTasks(rawTasks) : rawTasks);
    if (!minDate.isValid() || !maxDate.isValid()) return;

    // zoomTo also drops the anchor that a setScale in the same tick left behind.
    zoomTo(fitScale(maxDate.diff(minDate), el.clientWidth - viewportInsetPx), {
      date: minDate,
      viewportX: 0,
    });
    // Again once the ticks are drawn, because new tasks or the opening position can move the view after the zoom.
    scrollToDate(minDate.toDate(), { smooth: false, align: "start" });
  }, [hierarchy, storeApi, scrollRef, viewportInsetPx, zoomTo, scrollToDate]);

  return useMemo(
    () => ({
      scrollToDate,
      scrollToToday,
      scrollToTask,
      setScale,
      zoomToFit,
      getScrollElement: () => scrollRef.current,
    }),
    [scrollToDate, scrollToToday, scrollToTask, setScale, zoomToFit, scrollRef]
  );
}
