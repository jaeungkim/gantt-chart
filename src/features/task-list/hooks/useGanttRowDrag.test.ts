import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sortTasksBySequence } from "core/reorder";
import { buildGanttRows } from "features/rows/utils/rows";
import { useGanttRowDrag } from "features/task-list/hooks/useGanttRowDrag";
import { TOUCH_LONG_PRESS_MS } from "shared/utils/pointerGesture";
import { useGanttTaskMove } from "features/task-list/hooks/useGanttTaskMove";
import { HEADER_HEIGHT, resolveGeometry } from "shared/constants";
import { GanttStoreContext } from "shared/context";
import { createGanttStore } from "shared/store";
import type { Task } from "shared/task";

const ROW = resolveGeometry().rowHeight;
const CLIENT_HEIGHT = 336;

type RowDrag = ReturnType<typeof useGanttRowDrag>;

function mountDrag(count: number, scrollTop: number) {
  const tasks: Task[] = Array.from({ length: count }, (_, i) => ({
    id: `t${i + 1}`,
    name: `Task ${i + 1}`,
    startDate: "2025-01-01",
    endDate: "2025-01-05",
    parentId: null,
    sequence: String(i + 1),
  }));
  const store = createGanttStore();
  store.setState({ rawTasks: tasks });

  const rows = buildGanttRows(
    tasks.map((task, i) => ({
      ...task,
      barLeft: 0,
      barWidth: 10,
      depth: 0,
      order: i + 1,
      originalOrder: i + 1,
    }))
  );

  const page = { chartTop: 0 };
  const container = {
    scrollTop,
    clientHeight: CLIENT_HEIGHT,
    querySelector: () => null,
    getBoundingClientRect: () => ({ top: page.chartTop, bottom: page.chartTop + CLIENT_HEIGHT }),
  };
  const body = {
    closest: () => container,
    getBoundingClientRect: () => ({
      top: page.chartTop + HEADER_HEIGHT - container.scrollTop,
    }),
  } as unknown as HTMLDivElement;

  const onTasksChange = vi.fn();
  let drag!: RowDrag;

  function Probe({ onReady }: { onReady: (api: RowDrag) => void }) {
    const move = useGanttTaskMove({
      hierarchy: true,
      interaction: { allowReorder: true },
      onTasksChange,
      onExpand: () => {},
    });
    onReady(
      useGanttRowDrag({
        rows,
        rowHeight: ROW,
        bodyRef: { current: body },
        hierarchy: true,
        move,
      })
    );
    return null;
  }

  renderToString(
    createElement(
      GanttStoreContext.Provider,
      { value: store },
      createElement(Probe, { onReady: (api) => (drag = api) })
    )
  );

  const doc = Object.assign(new EventTarget(), {
    body: { style: { cursor: "" } },
  });
  vi.stubGlobal("document", doc);
  let runFrame = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    runFrame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => (runFrame = () => {}));

  const pointer = (type: string, clientY: number) =>
    doc.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, clientY }));

  const rowTop = (index: number) =>
    page.chartTop + HEADER_HEIGHT - container.scrollTop + index * ROW;

  const grip = Object.assign(new EventTarget(), { setPointerCapture() {} });
  const press = (index: number, pointerType = "mouse") =>
    drag.onGripPointerDown(index, {
      isPrimary: true,
      button: 0,
      pointerId: 1,
      pointerType,
      clientX: 10,
      clientY: rowTop(index) + ROW / 2,
      currentTarget: grip,
    } as unknown as React.PointerEvent);

  return { drag, store, rows, page, container, frame: () => runFrame(), grip, press, pointer, rowTop, onTasksChange };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("row drop targets", () => {
  it("moves the row when released on a visible row", () => {
    const { press, pointer, rowTop, onTasksChange } = mountDrag(23, 0);

    press(0);
    pointer("pointermove", rowTop(5) + 2);
    pointer("pointerup", rowTop(5) + 2);

    expect(onTasksChange).toHaveBeenCalledTimes(1);
  });

  it("ignores rows rendered below the chart's bottom edge", () => {
    const { store, press, pointer, onTasksChange } = mountDrag(23, 0);

    press(0);
    pointer("pointermove", 530);
    expect(store.getState().reorderDraft).toBeNull();
    pointer("pointerup", 530);

    expect(onTasksChange).not.toHaveBeenCalled();
  });

  it("ignores rows scrolled under the sticky header", () => {
    const { store, press, pointer, onTasksChange } = mountDrag(30, 380);

    press(13);
    pointer("pointermove", 40);
    expect(store.getState().reorderDraft).toBeNull();
    pointer("pointerup", 40);

    expect(onTasksChange).not.toHaveBeenCalled();
  });

  it("does not revive the last draft when a page scroll hides the release point", () => {
    const { store, page, press, pointer, rowTop, onTasksChange } = mountDrag(
      23,
      0
    );
    const y = rowTop(5) + 2;

    press(0);
    pointer("pointermove", y);
    expect(store.getState().reorderDraft).not.toBeNull();
    page.chartTop = -300;
    pointer("pointerup", y);

    expect(onTasksChange).not.toHaveBeenCalled();
  });
});

