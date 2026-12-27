// @vitest-environment happy-dom
import { act, createElement, createRef, useEffect, useRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import Gantt from "./Gantt";
import type { GanttHandle, GanttProps } from "./props";
import type { GanttScaleKey } from "shared/types";
import type { Task } from "core/types";
import { HEADER_HEIGHT, OPENING_LEAD_PX } from "shared/constants";
import { click, dispatch, keydown, pointer, render } from "shared/testing/dom";

const ROW_HEIGHT = 40;

const TWO_TASKS: Task[] = [
  { id: "a", name: "A", startDate: "2025-01-01", endDate: "2025-01-05", parentId: null, sequence: "1" },
  { id: "b", name: "B", startDate: "2025-01-03", endDate: "2025-01-09", parentId: null, sequence: "2" },
];

const styleOf = (props: GanttProps, className: string) => {
  const html = renderToStaticMarkup(createElement(Gantt, props));
  return new RegExp(`class="${className}[^"]*"[^>]*style="([^"]*)"`).exec(html)?.[1];
};

describe("draw slot", () => {
  const onTaskCreate = () => {};

  it("reserves one blank row under the rows while task creation is on", () => {
    expect(styleOf({ onTaskCreate, rowHeight: 50 }, "gantt-content")).toMatch(
      /(^|;)height:50px(;|$)/
    );
  });

  it("reserves nothing when tasks cannot be created", () => {
    expect(styleOf({ rowHeight: 50 }, "gantt-content")).toMatch(/(^|;)height:0px(;|$)/);
    expect(styleOf({ onTaskCreate, readOnly: true, rowHeight: 50 }, "gantt-content")).toMatch(
      /(^|;)height:0px(;|$)/
    );
  });
});

describe("empty timeline click", () => {
  const selectedThenEmptyClick = async (gesture: (content: Element) => Promise<void>) => {
    const onTaskSelect = vi.fn();
    const onTaskCreate = vi.fn();
    const { host } = await render(
      createElement(Gantt, { tasks: TWO_TASKS, rowHeight: ROW_HEIGHT, onTaskSelect, onTaskCreate })
    );
    await click(host.querySelector('.gantt-task-bar[data-task-id="a"]')!);
    const content = host.querySelector(".gantt-content")!;
    await gesture(content);
    await click(content);
    return { onTaskSelect, onTaskCreate };
  };

  it("clears the selection", async () => {
    const { onTaskSelect } = await selectedThenEmptyClick(async () => {});
    expect(onTaskSelect.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["a", null]);
  });

  it("keeps the selection on the second click of a double click, when the bar moved away in between", async () => {
    const onTaskSelect = vi.fn();
    const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS, onTaskSelect }));
    await click(host.querySelector('.gantt-task-bar[data-task-id="a"]')!, { detail: 1 });
    await click(host.querySelector(".gantt-content")!, { detail: 2 });
    expect(onTaskSelect.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["a"]);
  });

  it("keeps the selection when the click only ends a drawn task", async () => {
    const drawSlotY = TWO_TASKS.length * ROW_HEIGHT + ROW_HEIGHT / 2;
    const { onTaskSelect, onTaskCreate } = await selectedThenEmptyClick(async (content) => {
      await pointer("pointerdown", content, 10, drawSlotY);
      await pointer("pointermove", document, 200, drawSlotY);
      await pointer("pointerup", document, 200, drawSlotY);
    });
    expect(onTaskCreate).toHaveBeenCalledOnce();
    expect(onTaskSelect.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["a"]);
  });
});

describe("tasks prop sync", () => {
  it("renders and re-renders a task carrying a cycle and a BigInt", async () => {
    const cyclic: Record<string, unknown> = { budget: 10n };
    cyclic.self = cyclic;
    const tasks: Task[] = [Object.assign({ ...TWO_TASKS[0] }, { meta: cyclic })];
    const { host, rerender } = await render(createElement(Gantt, { tasks }));
    await rerender(createElement(Gantt, { tasks: [...tasks] }));
    expect(host.querySelector('.gantt-task-bar[data-task-id="a"]')).not.toBeNull();
  });
});

