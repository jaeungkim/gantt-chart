import { RefObject, useEffect, useState } from "react";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { GanttBottomRowCell, GanttRangeExtension, GanttScaleKey } from "shared/types";
import { extendRangeForScroll, NO_RANGE_EXTENSION } from "features/timeline/utils/viewport";

interface UseGanttRangeExtensionParams {
  enabled: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  selectedScale: GanttScaleKey;
  bottomRowCells: GanttBottomRowCell[];
  totalWidth: number;
  viewportInsetPx: number;
  pinnedStart: boolean;
  pinnedEnd: boolean;
}

export function useGanttRangeExtension({
  enabled,
  scrollRef,
  selectedScale,
  bottomRowCells,
  totalWidth,
  viewportInsetPx,
  pinnedStart,
  pinnedEnd,
}: UseGanttRangeExtensionParams): GanttRangeExtension {
  const [extension, setExtension] = useState<{
    scale: GanttScaleKey;
    value: GanttRangeExtension;
  }>({ scale: selectedScale, value: NO_RANGE_EXTENSION });

  const active =
    extension.scale === selectedScale ? extension.value : NO_RANGE_EXTENSION;

  const latestRef = useLatestRef({ selectedScale, bottomRowCells, totalWidth, viewportInsetPx, active });

  useEffect(() => {
    if (!enabled) return;

    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const checkEdges = () => {
      const latest = latestRef.current;
      const tickCount = latest.bottomRowCells.length;
      if (!tickCount || latest.totalWidth <= 0) return;

      const next = extendRangeForScroll({
        current: latest.active,
        scrollLeft: scrollEl.scrollLeft,
        viewportPx: scrollEl.clientWidth - latest.viewportInsetPx,
        totalPx: latest.totalWidth,
        pxPerTick: latest.totalWidth / tickCount,
        canExtend: { before: !pinnedStart, after: !pinnedEnd },
      });
      if (!next) return;

      latest.active = next;
      setExtension({ scale: latest.selectedScale, value: next });
    };

    checkEdges();
    scrollEl.addEventListener("scroll", checkEdges, { passive: true });
    return () => scrollEl.removeEventListener("scroll", checkEdges);
  }, [enabled, bottomRowCells, pinnedStart, pinnedEnd, scrollRef, latestRef]);

  return active;
}
