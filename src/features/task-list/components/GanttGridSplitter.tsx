import { MAX_GRID_WIDTH, MIN_GRID_WIDTH } from "shared/constants";

const MIN_TIMELINE_PX = 40;
const CELL_RIGHT_PADDING_PX = 10;

interface GanttGridSplitterProps {
  width: number;
  onWidthChange: (width: number) => void;
}

export default function GanttGridSplitter({
  width,
  onWidthChange,
}: GanttGridSplitterProps) {
  const clampWidth = (next: number, availablePx = Infinity) =>
    Math.min(
      MAX_GRID_WIDTH,
      availablePx - MIN_TIMELINE_PX,
      Math.max(MIN_GRID_WIDTH, next)
    );

  const onPointerDown: React.PointerEventHandler<HTMLDivElement> = (e) => {
    if (!e.isPrimary || e.button !== 0) return;

    const splitter = e.currentTarget;
    const startX = e.clientX;
    const availablePx = splitter.parentElement?.clientWidth;
    const startWidth = clampWidth(width, availablePx);
    splitter.setPointerCapture(e.pointerId);

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== e.pointerId) return;
      onWidthChange(
        clampWidth(startWidth + moveEvent.clientX - startX, availablePx)
      );
    };

    const handlePointerUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== e.pointerId) return;
      splitter.removeEventListener("pointermove", handlePointerMove);
      splitter.removeEventListener("pointerup", handlePointerUp);
      splitter.removeEventListener("pointercancel", handlePointerUp);
    };

    splitter.addEventListener("pointermove", handlePointerMove);
    splitter.addEventListener("pointerup", handlePointerUp);
    splitter.addEventListener("pointercancel", handlePointerUp);
  };

  const fitToContent = (splitter: HTMLElement) => {
    const main = splitter.parentElement;
    if (!main) return;
    const texts = main.querySelectorAll<HTMLElement>(".gantt-grid-cell-text");
    if (!texts.length) return;
    const grid = main.querySelector<HTMLElement>(".gantt-grid");
    if (!grid) return;
    const visualPerLayoutPx =
      grid.getBoundingClientRect().width / grid.offsetWidth || 1;
    const range = document.createRange();
    let fit = 0;
    texts.forEach((text) => {
      const row = text.closest(".gantt-grid-row");
      if (!row) return;
      range.selectNodeContents(text);
      const textWidth = range.getBoundingClientRect().width;
      const prefix =
        text.getBoundingClientRect().left - row.getBoundingClientRect().left;
      let needed = prefix + textWidth;
      for (
        let sibling = text.nextElementSibling;
        sibling;
        sibling = sibling.nextElementSibling
      )
        needed += sibling.getBoundingClientRect().width;
      fit = Math.max(fit, needed);
    });
    onWidthChange(
      clampWidth(
        Math.ceil(fit / visualPerLayoutPx + CELL_RIGHT_PADDING_PX) + 1,
        main.clientWidth
      )
    );
  };

  return (
    <div
      className="gantt-grid-splitter"
      style={{ left: `min(${width - 2}px, 100% - ${MIN_TIMELINE_PX + 2}px)` }}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => fitToContent(e.currentTarget)}
    />
  );
}