describe("container size", () => {
  it("keeps the height and width props when style carries them as undefined", () => {
    const style = styleOf(
      { height: 400, width: 500, style: { height: undefined, width: undefined } },
      "gantt-container"
    );
    expect(style).toMatch(/(^|;)height:400px(;|$)/);
    expect(style).toMatch(/(^|;)width:500px(;|$)/);
  });

  it("lets a defined style.height or style.width win over the props", () => {
    const style = styleOf(
      { height: 400, width: 500, style: { height: "100vh", width: 300 } },
      "gantt-container"
    );
    expect(style).toMatch(/(^|;)height:100vh(;|$)/);
    expect(style).toMatch(/(^|;)width:300px(;|$)/);
  });
});

describe("theme tokens", () => {
  it("writes a token string with its unit, and refuses a unitless number", () => {
    const style: GanttProps["style"] = {
      "--gantt-detail-width": "400px",
    };
    expectTypeOf<number>().not.toExtend<
      NonNullable<GanttProps["style"]>["--gantt-accent"]
    >();
    expect(styleOf({ style }, "gantt-container")).toContain("--gantt-detail-width:400px");
  });
});

describe("the ref handle", () => {
  type SetApi = (api: GanttHandle | null) => void;

  it.each([
    ["a state setter", (setApi: SetApi) => setApi],
    ["an inline callback that sets state", (setApi: SetApi) => (api: GanttHandle | null) => setApi(api)],
  ])("settles when the ref is %s", async (_, refFor) => {
    let renders = 0;
    function Host() {
      const [, setApi] = useState<GanttHandle | null>(null);
      renders++;
      return createElement(Gantt, { tasks: TWO_TASKS, ref: refFor(setApi), onTaskCreate: () => {} });
    }
    await render(createElement(Host));
    expect(renders).toBeLessThan(5);
  });

  it("closes the panel through a handle kept from mount", async () => {
    const onDetailChange = vi.fn();
    const ref = createRef<GanttHandle>();
    await render(createElement(Gantt, { tasks: TWO_TASKS, showDetail: true, onDetailChange, ref }));
    const kept = ref.current!;

    await act(async () => kept.openDetail("a"));
    await act(async () => kept.closeDetail());

    expect(onDetailChange.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["a", null]);
  });
});

