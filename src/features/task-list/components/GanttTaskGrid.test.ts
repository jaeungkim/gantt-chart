// @vitest-environment happy-dom
import { createElement, type ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Gantt from "Gantt";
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
