// @vitest-environment happy-dom
import { act, createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Gantt from "Gantt";
import type { Task } from "core/types";
import { render } from "shared/testing/dom";

const resizeCallbacks = new Set<() => void>();
let height = 0;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private callback: () => void) {}
      observe() {
        resizeCallbacks.add(this.callback);
      }
      disconnect() {
        resizeCallbacks.delete(this.callback);
      }
    }
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => (height ? 900 : 0));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resizeCallbacks.clear();
});

const resizeTo = async (next: number) => {
  height = next;
  await act(async () => resizeCallbacks.forEach((callback) => callback()));
};

const plan = (count: number): Task[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${i}`,
    name: `Task ${i}`,
    parentId: null,
    sequence: `${i + 1}`,
    startDate: "2026-01-05",
    endDate: "2026-01-09",
  }));

it("keeps the visible rows when the chart is hidden, instead of rendering all of them", async () => {
  height = 400;
  const { host, rerender } = await render(createElement(Gantt, { tasks: plan(500) }));
  const bars = () => host.querySelectorAll(".gantt-task-bar").length;
  const visible = bars();
  expect(visible).toBeLessThan(50);

  await resizeTo(0);
  expect(bars()).toBe(visible);

  await rerender(createElement(Gantt, { tasks: plan(3) }));
  expect(bars()).toBe(3);

  await rerender(createElement(Gantt, { tasks: plan(500) }));
  await resizeTo(400);
  expect(bars()).toBe(visible);
});
