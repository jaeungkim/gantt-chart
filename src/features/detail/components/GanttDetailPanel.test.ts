// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Gantt from "Gantt";
import type { Task } from "core/types";
import { OPENING_LEAD_PX } from "shared/constants";
import { click, dispatch, keydown, pointer, render } from "shared/testing/dom";
import { stylesheet } from "shared/utils/stylesheet.test-utils";

type GanttProps = ComponentProps<typeof Gantt>;

const tasks: Task[] = [
  {
    id: "build",
    name: "Build",
    parentId: null,
    sequence: "1",
    startDate: "2026-09-08T00:00:00.000Z",
    endDate: "2026-09-18T00:00:00.000Z",
    progress: 40,
    dependencies: [{ targetId: "design", type: "FS" }],
  },
  {
    id: "design",
    name: "Design",
    parentId: null,
    sequence: "2",
    startDate: "2026-09-01T00:00:00.000Z",
    endDate: "2026-09-07T00:00:00.000Z",
  },
];

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const settle = () => act(async () => vi.advanceTimersByTime(1000));

const chartProps = (props: Partial<GanttProps>): GanttProps => ({
  tasks,
  showDetail: true,
  ...props,
});

async function openPanel(props: Partial<GanttProps> = {}) {
  const onDetailChange = vi.fn();
  const onTasksChange = vi.fn();
  const { host } = await render(
    createElement(Gantt, chartProps({ onDetailChange, onTasksChange, ...props }))
  );
  await click(host.querySelector('.gantt-task-bar[data-task-id="build"]')!);
  await settle();
  const closes = () => onDetailChange.mock.calls.filter(([task]) => task === null).length;
  return { host, onDetailChange, onTasksChange, closes };
}

const panel = (host: Element) => host.querySelector<HTMLElement>("aside.gantt-detail");

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function skipKeydownListenersRemovedMidDispatch() {
  const add = document.addEventListener.bind(document);
  const remove = document.removeEventListener.bind(document);
  const live = new Map<EventListenerOrEventListenerObject, EventListener>();
  vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
    if (type !== "keydown" || !listener) return add(type, listener, options);
    const guarded: EventListener = (event) => {
      if (live.get(listener) !== guarded) return;
      if (typeof listener === "function") listener(event);
      else listener.handleEvent(event);
    };
    live.set(listener, guarded);
    add(type, guarded, options);
  });
  vi.spyOn(document, "removeEventListener").mockImplementation((type, listener, options) => {
    if (type !== "keydown" || !listener) return remove(type, listener, options);
    remove(type, live.get(listener) ?? listener, options);
    live.delete(listener);
  });
}

describe("Escape in a field", () => {
  it("reverts an edited text, date or range field and leaves the panel open, with React's root on the document", async () => {
    const onDetailChange = vi.fn();
    const page = document.documentElement;
    const root = createRoot(document as unknown as Element);
    try {
      await act(async () => root.render(createElement(Gantt, chartProps({ onDetailChange }))));
      await click(document.querySelector('.gantt-task-bar[data-task-id="build"]')!);
      await settle();
      const aside = document.querySelector("aside")!;

      for (const [inputType, edit] of [["text", "Ship"], ["date", "2025-06-01"], ["range", "90"]]) {
        const field = aside.querySelector<HTMLInputElement>(`input[type="${inputType}"]`)!;
        const saved = field.value;
        await type(field, edit);
        await keydown("Escape", field);
        expect(field.value).toBe(saved);
      }

      expect(onDetailChange.mock.calls.map(([task]) => task?.id ?? null)).toEqual(["build"]);
    } finally {
      await act(async () => root.unmount());
      // React 18 empties a document it is mounted on.
      document.replaceChildren(page);
    }
  });

  it.each(["text", "date", "range"])("closes the panel when a %s field has nothing to revert", async (inputType) => {
    const { host, closes } = await openPanel();
    const field = host.querySelector(`aside input[type="${inputType}"]`)!;
    const onPageKeyDown = vi.fn();
    document.body.addEventListener("keydown", onPageKeyDown, { once: true });

    await keydown("Escape", field, { repeat: true });
    expect(onPageKeyDown).not.toHaveBeenCalled();
    expect(closes()).toBe(0);

    await keydown("Escape", field);
    expect(closes()).toBe(1);
  });
});

describe("opening", () => {
  it("opens on a bar click, showing the task and what it depends on", async () => {
    const { host } = await openPanel();

    expect({
      open: panel(host)?.classList.contains("gantt-detail-open"),
      name: host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')?.value,
      dependsOn: host.querySelector(".gantt-detail-deps")?.textContent,
    }).toEqual({ open: true, name: "Build", dependsOn: "FSDesign" });
  });
});

