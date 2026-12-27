// @vitest-environment happy-dom
import { act, createElement, createRef, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import Gantt from "./Gantt";
import type { GanttHandle, GanttProps } from "./props";
import type { Task } from "core/types";
import { HEADER_HEIGHT } from "shared/constants";
import { click, keydown, pointer, render } from "shared/testing/dom";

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

describe("setScale on a timeline shorter than the viewport", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps the scroll position when the old view had no date at its centre", async () => {
    const scrolled = new WeakMap<Element, number>();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1224);
    vi.spyOn(Element.prototype, "scrollLeft", "get").mockImplementation(function (this: Element) {
      return scrolled.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(function (this: Element, px) {
      scrolled.set(this, Math.max(0, px));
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
    const x = Number(/translateX\(([\d.]+)px\)/.exec(target.style.transform)![1]) + 5;
    const y = HEADER_HEIGHT + ROW_HEIGHT * 1.5;

    await pointer("pointerdown", host.querySelector('[data-task-id="a"] .gantt-link-handle.end')!, 10, 90);
    await pointer("pointermove", document, x, y);
    await rerender(element(latest));
    await pointer("pointerup", document, x, y);

    expect([first.onDependencyCreate, first.onTasksChange].map((fn) => fn.mock.calls.length)).toEqual([0, 0]);
    expect([latest.onDependencyCreate, latest.onTasksChange].map((fn) => fn.mock.calls.length)).toEqual([1, 1]);
  });
});