describe("a zoom while the chart opens", () => {
  beforeEach(() => void vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000));
  afterEach(() => void vi.restoreAllMocks());

  const plan = [{ ...TWO_TASKS[0], startDate: "2026-01-01", endDate: "2026-06-01" }];

  const pxFromLeftEdge = (host: HTMLElement) =>
    parseFloat(host.querySelector<HTMLElement>('.gantt-task-bar[data-task-id="a"]')!.style.left) -
    host.querySelector(".gantt-scroll-container")!.scrollLeft;

  function MountEffect({ onScaleChange }: { onScaleChange: (scale: string) => void }) {
    const ref = useRef<GanttHandle>(null);
    useEffect(() => ref.current?.zoomToFit(), []);
    return createElement(Gantt, { tasks: plan, ref, onScaleChange });
  }

  function TasksArrive({ onScaleChange }: { onScaleChange: (scale: string) => void }) {
    const ref = useRef<GanttHandle>(null);
    const [tasks, setTasks] = useState<Task[]>([]);
    useEffect(() => setTasks(plan), []);
    useEffect(() => ref.current?.zoomToFit(), [tasks]);
    return createElement(Gantt, { tasks, ref, onScaleChange });
  }

  it.each([
    ["from a mount effect", MountEffect],
    ["from an effect for tasks that just arrived", TasksArrive],
  ])("fits the plan when called %s", async (_, Host) => {
    const onScaleChange = vi.fn();
    const { host } = await render(createElement(Host, { onScaleChange }));
    expect(onScaleChange.mock.calls).toEqual([["quarter"]]);
    expect(pxFromLeftEdge(host)).toBe(0);
  });

  it("wins over initialScrollTo, also at the scale the chart opens with", async () => {
    const month = [{ ...plan[0], startDate: "2026-01-01", endDate: "2026-02-10" }];
    function Host() {
      const ref = useRef<GanttHandle>(null);
      useEffect(() => ref.current?.zoomToFit(), []);
      return createElement(Gantt, { tasks: month, ref, initialScrollTo: "2026-02-01" });
    }
    const { host } = await render(createElement(Host));
    expect(pxFromLeftEdge(host)).toBe(0);
  });

  it("fits the new plan when tasks are swapped at the same scale", async () => {
    const onScaleChange = vi.fn();
    const planOf = (startDate: string, endDate: string) => [{ ...plan[0], startDate, endDate }];
    let swap!: () => void;
    function Host() {
      const ref = useRef<GanttHandle>(null);
      const [tasks, setTasks] = useState(() => planOf("2026-01-01", "2026-02-10"));
      swap = () => setTasks(planOf("2027-05-01", "2027-06-10"));
      useEffect(() => ref.current?.zoomToFit(), [tasks]);
      return createElement(Gantt, { tasks, ref, onScaleChange });
    }
    const { host } = await render(createElement(Host));
    await act(async () => swap());
    expect(pxFromLeftEdge(host)).toBe(0);
    expect(onScaleChange).not.toHaveBeenCalled();
  });

  it("reads a parent's dates from its children with hierarchy on", async () => {
    const onScaleChange = vi.fn();
    const tasks = [
      { ...plan[0], id: "p", startDate: "2020-01-01", endDate: "2030-01-01" },
      { ...plan[0], parentId: "p", sequence: "1.1" },
    ];
    function Host() {
      const ref = useRef<GanttHandle>(null);
      useEffect(() => ref.current?.zoomToFit(), []);
      return createElement(Gantt, { tasks, ref, onScaleChange, hierarchy: true });
    }
    await render(createElement(Host));
    expect(onScaleChange.mock.calls).toEqual([["quarter"]]);
  });

  it("takes setScale from a mount effect with infiniteScroll on", async () => {
    const onScaleChange = vi.fn();
    function Host() {
      const ref = useRef<GanttHandle>(null);
      useEffect(() => ref.current?.setScale("quarter"), []);
      return createElement(Gantt, { tasks: plan, ref, onScaleChange, infiniteScroll: true });
    }
    await render(createElement(Host));
    expect(onScaleChange.mock.calls).toEqual([["quarter"]]);
  });
});

describe("ref calls chained in one handler", () => {
  async function mount(props: GanttProps) {
    const ref = createRef<GanttHandle>();
    await render(createElement(Gantt, { tasks: TWO_TASKS, ...props, ref }));
    return (run: (api: GanttHandle) => void) => act(async () => run(ref.current!));
  }

  it("end on the last scale", async () => {
    const onScaleChange = vi.fn();
    const call = await mount({ defaultScale: "month", onScaleChange });

    await call((api) => {
      api.setScale("week");
      api.setScale("month");
    });

    expect(onScaleChange).not.toHaveBeenCalled();
  });

  it.each<[string, (api: GanttHandle) => void]>([
    ["setScale", (api) => api.setScale("year")],
    ["zoomToFit", (api) => api.zoomToFit()],
  ])("leave the scroll alone on the next edit when they end with %s", async (_, endAtYear) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    const ref = createRef<GanttHandle>();
    const decades = { ...TWO_TASKS[0], endDate: "2055-01-01" };
    const chart = (task: Task) => createElement(Gantt, { tasks: [task], defaultScale: "year", ref });
    const { rerender } = await render(chart(decades));
    await act(async () => {
      ref.current!.setScale("week");
      endAtYear(ref.current!);
    });
    const scroller = ref.current!.getScrollElement()!;
    scroller.scrollLeft = 700;

    await rerender(chart({ ...decades, name: "Renamed" }));

    expect(scroller.scrollLeft).toBe(700);
  });

  it("keep the date in view when the app sets the scale again from onScaleChange", async () => {
    const zoomIn = async (echo: boolean) => {
      const ref = createRef<GanttHandle>();
      const onScaleChange = (scale: GanttScaleKey) => echo && ref.current!.setScale(scale);
      const tasks = [{ ...TWO_TASKS[0], endDate: "2025-06-01" }];
      await render(createElement(Gantt, { tasks, defaultScale: "month", ref, onScaleChange }));
      const scroller = ref.current!.getScrollElement()!;
      scroller.scrollLeft = 1000;
      await act(async () => ref.current!.setScale("week"));
      return scroller.scrollLeft;
    };
    const plain = await zoomIn(false);
    expect(plain).toBeGreaterThan(1000);
    expect(await zoomIn(true)).toBe(plain);
  });

  it("leave a panel closed that was opened and closed", async () => {
    const onDetailChange = vi.fn();
    const call = await mount({ showDetail: true, onDetailChange });

    await call((api) => {
      api.openDetail("a");
      api.closeDetail();
    });

    expect(onDetailChange.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["a", null]);
    expect(document.querySelector(".gantt-detail-open")).toBeNull();
  });
});

