// @vitest-environment happy-dom
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import Gantt from "./Gantt";
import type { GanttProps } from "./props";
import { sortTasksBySequence } from "core/reorder";
import type { Task } from "core/types";
import { GANTT_SCALE_CONFIG, HEADER_HEIGHT } from "shared/constants";
import { click, dispatch, keydown, pointer, render } from "shared/testing/dom";

const ROW_HEIGHT = 40;
const STEP_PX = GANTT_SCALE_CONFIG.month.basePxPerDragStep;

const task = (id: string, startDate: string, endDate: string, more: Partial<Task> = {}): Task => ({
  id, name: id, startDate, endDate, parentId: null, sequence: id, ...more,
});
const PLAN = [
  task("1", "2025-01-06", "2025-01-10"),
  task("2", "2025-01-13", "2025-01-17"),
  task("3", "2025-01-20", "2025-01-24"),
];

async function chart(props: Partial<GanttProps> = {}) {
  const onTasksChange = vi.fn<(tasks: Task[]) => void>();
  const { host } = await render(
    createElement(Gantt, { tasks: PLAN, rowHeight: ROW_HEIGHT, onTasksChange, ...props })
  );
  const layOut = (selector: string, rect: DOMRect) => {
    const el = host.querySelector(selector);
    if (el) el.getBoundingClientRect = () => rect;
  };
  layOut(".gantt-scroll-container", new DOMRect(0, 0, 2000, 600));
  layOut(".gantt-content", new DOMRect(0, HEADER_HEIGHT, 2000, 500));
  layOut(".gantt-grid-body", new DOMRect(0, HEADER_HEIGHT, 220, 500));
  Object.defineProperty(host.querySelector(".gantt-scroll-container"), "clientHeight", { value: 600 });

  const bar = (id: string) =>
    host.querySelector<HTMLElement>(`.gantt-task-bar[data-task-id="${id}"]`)!;
  const span = (id: string) => {
    const left = parseFloat(bar(id).style.left);
    const width = parseFloat(bar(id).style.width);
    bar(id).getBoundingClientRect = () => new DOMRect(left, 0, width, 0);
    return { start: left + 1, middle: left + width / 2, end: left + width - 1 };
  };
  const saved = (id: string) => onTasksChange.mock.lastCall?.[0].find((t) => t.id === id);
  return { host, bar, span, saved, onTasksChange };
}

const drag = async (from: Element, x: number, y: number, toX: number, toY: number) => {
  await pointer("pointerdown", from, x, y);
  await pointer("pointermove", document, toX, toY);
  await pointer("pointerup", document, toX, toY);
};
const rowY = (row: number, share = 0.5) => HEADER_HEIGHT + ROW_HEIGHT * (row - 1 + share);

describe("drawing a link", () => {
  const link = async (from: string, to: string, props: Partial<GanttProps> = {}) => {
    const onDependencyCreate = vi.fn(props.onDependencyCreate);
    const gantt = await chart({ ...props, onDependencyCreate });
    const dot = gantt.bar(from).querySelector(".gantt-link-handle.end")!;
    await drag(dot, 10, rowY(1), gantt.span(to).start, rowY(Number(to)));
    return { ...gantt, onDependencyCreate };
  };

  it("reports and saves it from the pulled bar to the bar it lands on", async () => {
    const { onDependencyCreate, saved } = await link("1", "2");
    expect(onDependencyCreate).toHaveBeenCalledWith({ predecessorId: "1", successorId: "2", type: "FS" });
    expect(saved("2")!.dependencies).toEqual([{ targetId: "1", type: "FS" }]);
  });

  it("saves nothing when the app returns false", async () => {
    const { onDependencyCreate, onTasksChange } = await link("1", "2", { onDependencyCreate: () => false });
    expect(onDependencyCreate).toHaveBeenCalledTimes(1);
    expect(onTasksChange).not.toHaveBeenCalled();
  });

  it("refuses a loop", async () => {
    const tasks = [{ ...PLAN[0], dependencies: [{ targetId: "2", type: "FS" as const }] }, PLAN[1]];
    const { onDependencyCreate, onTasksChange } = await link("1", "2", { tasks });
    expect(onDependencyCreate).not.toHaveBeenCalled();
    expect(onTasksChange).not.toHaveBeenCalled();
  });
});

