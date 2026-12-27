// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Gantt from "Gantt";
import type { Task } from "core/types";
import { HOVER_CARD_DELAY_MS } from "shared/constants";
import { click, dispatch, keydown, pointer, render } from "shared/testing/dom";

const PAGE_WIDTH = 1000;
const CARD = { width: 180, height: 70 };
const BAR_HEIGHT = 28;

const task: Task = {
  id: "a",
  name: "Migration",
  parentId: null,
  sequence: "1",
  startDate: "2026-01-05",
  endDate: "2026-06-30",
  progress: 40,
};

beforeEach(() => {
  HTMLElement.prototype.showPopover = () => {};
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(PAGE_WIDTH);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(CARD.width);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(CARD.height);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function hoverBar(pointerX: number, barTop: number, pointerType = "mouse") {
  const { host } = await render(createElement(Gantt, { tasks: [task] }));
  const bar = host.querySelector<HTMLElement>(".gantt-task-bar")!;
  bar.getBoundingClientRect = () => new DOMRect(-400, barTop, 3000, BAR_HEIGHT);
  await dispatch(bar, new PointerEvent("pointerover", { bubbles: true, clientX: pointerX, pointerType }));
  await act(async () => vi.advanceTimersByTime(HOVER_CARD_DELAY_MS));
  return () => host.querySelector<HTMLElement>(".gantt-bar-tooltip");
}

describe("the hover card", () => {
  it.each([
    ["starts at the pointer, below a bar longer than the page", 300, 100, 600, { left: "300px", top: "136px" }],
    ["moves left to stay on the page", 950, 100, 600, { left: "812px", top: "136px" }],
    ["opens above a bar near the bottom of the page", 300, 560, 600, { left: "300px", top: "482px" }],
    ["keeps its top on a page too short for it", 300, 50, 120, { left: "300px", top: "8px" }],
  ])("%s", async (_, pointerX, barTop, pageHeight, expected) => {
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(pageHeight);
    const card = await hoverBar(pointerX, barTop);
    const { left, top } = card()!.style;
    expect({ left, top }).toEqual(expected);
  });

  it("shows the name, the dates, the length and the progress until Escape", async () => {
    const card = await hoverBar(300, 100);
    expect([...card()!.children].map((line) => line.textContent)).toEqual([
      "Migration",
      "Jan 5, 2026 → Jun 30, 2026",
      "176d · 40%",
    ]);

    await keydown("Escape");
    expect(card()).toBeNull();
  });

  it("closes on a click, so it never covers what the click opened", async () => {
    const card = await hoverBar(300, 100);
    await click(document.querySelector(".gantt-task-bar")!);
    expect(card()).toBeNull();
  });

  it("stays away for the whole drag, also back at the press point", async () => {
    const card = await hoverBar(300, 100);
    await pointer("pointerdown", document.querySelector(".gantt-task-bar")!, 300, 110);
    await pointer("pointermove", document, 400, 110);
    await pointer("pointermove", document, 300, 110);
    expect(card()).toBeNull();
  });

  it("stays away on touch, where it would cover what the tap opened", async () => {
    const card = await hoverBar(300, 100, "touch");
    expect(card()).toBeNull();
  });
});

it("lifts the bar the mouse moved onto, not the one it left", async () => {
  const tasks = [task, { ...task, id: "b", sequence: "2" }];
  const { host } = await render(createElement(Gantt, { tasks }));
  const [a, b] = host.querySelectorAll(".gantt-task-bar");
  const mouse = { bubbles: true, pointerType: "mouse" };

  await dispatch(a, new PointerEvent("pointerover", mouse));
  await dispatch(a, new PointerEvent("pointerout", { ...mouse, relatedTarget: b }));

  expect([a, b].map((bar) => bar.classList.contains("hovered"))).toEqual([false, true]);
});
