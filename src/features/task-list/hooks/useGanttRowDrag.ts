import { RefObject, useEffect, useRef } from "react";
import { buildTaskOrder, GanttDropMode, moveForDrop } from "core/reorder";
import { GanttTaskMoveApi } from "features/task-list/types";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { edgeScrollVelocity, timelineEdges } from "features/timeline/utils/viewport";
import { DRAG_SLOP, HEADER_HEIGHT } from "shared/constants";
import { useGanttStore, useGanttStoreApi } from "shared/context";
import { GanttReorderDraft } from "shared/store";
import { GanttRow } from "features/rows/utils/rows";
import { armPointerGesture, suppressTouchScroll, TOUCH_SLOP_PX } from "shared/utils/pointerGesture";

interface UseGanttRowDragParams {
  rows: GanttRow[];
  rowHeight: number;
  bodyRef: RefObject<HTMLDivElement | null>;
  hierarchy: boolean;
  move: GanttTaskMoveApi;
}

const EDGE_BAND = 0.25;

export function useGanttRowDrag({
  rows,
  rowHeight,
  bodyRef,
  hierarchy,
  move,
}: UseGanttRowDragParams) {
  const storeApi = useGanttStoreApi();
  const draft = useGanttStore((store) => store.reorderDraft);
  const latestRef = useLatestRef({ rows, rowHeight, move });
  const pendingRef = useRef<(() => void) | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const reorderedRef = useRef(false);

  useEffect(
    () => () => {
      pendingRef.current?.();
      cleanupRef.current?.();
    },
    []
  );

  const startDrag = (
    taskId: string,
    pointerId: number,
    pointerType: string,
    grip: Element,
    startClientY: number
  ) => {
    // The grip too, because its touches stop reaching the document once its row scrolls out of the DOM.
    const touchScrollReleases =
      pointerType === "mouse"
        ? []
        : [document, grip].map((target) => suppressTouchScroll(target));
    const slop = pointerType === "mouse" ? DRAG_SLOP : TOUCH_SLOP_PX;
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "grabbing";

    const scrollEl = bodyRef.current?.closest<HTMLElement>(
      ".gantt-scroll-container"
    );
    const view = () => {
      if (!scrollEl) return { top: -Infinity, bottom: Infinity };
      const { top } = scrollEl.getBoundingClientRect();
      return { top: top + HEADER_HEIGHT, bottom: top + scrollEl.clientHeight };
    };

    const resolveDrop = (clientY: number): GanttReorderDraft | null => {
      const body = bodyRef.current;
      const inView = view();
      if (!body || clientY < inView.top || clientY >= inView.bottom) return null;

      const { rows, rowHeight, move } = latestRef.current;
      const { top } = body.getBoundingClientRect();
      const position = (clientY - top) / rowHeight;
      // The blank space below the rows is the end of the top level.
      if (rows.length && position >= rows.length) {
        const toEnd = { taskId, toParentId: null, toIndex: Infinity };
        return {
          taskId,
          rowIndex: rows.length - 1,
          mode: "after",
          depth: 0,
          move: toEnd,
          rejection: move.validate(toEnd),
        };
      }

      let rowIndex = Math.floor(position);
      const row = rows[rowIndex];
      const target = row?.tasks[0];
      if (!row || !target || row.tasks.length > 1) return null;

      const offset = position - rowIndex;
      const mode = ((): GanttDropMode => {
        if (!hierarchy) return offset < 0.5 ? "before" : "after";
        if (offset < EDGE_BAND) return "before";
        if (offset > 1 - EDGE_BAND) return "after";
        return "child";
      })();
      const candidate = moveForDrop(
        buildTaskOrder(storeApi.getState().rawTasks, hierarchy),
        taskId,
        target.id,
        mode
      );

      // "After" an open parent lands below its children, so the line goes there too, as far as the view shows.
      if (mode === "after") {
        while (
          (rows[rowIndex + 1]?.depth ?? 0) > row.depth &&
          top + (rowIndex + 2) * rowHeight <= inView.bottom
        ) {
          rowIndex++;
        }
      }

      return {
        taskId,
        rowIndex,
        mode,
        depth: mode === "child" ? row.depth + 1 : row.depth,
        move: candidate,
        rejection: target.id === taskId ? "no-op" : move.validate(candidate),
      };
    };

    let lastClientY: number | null = null;

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      lastClientY = moveEvent.clientY;
      storeApi.setState({ reorderDraft: resolveDrop(moveEvent.clientY) });
    };

    let seenTop: number | undefined;
    let frame = 0;

    // Checks every frame, because the pointer can rest while the edge, a wheel or the page moves the rows.
    const followScroll = () => {
      frame = requestAnimationFrame(followScroll);
      if (!scrollEl || lastClientY === null) return;

      const { top, bottom } = timelineEdges(scrollEl);
      const velocity = edgeScrollVelocity(lastClientY, top + HEADER_HEIGHT, bottom);
      const travelled = lastClientY - startClientY;
      if (Math.abs(travelled) > slop && velocity * travelled > 0) {
        scrollEl.scrollTop += velocity;
      }

      const bodyTop = bodyRef.current?.getBoundingClientRect().top;
      if (bodyTop === seenTop) return;

      seenTop = bodyTop;
      storeApi.setState({ reorderDraft: resolveDrop(lastClientY) });
    };

    const cancelDrag = () => {
      cancelAnimationFrame(frame);
      touchScrollReleases.forEach((release) => release());
      document.body.style.cursor = previousCursor;
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("pointerup", handlePointerUp);
      document.removeEventListener("pointercancel", handlePointerCancel);
      document.removeEventListener("keydown", handleKeyDown, true);
      cleanupRef.current = null;
      storeApi.setState({ reorderDraft: null });
    };

    const handlePointerCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== pointerId) return;
      cancelDrag();
    };

    function handleKeyDown(keyEvent: KeyboardEvent) {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      cancelDrag();
    }

    function handlePointerUp(upEvent: PointerEvent) {
      if (upEvent.pointerId !== pointerId) return;

      const dropped = lastClientY === null ? null : resolveDrop(lastClientY);
      cancelDrag();

      if (dropped?.move && !dropped.rejection) {
        reorderedRef.current = true;
        setTimeout(() => {
          reorderedRef.current = false;
        });
        latestRef.current.move.apply(dropped.move);
      }
    }

    cleanupRef.current = cancelDrag;
    storeApi.setState({ reorderDraft: resolveDrop(startClientY) });
    frame = requestAnimationFrame(followScroll);
    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("pointerup", handlePointerUp);
    document.addEventListener("pointercancel", handlePointerCancel);
    document.addEventListener("keydown", handleKeyDown, true);
  };

  const onGripPointerDown = (rowIndex: number, event: React.PointerEvent) => {
    if (!event.isPrimary || event.button !== 0) return;
    if (cleanupRef.current) return;
    pendingRef.current?.();
    pendingRef.current = null;

    const task = latestRef.current.rows[rowIndex]?.tasks[0];
    if (!task) return;

    const { pointerId, pointerType, currentTarget: grip } = event;
    try {
      grip.setPointerCapture(pointerId);
    } catch {}

    pendingRef.current = armPointerGesture(
      { pointerType, pointerId, clientX: event.clientX, clientY: event.clientY },
      (_, clientY) => {
        pendingRef.current = null;
        startDrag(task.id, pointerId, pointerType, grip, clientY);
      }
    );
  };

  const consumeDragClick = (): boolean => {
    if (!reorderedRef.current) return false;
    reorderedRef.current = false;
    return true;
  };

  return { onGripPointerDown, consumeDragClick, draft };
}