describe("deleting a link", () => {
  const tasks = [PLAN[0], { ...PLAN[1], dependencies: [{ targetId: "1", type: "FS" as const }] }];
  const remove = async (props: Partial<GanttProps>) => {
    const gantt = await chart({ tasks, ...props });
    await pointer("pointerdown", gantt.host.querySelector(".gantt-dependency-hit")!, 0, 0);
    await click(gantt.host.querySelector('[aria-label="Delete link"]')!);
    return gantt;
  };

  it("reports it and saves the task without it", async () => {
    const onDependencyDelete = vi.fn();
    const { saved } = await remove({ onDependencyDelete });
    expect(onDependencyDelete).toHaveBeenCalledWith({ predecessorId: "1", successorId: "2", type: "FS" });
    expect(saved("2")!.dependencies ?? []).toEqual([]);
  });

  it("keeps it when the app returns false", async () => {
    const { onTasksChange } = await remove({ onDependencyDelete: () => false });
    expect(onTasksChange).not.toHaveBeenCalled();
  });
});

describe("dragging a bar", () => {
  const dates = (t?: Task) => t && [t.startDate.slice(0, 10), t.endDate.slice(0, 10)];
  const dragBar = async (edge: "start" | "middle" | "end", steps: number, props: Partial<GanttProps> = {}) => {
    const gantt = await chart(props);
    const x = gantt.span("2")[edge];
    await drag(gantt.bar("2"), x, 0, x + steps * STEP_PX, 0);
    return dates(gantt.saved("2"));
  };

  it("moves both dates, or only the dragged end", async () => {
    expect(await dragBar("middle", 2)).toEqual(["2025-01-15", "2025-01-19"]);
    expect(await dragBar("start", 1)).toEqual(["2025-01-14", "2025-01-17"]);
    expect(await dragBar("end", 1)).toEqual(["2025-01-13", "2025-01-18"]);
  });

  it("does not move with allowMove off, or stretch with allowResize off", async () => {
    expect(await dragBar("middle", 2, { allowMove: false })).toBeUndefined();
    expect(await dragBar("end", 1, { allowResize: false })).toEqual(["2025-01-14", "2025-01-18"]);
  });

  it("stops at minDate and maxDate", async () => {
    const limits = { minDate: "2025-01-12", maxDate: "2025-01-19" };
    expect(await dragBar("middle", -5, limits)).toEqual(["2025-01-12", "2025-01-16"]);
    expect(await dragBar("middle", 5, limits)).toEqual(["2025-01-15", "2025-01-19"]);
    expect(await dragBar("end", 5, limits)).toEqual(["2025-01-13", "2025-01-19"]);
  });

  it("never lets one end pass the other", async () => {
    const [start, end] = (await dragBar("start", 9))!;
    expect(end).toBe("2025-01-17");
    expect(start < end).toBe(true);
    const shrunk = (await dragBar("end", -9))!;
    expect(shrunk[0]).toBe("2025-01-13");
    expect(shrunk[0] < shrunk[1]).toBe(true);
  });
});