describe("infiniteScroll", () => {
  afterEach(() => vi.restoreAllMocks());

  it("drops the range it added once the scale changes", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    const onRangeChange = vi.fn();
    const ref = createRef<GanttHandle>();
    await render(
      createElement(Gantt, { tasks: TWO_TASKS, infiniteScroll: true, defaultScale: "month", onRangeChange, ref })
    );
    const original = onRangeChange.mock.calls[0][0];
    expect(onRangeChange.mock.lastCall![0]).not.toEqual(original);

    width.mockReturnValue(0);
    await act(async () => ref.current!.setScale("week"));
    await act(async () => ref.current!.setScale("month"));

    expect(onRangeChange.mock.lastCall![0]).toEqual(original);
  });

  it("survives an open-ended date that already fills the longest timeline", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    const tasks = [{ ...TWO_TASKS[0], endDate: "9999-12-31" }];
    const { host } = await render(createElement(Gantt, { tasks, infiniteScroll: true, defaultScale: "week" }));
    const scroller = host.querySelector(".gantt-scroll-container")!;
    scroller.scrollLeft = 1e9;
    await act(async () => scroller.dispatchEvent(new Event("scroll")));

    expect(host.querySelector(".gantt-container")).not.toBeNull();
  });
});

describe("a click that adds a task and scrolls to it", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("scrolls once the chart has the task", async () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const ref = createRef<GanttHandle>();
    const added: Task = { ...TWO_TASKS[0], id: "new", sequence: "3" };
    const App = () => {
      const [tasks, setTasks] = useState(TWO_TASKS);
      const add = () => {
        setTasks([...tasks, added]);
        ref.current!.scrollToTask("new");
      };
      return createElement("button", { onClick: add }, createElement(Gantt, { tasks, ref }));
    };
    const { host } = await render(createElement(App));
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", false);

    host.querySelector("button")!.click();
    await new Promise((resolve) => setTimeout(resolve));

    expect(scrollTo).toHaveBeenCalled();
  });
});

describe("a DOM without ResizeObserver and Element.scrollTo, such as jsdom", () => {
  const { scrollTo } = Element.prototype;
  afterEach(() => {
    vi.unstubAllGlobals();
    Element.prototype.scrollTo = scrollTo;
  });

  it("still renders the chart and takes scroll calls", async () => {
    vi.stubGlobal("ResizeObserver", undefined);
    Reflect.deleteProperty(Element.prototype, "scrollTo");
    const ref = createRef<GanttHandle>();
    const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS, ref }));

    expect(host.querySelectorAll(".gantt-task-bar")).toHaveLength(2);
    expect(() => ref.current!.scrollToTask("b")).not.toThrow();
    expect(() => ref.current!.scrollToDate("2025-01-10")).not.toThrow();
  });
});

