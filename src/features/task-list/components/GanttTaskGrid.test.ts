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

describe("dropping a row", () => {
  const open = async (props: Partial<ComponentProps<typeof Gantt>>) => {
    const grid = await renderGrid({ allowReorder: true, rowHeight: 100, ...props });
    Object.defineProperty(grid.find("gantt-scroll-container"), "clientHeight", { value: 700 });
    return {
      ...grid,
      line: () => grid.host.querySelector<HTMLElement>(".gantt-grid-drop"),
      grip: (index: number) => grid.host.querySelectorAll(".gantt-grid-grip")[index],
      order: () =>
        sortTasksBySequence(grid.onTasksChange.mock.lastCall![0] as Task[]).map(({ id, parentId }) => [id, parentId]),
    };
  };

  it("puts a row dropped below the list at the end of the top level", async () => {
    const { line, grip, order } = await open({ tasks: [{ ...phase, id: "a", sequence: "0" }, ...tasks] });

    await pointer("pointerdown", grip(0), 5, 50);
    await pointer("pointermove", document, 5, 500);
    expect(line()!.style.top).toBe("300px");
    expect(line()!.style.marginLeft).toBe("0px");
    await pointer("pointerup", document, 5, 500);

    expect(order()).toEqual([["p", null], ["c", "p"], ["a", null]]);
  });

  it("takes a drop below the list when the last row is a shared lane", async () => {
    const lane = [
      { ...phase, id: "b", sequence: "2", lane: "x" },
      { ...phase, id: "c", sequence: "3", lane: "x", startDate: "2025-02-01", endDate: "2025-02-05" },
    ];
    const { line, grip, order } = await open({ tasks: [{ ...phase, id: "a" }, ...lane] });

    await pointer("pointerdown", grip(0), 5, 50);
    await pointer("pointermove", document, 5, 500);
    expect(line()!.style.top).toBe("200px");
    await pointer("pointerup", document, 5, 500);

    expect(order().map(([id]) => id)).toEqual(["b", "c", "a"]);
  });

  it("takes a drop anywhere on a row of a flat list", async () => {
    const flat = ["a", "b", "c"].map((id, i) => ({ ...phase, id, sequence: `${i + 1}` }));
    const { line, grip, order } = await open({ tasks: flat, hierarchy: false });

    await pointer("pointerdown", grip(2), 5, 250);
    await pointer("pointermove", document, 5, 145);
    expect(line()!.className).toBe("gantt-grid-drop");
    await pointer("pointerup", document, 5, 145);

    expect(order().map(([id]) => id)).toEqual(["a", "c", "b"]);
  });

  it.each([
    ["over its own row", 160],
    ["below the list and is last already", 500],
  ])("shows no mark while the row stays where it is, %s", async (_, y) => {
    const last = { ...phase, id: "last", sequence: "9" };
    const { host, line, grip } = await open({ tasks: [phase, last] });

    await pointer("pointerdown", grip(1), 5, 150);
    await pointer("pointermove", document, 5, y);

    expect(line()).toBeNull();
    expect(host.querySelector(".gantt-grid-row.dragging")).not.toBeNull();
    await pointer("pointercancel", document, 5, y);
  });
});

it("marks the row of a selected task that is not the first in its lane", async () => {
  const lane = { ...phase, lane: "x" };
  const { host } = await renderGrid({
    tasks: [lane, { ...lane, id: "q", startDate: "2025-02-01", endDate: "2025-02-05", sequence: "2" }],
    hierarchy: false,
    selectable: true,
  });

  await click(host.querySelector('.gantt-task-bar[data-task-id="q"]')!);

  expect(host.querySelectorAll(".gantt-grid-row.selected")).toHaveLength(1);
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
