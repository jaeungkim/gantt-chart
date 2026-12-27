import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sortTasksBySequence } from "core/reorder";
import { buildGanttRows } from "features/rows/utils/rows";
import { useGanttRowDrag } from "features/task-list/hooks/useGanttRowDrag";
import { useGanttTaskMove } from "features/task-list/hooks/useGanttTaskMove";
import { HEADER_HEIGHT, resolveGeometry } from "shared/constants";
import { GanttStoreContext } from "shared/context";
import { createGanttStore } from "shared/store";
import type { Task } from "shared/task";
import { fixedAxis } from "shared/virtual/axis";
import { virtualItemsOf, windowOf } from "shared/virtual/window";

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
  const axis = fixedAxis(rows.length, ROW);
  const virtualItems = virtualItemsOf(
    axis,
    windowOf(axis, scrollTop, CLIENT_HEIGHT)
  );

  const page = { chartTop: 0 };
  const container = {
    clientHeight: CLIENT_HEIGHT,
    getBoundingClientRect: () => ({ top: page.chartTop }),
  };
  const body = {
    closest: () => container,
    getBoundingClientRect: () => ({
      top: page.chartTop + HEADER_HEIGHT - scrollTop,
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
        virtualItems,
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

  const pointer = (type: string, clientY: number) =>
    doc.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, clientY }));

  const rowTop = (index: number) =>
    page.chartTop + HEADER_HEIGHT - scrollTop + index * ROW;

  const press = (index: number) =>
    drag.onGripPointerDown(index, {
      isPrimary: true,
      button: 0,
      pointerId: 1,
      pointerType: "mouse",
      clientX: 10,
      clientY: rowTop(index) + ROW / 2,
      currentTarget: { setPointerCapture() {}, releasePointerCapture() {} },
    } as unknown as React.PointerEvent);

  return { drag, store, page, press, pointer, rowTop, onTasksChange };
}

afterEach(() => {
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

  it("drops nothing when a scroll left blank space under the pointer", () => {
    const { page, press, pointer, rowTop, onTasksChange } = mountDrag(2, 0);
    const y = rowTop(1) + ROW - 2;

    press(0);
    pointer("pointermove", y);
    page.chartTop = -ROW;
    pointer("pointerup", y);

    expect(onTasksChange).not.toHaveBeenCalled();
  });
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