describe("a host page that switches color-scheme with its own attribute", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-bs-theme");
    document.head.innerHTML = "";
  });

  it("repaints the chart", async () => {
    document.head.innerHTML = "<style>html[data-bs-theme=dark] { color-scheme: dark }</style>";
    const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS }));
    const theme = () => host.querySelector<HTMLElement>(".gantt-container")!.dataset.theme;
    expect(theme()).toBe("light");

    await act(async () => document.documentElement.setAttribute("data-bs-theme", "dark"));

    expect(theme()).toBe("dark");
  });
});

describe("setScale on a timeline shorter than the viewport", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps the scroll position when the old view had no date at its centre", async () => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1224);
    const { set } = Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft")!;
    vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(function (this: Element, px) {
      set!.call(this, Math.max(0, px));
    });
    const ref = createRef<GanttHandle>();
    await render(
      createElement(Gantt, {
        tasks: [{ ...TWO_TASKS[0], startDate: "2026-02-12", endDate: "2026-02-20" }],
        defaultScale: "quarter",
        visibleStart: "2026-02-10",
        visibleEnd: "2026-04-30",
        ref,
      })
    );

    await act(async () => ref.current!.setScale("week"));

    expect(ref.current!.getScrollElement()!.scrollLeft).toBe(0);
  });
});

describe("Escape during a gesture", () => {
  it.each([
    ["a link drag", '.gantt-task-bar[data-task-id="a"] .gantt-link-handle.end', "crosshair"],
    ["a row drag", ".gantt-grid-grip", "grabbing"],
  ])("cancels %s and leaves the detail panel open", async (_, handle, cursor) => {
    const { host } = await render(
      createElement(Gantt, { tasks: TWO_TASKS, showDetail: true, showTaskList: true, allowReorder: true })
    );
    await click(host.querySelector('.gantt-task-bar[data-task-id="a"]')!);
    await pointer("pointerdown", host.querySelector(handle)!, 100, 10);
    await pointer("pointermove", document, 140, 10);
    expect(document.body.style.cursor).toBe(cursor);

    await keydown("Escape", document.body, { cancelable: true });

    expect(document.body.style.cursor).toBe("");
    expect(host.querySelector(".gantt-detail-open")).not.toBeNull();
  });
});

describe("the click a browser sends after a cancelled link drag", () => {
  afterEach(() => vi.restoreAllMocks());

  it("leaves the detail panel open", async () => {
    let captured = false;
    vi.spyOn(Element.prototype, "setPointerCapture").mockImplementation(() => {
      captured = true;
    });
    vi.spyOn(Element.prototype, "releasePointerCapture").mockImplementation(() => {
      captured = false;
    });
    const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS, showDetail: true }));
    await click(host.querySelector('.gantt-task-bar[data-task-id="a"]')!);
    const dot = host.querySelector('[data-task-id="a"] .gantt-link-handle.end')!;
    await pointer("pointerdown", dot, 100, 10);
    await pointer("pointermove", document, 140, 10);
    await keydown("Escape", document.body, { cancelable: true });
    await pointer("pointerup", document, 140, 10);
    await click(captured ? dot : host.querySelector(".gantt-content")!);

    expect(host.querySelector(".gantt-detail-open")).not.toBeNull();
  });
});

