import { RefObject, useLayoutEffect, useRef } from "react";
import dayjs from "core/dates";
import { GanttBarOptions } from "shared/types";
import { isMilestone, normalizeProgress, TaskTransformed } from "shared/task";
import { formatDuration } from "shared/utils/i18n";

const GAP = 8;

interface GanttHoverCardProps {
  task: TaskTransformed;
  formatDate: GanttBarOptions["tooltip"];
  pointerXRef: RefObject<number>;
}

/** Shown in the top layer, where the chart's scroll box cannot cut it off. Without popover support the stylesheet keeps it below the bar. */
export default function GanttHoverCard({ task, formatDate, pointerXRef }: GanttHoverCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const card = cardRef.current!;
    if (!card.showPopover) return;
    card.showPopover();
    const bar = card.parentElement!.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const zoom = card.currentCSSZoom ?? 1;
    const height = card.offsetHeight * zoom;
    const maxLeft = clientWidth - card.offsetWidth * zoom - GAP;
    const below = bar.bottom + GAP;
    const above = bar.top - GAP - height;
    card.style.left = `${Math.max(GAP, Math.min(pointerXRef.current, maxLeft)) / zoom}px`;
    card.style.top = `${(below + height > clientHeight ? Math.max(GAP, above) : below) / zoom}px`;
  }, [pointerXRef]);

  const start = dayjs(task.startDate);
  const end = dayjs(task.endDate);
  const milestone = isMilestone(task);
  const progress = normalizeProgress(task.progress);

  return (
    <div ref={cardRef} popover="manual" className="gantt-bar-tooltip">
      <span className="gantt-tooltip-name">{task.name}</span>
      <span className="gantt-tooltip-meta">
        {milestone ? formatDate(start) : `${formatDate(start)} → ${formatDate(end)}`}
      </span>
      {!milestone && (
        <span className="gantt-tooltip-meta">
          {formatDuration(end.valueOf() - start.valueOf())}
          {progress !== null ? ` · ${progress}%` : ""}
        </span>
      )}
    </div>
  );
}