describe("collapsing a parent", () => {
  const tasks = [PLAN[0], { ...PLAN[1], parentId: "1" }, { ...PLAN[2], parentId: "1" }];
  const rows = (host: Element) => host.querySelectorAll(".gantt-grid-row").length;
  const toggle = (host: Element) => click(host.querySelector(".gantt-grid-expander")!);

  it("hides its children, shows them again, and reports both", async () => {
    const onCollapsedChange = vi.fn();
    const { host } = await chart({ tasks, hierarchy: true, showTaskList: true, onCollapsedChange });
    await toggle(host);
    expect(rows(host)).toBe(1);
    await toggle(host);
    expect(rows(host)).toBe(3);
    expect(onCollapsedChange.mock.calls).toEqual([[["1"]], [[]]]);
  });

  it("starts from defaultCollapsedIds and leaves collapsedIds to the app", async () => {
    const base = { tasks, hierarchy: true, showTaskList: true };
    expect(rows((await chart({ ...base, defaultCollapsedIds: ["1"] })).host)).toBe(1);

    const onCollapsedChange = vi.fn();
    const { host } = await chart({ ...base, collapsedIds: ["1"], onCollapsedChange });
    expect(rows(host)).toBe(1);
    await toggle(host);
    expect(onCollapsedChange).toHaveBeenCalledWith([]);
    expect(rows(host)).toBe(1);
  });
});

describe("reordering a row", () => {
  const reorder = async (y: number, props: Partial<GanttProps> = {}, cancel = false) => {
    const onTaskMove = vi.fn(props.onTaskMove);
    const gantt = await chart({ hierarchy: true, showTaskList: true, allowReorder: true, ...props, onTaskMove });
    await pointer("pointerdown", gantt.host.querySelectorAll(".gantt-grid-grip")[0], 5, rowY(1));
    await pointer("pointermove", document, 5, y);
    if (cancel) await keydown("Escape", document.body);
    await pointer("pointerup", document, 5, y);
    const order = sortTasksBySequence(gantt.onTasksChange.mock.lastCall?.[0] ?? []).map((t) => t.id);
    return { ...gantt, onTaskMove, order };
  };

  it("puts it above or below the row it lands on", async () => {
    expect((await reorder(rowY(3, 0.95))).order).toEqual(["2", "3", "1"]);
    expect((await reorder(rowY(3, 0.05))).order).toEqual(["2", "1", "3"]);
  });

  it("nests it when dropped on the middle of a row, and opens that row", async () => {
    const tasks = [...PLAN, task("4", "2025-01-20", "2025-01-24", { parentId: "3", sequence: "3.1" })];
    const { host, saved, onTaskMove } = await reorder(rowY(3), { tasks, defaultCollapsedIds: ["3"] });
    expect(saved("1")!.parentId).toBe("3");
    expect(onTaskMove).toHaveBeenCalledWith(expect.objectContaining({ taskId: "1" }));
    expect(host.querySelectorAll(".gantt-grid-row")).toHaveLength(4);
  });

  it("saves nothing when the app returns false or Escape cancels it", async () => {
    expect((await reorder(rowY(3), { onTaskMove: () => false })).onTasksChange).not.toHaveBeenCalled();
    const cancelled = await reorder(rowY(3), {}, true);
    expect(cancelled.onTaskMove).not.toHaveBeenCalled();
    expect(cancelled.onTasksChange).not.toHaveBeenCalled();
  });
});

describe("the timeline's reports", () => {
  it("tells the app its scale, range and double-clicked task", async () => {
    const onScaleChange = vi.fn();
    const onRangeChange = vi.fn();
    const onTaskDoubleClick = vi.fn();
    const { host, bar } = await chart({ zoomOnWheel: true, onScaleChange, onRangeChange, onTaskDoubleClick });
    const { start, end } = onRangeChange.mock.lastCall![0];
    expect(start.getTime()).toBeLessThan(Date.parse("2025-01-06"));
    expect(end.getTime()).toBeGreaterThan(Date.parse("2025-01-24"));

    await dispatch(bar("2"), new MouseEvent("dblclick", { bubbles: true }));
    expect(onTaskDoubleClick.mock.lastCall![0].id).toBe("2");

    onRangeChange.mockClear();
    await dispatch(
      host.querySelector(".gantt-scroll-container")!,
      Object.assign(new WheelEvent("wheel", { deltaY: -200, cancelable: true }), { ctrlKey: true, clientX: 0 })
    );
    expect(onScaleChange).toHaveBeenCalledWith("week");
    expect(onRangeChange).toHaveBeenCalledTimes(1);
  });
});