describe("Escape", () => {
  it("closes the panel when no field has focus", async () => {
    const { host, closes } = await openPanel();

    await keydown("Escape");
    await settle();

    expect({ closes: closes(), panel: panel(host) }).toEqual({ closes: 1, panel: null });
  });

  it("still closes the panel when a host listener re-renders the chart mid-dispatch", async () => {
    const closes: unknown[] = [];
    const element = () =>
      createElement(
        Gantt,
        chartProps({ onDetailChange: (task) => void (task === null && closes.push(task)) })
      );
    skipKeydownListenersRemovedMidDispatch();
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    const rerenderMidDispatch = () => flushSync(() => root.render(element()));
    document.addEventListener("keydown", rerenderMidDispatch);
    try {
      await act(async () => root.render(element()));
      await click(host.querySelector('.gantt-task-bar[data-task-id="build"]')!);
      await settle();

      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

      expect(closes).toHaveLength(1);
    } finally {
      Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
      document.removeEventListener("keydown", rerenderMidDispatch);
      await act(async () => root.unmount());
      vi.restoreAllMocks();
    }
  });

});

describe("closing", () => {
  it("closes on the Close button", async () => {
    const { host, closes } = await openPanel();

    await click(host.querySelector('button[aria-label="Close"]')!);
    await settle();

    expect({ closes: closes(), panel: panel(host) }).toEqual({ closes: 1, panel: null });
  });
});

describe("Enter in a field", () => {
  it("cancels the implicit submission of a host form around the chart", async () => {
    const { host } = await openPanel();
    const fields = [
      ...host.querySelectorAll<HTMLInputElement>('aside input:not([type="range"])'),
    ];
    expect(fields).toHaveLength(3);

    for (const field of fields) {
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      await dispatch(field, event);
      expect(event.defaultPrevented).toBe(true);
    }
  });
});

describe("editing", () => {
  it("sends a renamed task to onTasksChange when the name field loses focus", async () => {
    const { host, onTasksChange } = await openPanel();
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')!;

    await type(name, "Ship");
    await dispatch(name, new FocusEvent("focusout", { bubbles: true }));

    expect(onTasksChange.mock.lastCall?.[0].map((task: Task) => task.name)).toEqual([
      "Ship",
      "Design",
    ]);
  });

  it("saves a name on Enter and puts the old one back on Escape", async () => {
    const { host, onTasksChange } = await openPanel();
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')!;

    await type(name, "Ship");
    await keydown("Escape", name);
    expect(name.value).toBe("Build");
    expect(onTasksChange).not.toHaveBeenCalled();

    await type(name, "Ship");
    await keydown("Enter", name);
    expect(onTasksChange.mock.lastCall?.[0][0].name).toBe("Ship");
  });

  it("saves the start, the end and the progress to their own fields", async () => {
    const { host, onTasksChange } = await openPanel();
    const [start, end] = host.querySelectorAll<HTMLInputElement>('aside input[type="date"]');
    const progress = host.querySelector<HTMLInputElement>('aside input[type="range"]')!;
    const saved = () => onTasksChange.mock.lastCall?.[0][0];
    const dates = () => [saved().startDate.slice(0, 10), saved().endDate.slice(0, 10)];

    await type(start, "2026-09-03");
    await keydown("Enter", start);
    expect(dates()).toEqual(["2026-09-03", "2026-09-18"]);

    await type(end, "2026-09-22");
    await keydown("Enter", end);
    expect(dates()).toEqual(["2026-09-03", "2026-09-22"]);

    await type(progress, "70");
    await pointer("pointerup", progress, 0, 0);
    expect(saved()).toMatchObject({ progress: 70 });
  });

  it("hands the panel to renderDetail, which can save and close", async () => {
    const { host, onTasksChange, closes } = await openPanel({
      renderDetail: ({ task, update, close }) => [
        createElement("button", { key: "save", onClick: () => update({ name: `${task.name}!` }) }),
        createElement("button", { key: "close", onClick: close }),
      ],
    });
    const [save, close] = panel(host)!.querySelectorAll("button");

    await click(save);
    expect(onTasksChange.mock.lastCall?.[0][0].name).toBe("Build!");
    await click(close);
    expect(closes()).toBe(1);
  });

  it("shows the fields as text with no inputs while the chart is read-only", async () => {
    const { host } = await openPanel({ readOnly: true });

    expect({
      inputs: panel(host)?.querySelectorAll("input").length,
      title: panel(host)?.querySelector("h2.gantt-detail-title")?.textContent,
    }).toEqual({ inputs: 0, title: "Build" });
  });
});