describe("a link dropped after the host re-rendered", () => {
  it("calls the callbacks passed last", async () => {
    const first = { onDependencyCreate: vi.fn(), onTasksChange: vi.fn() };
    const latest = { onDependencyCreate: vi.fn(), onTasksChange: vi.fn() };
    const element = (callbacks: typeof first) =>
      createElement(Gantt, { tasks: TWO_TASKS, rowHeight: ROW_HEIGHT, ...callbacks });
    const { host, rerender } = await render(element(first));
    const layOut = (selector: string, rect: DOMRect) => {
      host.querySelector(selector)!.getBoundingClientRect = () => rect;
    };
    layOut(".gantt-scroll-container", new DOMRect(0, 0, 1000, 600));
    layOut(".gantt-content", new DOMRect(0, HEADER_HEIGHT, 1000, 500));
    const target = host.querySelector<HTMLElement>('.gantt-task-bar[data-task-id="b"]')!;
    const x = parseFloat(target.style.left) + 5;
    const y = HEADER_HEIGHT + ROW_HEIGHT * 1.5;

    await pointer("pointerdown", host.querySelector('[data-task-id="a"] .gantt-link-handle.end')!, 10, 90);
    await pointer("pointermove", document, x, y);
    await rerender(element(latest));
    await pointer("pointerup", document, x, y);

    expect([first.onDependencyCreate, first.onTasksChange].map((fn) => fn.mock.calls.length)).toEqual([0, 0]);
    expect([latest.onDependencyCreate, latest.onTasksChange].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
  });
});

describe("the task list", () => {
  it("makes a task name a button only when a row click does something", async () => {
    const names = async (props: GanttProps) => {
      const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS, showTaskList: true, ...props }));
      return [...host.querySelectorAll('.gantt-grid [role="button"]')].map((button) => button.textContent);
    };
    expect(await names({})).toEqual([]);
    expect(await names({ selectable: false, onTaskSelect: () => {} })).toEqual([]);
    expect(await names({ onTaskClick: () => {} })).toEqual(["A", "B"]);
  });

  it("lets the browser move focus to a pressed grip, which commits an open panel field", async () => {
    const { host } = await render(createElement(Gantt, { tasks: TWO_TASKS, showTaskList: true, allowReorder: true }));
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    await dispatch(host.querySelector("button.gantt-grid-grip")!, press);

    expect(press.defaultPrevented).toBe(false);
  });

  it("does not click the row when only its grip is pressed", async () => {
    const onTaskClick = vi.fn();
    const { host } = await render(
      createElement(Gantt, { tasks: TWO_TASKS, showTaskList: true, allowReorder: true, onTaskClick })
    );
    await click(host.querySelector(".gantt-grid-grip")!);
    expect(onTaskClick).not.toHaveBeenCalled();
    await click(host.querySelector(".gantt-grid-row")!);
    expect(onTaskClick).toHaveBeenCalledTimes(1);
  });

  it("scrolls to a bar that is out of view when its row is clicked", async () => {
    const far = { ...TWO_TASKS[1], startDate: "2025-11-03", endDate: "2025-11-09" };
    const { host } = await render(
      createElement(Gantt, { tasks: [TWO_TASKS[0], far], showTaskList: true, selectable: true })
    );
    const scroller = host.querySelector(".gantt-scroll-container")!;
    Object.defineProperty(scroller, "clientWidth", { value: 800 });
    const opening = scroller.scrollLeft;
    const [near, away] = host.querySelectorAll(".gantt-grid-row");

    await click(near);
    expect(scroller.scrollLeft).toBe(opening);
    await click(away);
    const bar = host.querySelector<HTMLElement>('.gantt-task-bar[data-task-id="b"]')!;
    expect(scroller.scrollLeft).toBe(parseFloat(bar.style.left) - OPENING_LEAD_PX);
  });
});

describe("a milestone", () => {
  it("is a leaf task that ends when it starts", async () => {
    const at = { startDate: "2025-01-06", endDate: "2025-01-06" };
    const { host } = await render(
      createElement(Gantt, {
        hierarchy: true,
        tasks: [
          { ...TWO_TASKS[0], ...at },
          { ...TWO_TASKS[1], ...at, progress: 50, parentId: "a", sequence: "1.1" },
          { ...TWO_TASKS[1], id: "c", sequence: "3" },
        ],
      })
    );
    const milestones = [...host.querySelectorAll<HTMLElement>(".gantt-milestone")];
    expect(milestones.map((bar) => bar.dataset.taskId)).toEqual(["b"]);
    expect(milestones[0].querySelector(".gantt-progress-fill")).toBeNull();

    await pointer("pointerdown", milestones[0], 10, 10);
    await pointer("pointermove", document, 90, 10);
    const dragged = host.querySelector<HTMLElement>(".gantt-task-bar.dragging.gantt-milestone")!;
    expect(dragged.classList.contains("no-resize")).toBe(true);
  });
});
