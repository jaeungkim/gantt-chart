// @vitest-environment happy-dom
import { createElement, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Gantt from "Gantt";
import { sortTasksBySequence } from "core/reorder";
import type { Task } from "core/types";
import { click, dispatch, pointer, render } from "shared/testing/dom";

const phase: Task = {
  id: "p",
  name: "Phase 1",
  startDate: "2025-01-01",
  endDate: "2025-01-05",
  parentId: null,
  sequence: "1",
};
const tasks: Task[] = [phase, { ...phase, id: "c", name: "Build", parentId: "p", sequence: "1.1" }];

async function renderGrid(props: Partial<ComponentProps<typeof Gantt>> = {}) {
  const calls = {
    onTaskClick: vi.fn(),
    onTaskDoubleClick: vi.fn(),
    onTasksChange: vi.fn(),
    onCollapsedChange: vi.fn(),
  };
  const { host } = await render(
    createElement(Gantt, { tasks, showTaskList: true, hierarchy: true, ...calls, ...props })
  );
  return { host, find: (name: string) => host.querySelector(`.${name}`)!, ...calls };
}

async function doubleClick(target: Element) {
  await click(target);
  await click(target);
  await dispatch(target, new MouseEvent("dblclick", { bubbles: true }));
}

describe("collapse chevron", () => {
  it("lets a double click on the row's name reach onTaskDoubleClick", async () => {
    const { find, onTaskClick, onTaskDoubleClick } = await renderGrid();

    await doubleClick(find("gantt-grid-cell-text"));

    expect(onTaskClick).toHaveBeenCalledTimes(2);
    expect(onTaskDoubleClick.mock.calls.map(([task]) => task.id)).toEqual(["p"]);
  });

  it("keeps a double click on itself away from the row", async () => {
    const { find, onCollapsedChange, onTaskClick, onTaskDoubleClick } = await renderGrid();

    await doubleClick(find("gantt-grid-expander"));

    expect(onCollapsedChange).toHaveBeenCalledTimes(2);
    expect(onTaskClick).not.toHaveBeenCalled();
    expect(onTaskDoubleClick).not.toHaveBeenCalled();
  });
});

describe("the drop line", () => {
  it("goes below the children of an open parent, where the row lands", async () => {
    const { find, onTasksChange } = await renderGrid({
      tasks: [...tasks, { ...phase, id: "q", name: "Phase 2", sequence: "2" }, { ...phase, id: "r", name: "Phase 3", sequence: "3" }],
      allowReorder: true,
      rowHeight: 100,
    });
    Object.defineProperty(find("gantt-scroll-container"), "clientHeight", { value: 400 });

    await pointer("pointerdown", find("gantt-grid").querySelectorAll(".gantt-grid-grip")[3], 5, 350);
    await pointer("pointermove", document, 5, 90);
    expect((find("gantt-grid-drop") as HTMLElement).style.top).toBe("200px");
    await pointer("pointerup", document, 5, 90);

    const order = sortTasksBySequence(onTasksChange.mock.lastCall![0] as Task[]);
    expect(order.map((task) => task.id)).toEqual(["p", "c", "r", "q"]);
  });

  it("stops at the last row in view when the children run past it", async () => {
    const children = ["d", "e", "f", "g"].map((id, i) => ({ ...tasks[1], id, sequence: `1.${i + 2}` }));
    const { find } = await renderGrid({ tasks: [...tasks, ...children], allowReorder: true, rowHeight: 100 });
    Object.defineProperty(find("gantt-scroll-container"), "clientHeight", { value: 400 });

    await pointer("pointerdown", find("gantt-grid").querySelectorAll(".gantt-grid-grip")[2], 5, 250);
    await pointer("pointermove", document, 5, 90);

    expect((find("gantt-grid-drop") as HTMLElement).style.top).toBe("400px");
    await pointer("pointercancel", document, 5, 90);
  });
});

describe("row click after a reorder", () => {
  afterEach(() => void vi.useRealTimers());

  it("fires no onTaskClick for the click that closes the drag", async () => {
    const { find, onTasksChange, onTaskClick } = await renderGrid({
      tasks: [phase, { ...phase, id: "q", name: "Phase 2", sequence: "2" }],
      allowReorder: true,
    });
    Object.defineProperty(find("gantt-scroll-container"), "clientHeight", { value: 400 });

    // A browser sends the click before any timer can run.
    vi.useFakeTimers({ toFake: ["setTimeout"] });

    await pointer("pointerdown", find("gantt-grid-grip"), 5, 19);
    await pointer("pointermove", document, 5, 74);
    await pointer("pointerup", document, 5, 74);
    await click(find("gantt-grid-row"));

    expect(onTasksChange).toHaveBeenCalledTimes(1);
    expect(onTaskClick).not.toHaveBeenCalled();
  });
});

it("collapses the named parent when parents share a lane row", async () => {
  const lane = { ...phase, lane: "x" };
  const { find, onCollapsedChange } = await renderGrid({
    tasks: [lane, { ...lane, id: "q", startDate: "2025-02-01", endDate: "2025-02-05", sequence: "2" }, tasks[1]],
  });

  await click(find("gantt-grid-expander"));

  expect(onCollapsedChange).toHaveBeenLastCalledWith(["p"]);
});

describe("icon-only buttons", () => {
  it("name the action they perform", async () => {
    const { find } = await renderGrid({ allowReorder: true });

    expect(find("gantt-grid-grip").getAttribute("aria-label")).toBe("Drag to reorder");
    expect(find("gantt-grid-expander").getAttribute("aria-label")).toBe("Collapse Phase 1");
  });

  it("offer to expand a collapsed row", async () => {
    const { find } = await renderGrid({ defaultCollapsedIds: ["p"] });

    expect(find("gantt-grid-expander").getAttribute("aria-label")).toBe("Expand Phase 1");
  });
});