describe("accessible names", () => {
  it("names the icon-only close button and the task name input", async () => {
    const { host } = await openPanel();

    expect({
      close: host.querySelector("button.gantt-detail-close")?.getAttribute("aria-label"),
      name: host.querySelector("input.gantt-detail-title")?.getAttribute("aria-label"),
    }).toEqual({ close: "Close", name: "Task name" });
  });
});

describe("an uncommitted draft", () => {
  it.each(["Enter", "Escape"])("is left alone by an %s that belongs to an IME composition", async (key) => {
    const { host, onTasksChange, closes } = await openPanel();
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')!;

    await type(name, "\uC548\uB140");
    await keydown(key, name, { cancelable: true, isComposing: true });

    expect(onTasksChange).not.toHaveBeenCalled();
    expect(name.value).toBe("\uC548\uB140");
    expect(closes()).toBe(0);
  });

  it.each([true, false])("keeps its Escape from the page around the chart (composing: %s)", async (isComposing) => {
    const { host } = await openPanel();
    const onPageKeyDown = vi.fn();
    document.body.addEventListener("keydown", onPageKeyDown, { once: true });

    const name = host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')!;
    await type(name, "Ship");
    await keydown("Escape", name, { isComposing });
    expect(onPageKeyDown).not.toHaveBeenCalled();
  });

  it("survives an IME's Escape in an input outside the chart", async () => {
    const { closes } = await openPanel();
    const search = document.body.appendChild(document.createElement("input"));

    await keydown("Escape", search, { isComposing: true });
    expect(closes()).toBe(0);

    await keydown("Escape", search);
    expect(closes()).toBe(1);
  });

  it("stays saved when the app renders the change with flushSync", async () => {
    const { host, onTasksChange } = await openPanel();
    const name = host.querySelector<HTMLInputElement>('input[aria-label="Task name"]')!;
    onTasksChange.mockImplementation(() => flushSync(() => {}));

    await type(name, "Alpha");
    await keydown("Enter", name);
    expect(name.value).toBe("Alpha");

    await dispatch(name, new FocusEvent("focusout", { bubbles: true }));
    expect(onTasksChange.mock.lastCall![0][0].name).toBe("Alpha");
  });

  it("is not written to the task the panel switches to", async () => {
    const onTasksChange = vi.fn();
    const sameDates = [tasks[0], { ...tasks[0], id: "ship", name: "Ship", sequence: "3" }];
    const element = (detailTaskId: string) =>
      createElement(Gantt, chartProps({ tasks: sameDates, detailTaskId, onTasksChange }));
    const { host, rerender } = await render(element("build"));
    const start = () => host.querySelector<HTMLInputElement>('aside input[type="date"]')!;

    await type(start(), "2026-09-10");
    await rerender(element("ship"));
    await dispatch(start(), new FocusEvent("focusout", { bubbles: true }));

    expect(start().value).toBe("2026-09-08");
    expect(onTasksChange).not.toHaveBeenCalled();
  });
});

it("scrolls the open task's row out from under a panel docked below the chart", async () => {
  const { host } = await openPanel();
  const scroller = host.querySelector(".gantt-scroll-container")!;
  const aside = panel(host) as HTMLElement;
  Object.defineProperty(scroller, "clientHeight", { value: 90 });
  Object.defineProperty(aside, "offsetHeight", { value: 20 });
  const finishOpening = () => dispatch(aside, new Event("animationend", { bubbles: true }));

  await finishOpening();
  expect(scroller.scrollTop).toBe(0);
  aside.parentElement!.style.flexDirection = "column";
  await finishOpening();
  expect(scroller.scrollTop).toBe(21);
});

it("scrolls the open task's bar out from under a panel docked beside the chart", async () => {
  const { host } = await openPanel();
  const scroller = host.querySelector(".gantt-scroll-container")!;
  const aside = panel(host) as HTMLElement;
  const barLeft = parseFloat(host.querySelector<HTMLElement>('.gantt-task-bar[data-task-id="build"]')!.style.left);
  Object.defineProperty(aside, "offsetWidth", { value: 320 });
  Object.defineProperty(scroller, "clientWidth", { value: barLeft - 100 });
  Object.defineProperty(scroller, "clientHeight", { value: 400 });
  scroller.scrollLeft = 0;
  const finishOpening = () => dispatch(aside, new Event("animationend", { bubbles: true }));

  scroller.scrollTop = 200;
  await finishOpening();
  expect(scroller.scrollLeft).toBe(0);
  scroller.scrollTop = 0;
  await finishOpening();
  expect(scroller.scrollLeft).toBe(barLeft - OPENING_LEAD_PX);
});

