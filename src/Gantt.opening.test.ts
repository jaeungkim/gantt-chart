// @vitest-environment happy-dom
import { act, createElement, createRef, useState } from "react";
import { describe, expect, it, vi } from "vitest";
import Gantt from "./Gantt";
import type { GanttHandle } from "./props";
import type { Task } from "core/types";
import { OPENING_LEAD_PX } from "shared/constants";
import { click, dispatch, render } from "shared/testing/dom";

const TWO_TASKS: Task[] = [
  { id: "a", name: "A", startDate: "2025-01-01", endDate: "2025-01-05", parentId: null, sequence: "1" },
  { id: "b", name: "B", startDate: "2025-01-03", endDate: "2025-01-09", parentId: null, sequence: "2" },
];

describe("the opening position", () => {
  const scroller = (host: HTMLElement) => host.querySelector(".gantt-scroll-container")!;
  const barLeft = (host: HTMLElement, id: string) =>
    parseFloat(host.querySelector<HTMLElement>(`.gantt-task-bar[data-task-id="${id}"]`)!.style.left);

  it("puts the first task near the left edge, also when tasks load later", async () => {
    const { host, rerender } = await render(createElement(Gantt, { tasks: TWO_TASKS }));
    expect(barLeft(host, "a") - scroller(host).scrollLeft).toBeCloseTo(OPENING_LEAD_PX);

    const late = await render(createElement(Gantt, { tasks: [] }));
    await late.rerender(createElement(Gantt, { tasks: TWO_TASKS }));
    expect(barLeft(late.host, "a") - scroller(late.host).scrollLeft).toBeCloseTo(OPENING_LEAD_PX);

    scroller(host).scrollLeft = 10;
    await rerender(createElement(Gantt, { tasks: [{ ...TWO_TASKS[0], name: "Renamed" }] }));
    expect(scroller(host).scrollLeft).toBe(10);
  });

  it("scrolls an empty chart with a pinned start to initialScrollTo at once", async () => {
    const { host } = await render(createElement(Gantt, {
      tasks: [], visibleStart: "2025-01-01", visibleEnd: "2025-12-31", initialScrollTo: "2025-06-01",
    }));
    expect(scroller(host).scrollLeft).toBeGreaterThan(0);
  });

  it("opens at initialScrollTo when tasks load later behind a pinned start", async () => {
    const chart = (tasks: Task[]) =>
      createElement(Gantt, { tasks, visibleStart: "2025-01-01", initialScrollTo: "2027-06-15" });
    const open = async (...loads: Task[][]) => {
      const { host, rerender } = await render(chart(loads[0]));
      for (const tasks of loads.slice(1)) await rerender(chart(tasks));
      return scroller(host).scrollLeft;
    };
    const longPlan = [{ ...TWO_TASKS[0], endDate: "2027-12-31" }];

    const atMount = await open(longPlan);
    expect(atMount).toBeGreaterThan(0);
    expect(await open([], longPlan)).toBe(atMount);
  });

  it("opens again when an emptied list fills up or its first dates arrive", async () => {
    const undated = [{ ...TWO_TASKS[0], startDate: "", endDate: "" }];
    for (const passing of [[], undated]) {
      const { host, rerender } = await render(createElement(Gantt, { tasks: TWO_TASKS }));
      await rerender(createElement(Gantt, { tasks: passing }));
      await rerender(createElement(Gantt, { tasks: TWO_TASKS }));
      expect(barLeft(host, "a") - scroller(host).scrollLeft).toBeCloseTo(OPENING_LEAD_PX);
    }
  });

  it("falls back to a pinned start when initialScrollTo is outside the loaded plan", async () => {
    const chart = (tasks: Task[]) =>
      createElement(Gantt, { tasks, visibleStart: "2025-01-01", initialScrollTo: "today" });
    const { host, rerender } = await render(chart([]));
    expect(scroller(host).scrollLeft).toBeGreaterThan(0);
    await rerender(chart(TWO_TASKS));
    expect(scroller(host).scrollLeft).toBe(0);
  });

  it("goes to an initialScrollTo that arrives after the chart has opened, and only once", async () => {
    const chart = (initialScrollTo?: string) =>
      createElement(Gantt, { tasks: [{ ...TWO_TASKS[0], endDate: "2027-12-31" }], initialScrollTo });
    const { host, rerender } = await render(chart());
    const opened = scroller(host).scrollLeft;
    await rerender(chart("2027-06-15"));
    const arrived = scroller(host).scrollLeft;
    expect(arrived).toBeGreaterThan(opened);

    await rerender(chart());
    await rerender(chart("2026-01-01"));
    expect(scroller(host).scrollLeft).toBe(arrived);
  });

  it("stays where the reader scrolled when a late initialScrollTo is outside the timeline", async () => {
    const chart = (initialScrollTo?: string) => createElement(Gantt, { tasks: TWO_TASKS, initialScrollTo });
    const { host, rerender } = await render(chart());
    scroller(host).scrollLeft = 10;
    await rerender(chart("2035-01-01"));
    expect(scroller(host).scrollLeft).toBe(10);
  });

  it("still opens at the tasks after an Add task that the app dropped", async () => {
    const chart = (tasks: Task[]) =>
      createElement(Gantt, { tasks, showTaskList: true, onTaskCreate: () => {} });
    const { host, rerender } = await render(chart([]));
    await click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Add task"))!);
    await rerender(chart([{ ...TWO_TASKS[0], endDate: "2099-12-31" }]));
    expect(barLeft(host, "a") - scroller(host).scrollLeft).toBeCloseTo(OPENING_LEAD_PX);
  });

  it("creates the first task on an empty chart without scrolling away from it", async () => {
    function Host() {
      const [tasks, setTasks] = useState<Task[]>([]);
      return createElement(Gantt, {
        tasks,
        showTaskList: true,
        initialScrollTo: "2030-01-01",
        onTaskCreate: (draft) => setTasks([{ ...TWO_TASKS[0], ...draft }]),
      });
    }
    const { host } = await render(createElement(Host));
    const before = scroller(host).scrollLeft;

    await click([...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Add task"))!);

    expect(barLeft(host, "a")).toBeGreaterThan(0);
    expect(scroller(host).scrollLeft).toBe(before);
  });

  it("creates every task in view while today is off the timeline", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    function Host() {
      const [tasks, setTasks] = useState(TWO_TASKS);
      return createElement(Gantt, {
        tasks,
        showTaskList: true,
        onTaskCreate: (draft) => setTasks([...tasks, { ...TWO_TASKS[0], ...draft, id: `new-${tasks.length}` }]),
      });
    }
    const { host } = await render(createElement(Host));
    const addTask = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Add task"))!;

    for (const id of ["new-2", "new-3"]) {
      await click(addTask);
      const left = barLeft(host, id) - scroller(host).scrollLeft;
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThan(800);
    }
  });
});

describe("a timeline that gets shorter", () => {
  const later: Task[] = [
    { ...TWO_TASKS[0], id: "c", sequence: "3", startDate: "2027-01-04", endDate: "2027-01-20" },
    { ...TWO_TASKS[0], id: "d", sequence: "4", startDate: "2027-06-01", endDate: "2027-06-20" },
  ];

  const open = async (tasks: Task[]) => {
    const ref = createRef<GanttHandle>();
    const { host, rerender } = await render(createElement(Gantt, { tasks, ref }));
    const el = host.querySelector<HTMLElement>(".gantt-scroll-container")!;
    const width = () => parseFloat(host.querySelector<HTMLElement>(".gantt-timeline")!.style.width);
    let left = el.scrollLeft;
    // A browser cuts scrollLeft as soon as the content gets shorter; happy-dom does not.
    Object.defineProperties(el, {
      clientWidth: { value: 800 },
      scrollWidth: { get: width },
      scrollLeft: {
        get: () => (left = Math.max(0, Math.min(left, width() - 800))),
        set: (value: number) => {
          left = value;
        },
      },
    });
    const xOf = (id: string) =>
      parseFloat(host.querySelector<HTMLElement>(`.gantt-task-bar[data-task-id="${id}"]`)!.style.left) -
      el.scrollLeft;
    return { el, ref, xOf, show: (next: Task[]) => rerender(createElement(Gantt, { tasks: next, ref })) };
  };

  it("keeps the bars in view where they are when the earliest tasks go", async () => {
    const chart = await open([...TWO_TASKS, ...later]);
    await act(async () => chart.ref.current!.scrollToTask("c", { smooth: false }));
    await dispatch(chart.el, new Event("scroll"));
    const before = chart.xOf("c");

    await chart.show(later);

    expect(chart.xOf("c")).toBeCloseTo(before);
  });

  it("stays at the end when it zooms in from the empty space after the last task", async () => {
    const chart = await open(TWO_TASKS);
    await act(async () => chart.ref.current!.setScale("year"));
    chart.el.scrollLeft = chart.el.scrollWidth;

    await act(async () => chart.ref.current!.setScale("day"));

    expect(chart.el.scrollLeft).toBe(chart.el.scrollWidth - 800);
  });

  it("stays at the start when it zooms in from the empty space before the first task", async () => {
    const chart = await open(later.slice(1));
    await act(async () => chart.ref.current!.setScale("year"));
    chart.el.scrollLeft = 0;

    await act(async () => chart.ref.current!.setScale("day"));

    expect(chart.el.scrollLeft).toBe(0);
  });
});

it("lists a task without dates and draws no bar or arrow for it", async () => {
  const someday: Task = {
    ...TWO_TASKS[1], startDate: "", endDate: "", dependencies: [{ targetId: "a", type: "FS" }],
  };
  const handle = createRef<GanttHandle>();
  const onScaleChange = vi.fn();
  const { host, rerender } = await render(
    createElement(Gantt, { tasks: [TWO_TASKS[0], someday], showTaskList: true })
  );
  expect(host.querySelectorAll(".gantt-grid-row")).toHaveLength(2);
  expect(host.querySelectorAll(".gantt-task-bar")).toHaveLength(1);
  expect(host.querySelectorAll(".gantt-dependency-arrow")).toHaveLength(0);

  await rerender(createElement(Gantt, { ref: handle, tasks: [someday], onScaleChange }));
  await act(async () => handle.current!.zoomToFit());
  expect(onScaleChange).not.toHaveBeenCalled();
});