describe("scrolling during a row drag", () => {
  it("scrolls while the pointer rests at the edge, and drops on the row that arrived there", () => {
    const { store, container, frame, press, pointer, onTasksChange } = mountDrag(60, 0);
    const y = CLIENT_HEIGHT - 5;

    press(0);
    pointer("pointermove", y);
    for (let i = 0; i < 100; i++) frame();

    const row = Math.floor((container.scrollTop + y - HEADER_HEIGHT) / ROW);
    expect(row).toBeGreaterThan(20);
    expect(store.getState().reorderDraft?.rowIndex).toBe(row);
    pointer("pointerup", y);
    expect(onTasksChange).toHaveBeenCalledTimes(1);

    const { scrollTop } = container;
    frame();
    expect(container.scrollTop).toBe(scrollTop);
  });

  it("stays still for a click that slips, or a pull away from the edge", () => {
    const { container, frame, press, pointer, rowTop } = mountDrag(60, 8 * ROW);
    const y = rowTop(8) + ROW / 2;

    press(8);
    pointer("pointermove", y - 2);
    for (let i = 0; i < 10; i++) frame();
    pointer("pointermove", y + 8);
    for (let i = 0; i < 10; i++) frame();

    expect(container.scrollTop).toBe(8 * ROW);
  });

  it("scrolls up from just under the header, once a finger has really moved", () => {
    vi.useFakeTimers();
    const { container, frame, press, pointer, rowTop } = mountDrag(60, 8 * ROW);
    const y = rowTop(8) + ROW / 2;

    press(8, "touch");
    vi.advanceTimersByTime(TOUCH_LONG_PRESS_MS);
    pointer("pointermove", y - 8);
    frame();
    expect(container.scrollTop).toBe(8 * ROW);

    pointer("pointermove", y - 12);
    frame();
    expect(container.scrollTop).toBeLessThan(8 * ROW);
  });

  it("holds a touch drag after the pressed row leaves the DOM", () => {
    vi.useFakeTimers();
    const { grip, press } = mountDrag(60, 0);
    const scrollsPage = (target: EventTarget) =>
      target.dispatchEvent(new Event("touchmove", { cancelable: true }));

    press(0, "touch");
    expect([grip, document].map(scrollsPage)).toEqual([true, true]);
    vi.advanceTimersByTime(TOUCH_LONG_PRESS_MS);
    expect([grip, document].map(scrollsPage)).toEqual([false, false]);
  });

  it("keeps the drop line under a still pointer when a wheel scrolls the rows", () => {
    const { store, container, frame, press, pointer, rowTop } = mountDrag(60, 0);

    press(0);
    pointer("pointermove", rowTop(3) + 2);
    container.scrollTop = 20 * ROW;
    frame();

    expect(store.getState().reorderDraft?.rowIndex).toBe(23);
  });
});

describe("a row drop after something changed mid-drag", () => {
  it("lands where the indicator is when a task arrived during the drag", () => {
    const { store, press, pointer, rowTop, onTasksChange } = mountDrag(8, 0);
    const y = rowTop(5) + 2;

    press(0);
    pointer("pointermove", y);
    const before = store.getState().rawTasks;
    store.setState({ rawTasks: [{ ...before[0], id: "new", sequence: "0" }, ...before] });
    pointer("pointerup", y);

    const ids = sortTasksBySequence(onTasksChange.mock.lastCall![0] as Task[]).map((t) => t.id);
    expect(ids).toEqual(["new", "t2", "t3", "t4", "t5", "t1", "t6", "t7", "t8"]);
  });

  it("drops nothing once every task is gone", () => {
    const { press, pointer, rows, rowTop, onTasksChange } = mountDrag(2, 0);
    const y = rowTop(1) + ROW - 2;

    press(0);
    pointer("pointermove", y);
    rows.length = 0;
    pointer("pointerup", y);

    expect(onTasksChange).not.toHaveBeenCalled();
  });
});

it("shows the row as picked up once a finger has held the grip", () => {
  vi.useFakeTimers();
  const { store, press } = mountDrag(8, 0);

  press(2, "touch");
  expect(store.getState().reorderDraft).toBeNull();
  vi.advanceTimersByTime(TOUCH_LONG_PRESS_MS);
  expect(store.getState().reorderDraft).toMatchObject({ taskId: "t3", rejection: "no-op" });
});

describe("the click that closes a row drag", () => {
  it("is consumed once after a reorder", () => {
    const { drag, press, pointer, rowTop } = mountDrag(23, 0);

    press(0);
    pointer("pointermove", rowTop(5) + 2);
    pointer("pointerup", rowTop(5) + 2);

    expect(drag.consumeDragClick()).toBe(true);
    expect(drag.consumeDragClick()).toBe(false);
  });

  it("stays a click when the press never moved", () => {
    const { drag, press, pointer, rowTop } = mountDrag(23, 0);

    press(0);
    pointer("pointerup", rowTop(0) + ROW / 2);

    expect(drag.consumeDragClick()).toBe(false);
  });

  it("expires when the reorder detached the grip and no click came", async () => {
    const { drag, press, pointer, rowTop } = mountDrag(23, 0);

    press(0);
    pointer("pointermove", rowTop(5) + 2);
    pointer("pointerup", rowTop(5) + 2);
    await new Promise((resolve) => setTimeout(resolve));

    expect(drag.consumeDragClick()).toBe(false);
  });
});