describe("a bar at the edge of a panel docked beside the chart", () => {
  const openBeside = async (pxInView: number, pxFromLeft = 0, endDate = tasks[0].endDate) => {
    const build = { ...tasks[0], endDate };
    const { host } = await openPanel({ tasks: [build, tasks[1]] });
    const scroller = host.querySelector(".gantt-scroll-container")!;
    const bar = host.querySelector<HTMLElement>('.gantt-task-bar[data-task-id="build"]')!;
    const barLeft = parseFloat(bar.style.left);
    const before = pxFromLeft ? barLeft - pxFromLeft : 0;
    Object.defineProperty(scroller, "clientWidth", { value: barLeft - before + pxInView });
    Object.defineProperty(scroller, "clientHeight", { value: 400 });
    scroller.scrollLeft = before;
    const finishOpening = () => dispatch(panel(host)!, new Event("animationend", { bubbles: true }));
    return { scroller, bar, before, scrolled: barLeft - OPENING_LEAD_PX, finishOpening };
  };

  it("is scrolled into view when only a sliver of it is left", async () => {
    const { scroller, scrolled, finishOpening } = await openBeside(20);
    await finishOpening();
    expect(scroller.scrollLeft).toBe(scrolled);
  });

  it.each([
    ["enough of it is left", 60, 0, "2026-09-18"],
    ["it is short and in view as a whole", 30, 0, "2026-09-09"],
    ["the timeline is too narrow for more of it", 20, 30, "2026-09-18"],
  ])("stays where it is when %s", async (_, pxInView, pxFromLeft, endDate) => {
    const { scroller, before, finishOpening } = await openBeside(pxInView, pxFromLeft, endDate);
    await finishOpening();
    expect(scroller.scrollLeft).toBe(before);
  });

  it("stays under the pointer when it is dragged before the panel has opened", async () => {
    const { scroller, bar, before, finishOpening } = await openBeside(20);
    await pointer("pointerdown", bar, 0, 100);
    await finishOpening();
    expect(scroller.scrollLeft).toBe(before);
    await pointer("pointerup", document, 0, 100);
  });

  it("is safe from the second click of a double click while the panel opens", () => {
    expect(stylesheet).toMatch(/\.gantt-detail-open \{[^}]*animation: gantt-detail-arm/);
    expect(stylesheet).toMatch(/@keyframes gantt-detail-arm \{\s*from \{\s*pointer-events: none;/);
  });
});

describe("from the keyboard", () => {
  it("opens on a task name in the list, takes focus, and gives it back on close", async () => {
    const { host } = await render(createElement(Gantt, chartProps({ showTaskList: true })));
    const name = [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((b) => b.textContent === "Build")!;

    name.focus();
    await dispatch(name, new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true }));
    expect(panel(host)).toBeNull();

    await keydown("Enter", name);
    await settle();
    expect(document.activeElement).toBe(panel(host));

    await click(host.querySelector('.gantt-task-bar[data-task-id="design"]')!);
    await settle();
    expect(document.activeElement).toBe(panel(host));

    await keydown("Escape");
    await settle();
    expect(panel(host)).toBeNull();
    expect(document.activeElement).toBe(name);
  });

  it("gives focus back when a field in renderDetail took it on opening", async () => {
    const renderDetail = () => createElement("input", { autoFocus: true, id: "custom" });
    const { host } = await render(createElement(Gantt, chartProps({ showTaskList: true, renderDetail })));
    const name = [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((b) => b.textContent === "Build")!;

    name.focus();
    await keydown("Enter", name);
    await settle();
    expect(document.activeElement?.id).toBe("custom");

    await keydown("Escape");
    await settle();
    expect(document.activeElement).toBe(name);
  });

  it("does not go back to that name once the mouse has opened another task", async () => {
    const { host } = await render(createElement(Gantt, chartProps({ showTaskList: true })));
    const name = [...host.querySelectorAll<HTMLElement>('[role="button"]')].find((b) => b.textContent === "Build")!;
    name.focus();
    await keydown("Enter", name);
    await settle();

    panel(host)!.blur();
    await click(host.querySelector('.gantt-task-bar[data-task-id="design"]')!);
    host.querySelector<HTMLElement>(".gantt-detail-close")!.focus();
    await click(host.querySelector(".gantt-detail-close")!);
    await settle();

    expect(panel(host)).toBeNull();
    expect(document.activeElement).not.toBe(name);
  });
});
