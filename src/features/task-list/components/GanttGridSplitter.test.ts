// @vitest-environment happy-dom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_GRID_WIDTH } from "shared/constants";
import { dispatch, pointer, render } from "shared/testing/dom";
import GanttGridSplitter from "./GanttGridSplitter";

const CHART_WIDTH = 600;

afterEach(() => vi.restoreAllMocks());

async function mountSplitter(width: number) {
  const onWidthChange = vi.fn<(width: number) => void>();
  const { host, rerender } = await render(
    createElement(
      "div",
      null,
      createElement(
        "div",
        { className: "gantt-grid" },
        createElement(
          "div",
          { className: "gantt-grid-row" },
          createElement("span", { className: "gantt-grid-cell-text" }, "A long task name")
        )
      ),
      createElement(GanttGridSplitter, { width, onWidthChange })
    )
  );
  const splitter = host.querySelector<HTMLElement>(".gantt-grid-splitter")!;
  vi.spyOn(splitter.parentElement!, "clientWidth", "get").mockReturnValue(CHART_WIDTH);
  return { host, rerender, splitter, onWidthChange, lastWidth: () => onWidthChange.mock.lastCall![0] };
}

async function drag(width: number, fromX: number, toX: number) {
  const { splitter, lastWidth } = await mountSplitter(width);
  await pointer("pointerdown", splitter, fromX, 0);
  await pointer("pointermove", splitter, toX, 0);
  await pointer("pointerup", splitter, toX, 0);
  return lastWidth();
}

describe("splitter stays inside the chart", () => {
  it("stops a drag released past the right edge short of it", async () => {
    expect(await drag(DEFAULT_GRID_WIDTH, DEFAULT_GRID_WIDTH, 1000)).toBeLessThan(CHART_WIDTH - 5);
  });

  it("stops a fit to a long task name short of the right edge", async () => {
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 575, 0));
    const { splitter, lastWidth } = await mountSplitter(DEFAULT_GRID_WIDTH);
    await dispatch(splitter, new MouseEvent("dblclick", { bubbles: true }));

    expect(lastWidth()).toBeLessThan(CHART_WIDTH - 5);
    expect(lastWidth()).toBeGreaterThan(DEFAULT_GRID_WIDTH);
  });

  it("draws the handle inside the chart even when the chart narrowed under a wide pane", () => {
    const html = renderToStaticMarkup(
      createElement(GanttGridSplitter, { width: 800, onWidthChange: () => {} })
    );
    expect(html).toMatch(/left:min\(798px, 100% - \d+px\)/);
  });

  it("starts a drag on that handle from where it is drawn", async () => {
    const drawnAt = await drag(800, 0, 0);
    expect(drawnAt).toBeLessThan(CHART_WIDTH - 5);
    expect(await drag(800, 500, 490)).toBe(drawnAt - 10);
  });
});

describe("a splitter drag that is interrupted", () => {
  it("stops resizing once the task list is gone", async () => {
    const { splitter, rerender, onWidthChange } = await mountSplitter(DEFAULT_GRID_WIDTH);
    await pointer("pointerdown", splitter, 220, 0);
    await rerender(createElement("div"));
    await pointer("pointermove", document, 300, 0);

    expect(onWidthChange).not.toHaveBeenCalled();
  });
});
