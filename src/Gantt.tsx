import GanttChartHeader from "features/timeline/components/GanttChartHeader";
import GanttDependencyArrows from "features/dependencies/components/GanttDependencyArrows";
import GanttDragGuides from "features/bars/components/GanttDragGuides";
import GanttGridSplitter from "features/task-list/components/GanttGridSplitter";
import GanttTaskAddRow from "features/task-list/components/GanttTaskAddRow";
import GanttTaskGrid from "features/task-list/components/GanttTaskGrid";
import GanttBarsLayer from "features/bars/components/GanttBarsLayer";
import GanttHolidayLabels from "features/timeline/components/GanttHolidayLabels";
import GanttNonWorkingLayer from "features/timeline/components/GanttNonWorkingLayer";
import GanttRowsLayer from "features/rows/components/GanttRowsLayer";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { useGanttCollapse } from "features/rows/hooks/useGanttCollapse";
import {
  defaultTaskDraft,
  useGanttDrawCreate,
} from "features/bars/hooks/useGanttDrawCreate";
import type { GanttTaskDraft } from "features/bars/types";
import { useGanttRowModel } from "features/rows/hooks/useGanttRowModel";
import { useGanttSelection } from "features/selection/hooks/useGanttSelection";
import GanttDetailPanel from "features/detail/components/GanttDetailPanel";
import { useGanttDetail } from "features/detail/hooks/useGanttDetail";
import { useGanttDetailSlide } from "features/detail/hooks/useGanttDetailSlide";
import { useGanttScrollApi } from "features/timeline/hooks/useGanttScrollApi";
import { useGanttTaskMove } from "features/task-list/hooks/useGanttTaskMove";
import { useGanttVirtualization } from "features/timeline/hooks/useGanttVirtualization";
import { useGanttRangeExtension } from "features/timeline/hooks/useGanttRangeExtension";
import { useGanttRangeReport } from "features/timeline/hooks/useGanttRangeReport";
import { useGanttScaleReport } from "features/timeline/hooks/useGanttScaleReport";
import { useGanttTimelineSync } from "features/timeline/hooks/useGanttTimelineSync";
import { useGanttWheelZoom } from "features/timeline/hooks/useGanttWheelZoom";
import { useResolvedTheme } from "shared/hooks/useResolvedTheme";
import { GanttStoreContext, useGanttStore, useGanttStoreApi } from "shared/context";
import { createGanttStore, snapshotTasks } from "shared/store";
import {
  DEFAULT_GRID_WIDTH,
  HEADER_HEIGHT,
  OPENING_LEAD_PX,
  resolveGeometry,
} from "shared/constants";
import {
  canCreateTasks,
  drawnWidth,
  GanttInteractionConfig,
  Task,
  TaskTransformed,
} from "shared/task";
import dayjs from "core/dates";
import { CALENDAR_DAYS, createWorkingCalendar } from "core/calendar";
import type { Dayjs } from "dayjs";
import {
  calculateDateOffsetPx,
  computeNonWorkingRanges,
  OFF_DAY_KEY,
} from "features/timeline/utils/geometry";
import { resolveFormatters } from "shared/utils/i18n";
import { indexHolidays, type NonWorkingDay } from "shared/utils/holidays";
import { GanttHandle, GanttProps } from './props';

const DEFAULT_HEIGHT = 600;
const DEFAULT_WIDTH = "100%";
const EMPTY_TASKS: Task[] = [];

/** Gantt chart component. Creates a store per instance, so two charts on one page cannot share state. */
const Gantt = /* @__PURE__ */ forwardRef<GanttHandle, GanttProps>(function Gantt(props, ref) {
  const [store] = useState(() => createGanttStore(props.defaultScale, props.tasks));

  return (
    <GanttStoreContext.Provider value={store}>
      <GanttChart {...props} forwardedRef={ref} />
    </GanttStoreContext.Provider>
  );
});

function GanttChart(
  props: GanttProps & { forwardedRef: React.ForwardedRef<GanttHandle> }
) {
  const {
    tasks = EMPTY_TASKS,
    onTasksChange,
    height = DEFAULT_HEIGHT,
    width = DEFAULT_WIDTH,
    rowHeight,
    barHeight,
    theme,
    className,
    style,
    showNonWorkingDays = true,
    workingWeekdays,
    holidays,
    initialScrollTo,
    visibleStart,
    visibleEnd,
    locale,
    formats,
    firstDayOfWeek,
    showTaskList = false,
    showRowNumbers = false,
    hierarchy = false,
    collapsedIds,
    defaultCollapsedIds,
    onCollapsedChange,
    workingCalendar = false,
    allowReorder,
    onTaskMove,
    onDependencyCreate,
    onDependencyDelete,
    onTaskCreate,
    onTaskClick,
    onTaskDoubleClick,
    onTaskSelect,
    selectable,
    renderDetail,
    showDetail,
    detailTaskId,
    onDetailChange,
    showTooltip,
    zoomOnWheel = false,
    infiniteScroll = false,
    onRangeChange,
    onScaleChange,
    autoScrollOnDrag = true,
    forwardedRef,
  } = props;

  const storeApi = useGanttStoreApi();
  const rawTasks = useGanttStore((store) => store.rawTasks);
  const transformedTasks = useGanttStore((store) => store.transformedTasks);
  const bottomRowCells = useGanttStore((store) => store.bottomRowCells);
  const selectedScale = useGanttStore((store) => store.selectedScale);

  const localeOptions = useMemo(
    () => ({ locale, formats, firstDayOfWeek }),
    [locale, formats, firstDayOfWeek]
  );
  const formatters = useMemo(
    () => resolveFormatters(selectedScale, localeOptions),
    [selectedScale, localeOptions]
  );

  const scrollRef = useRef<HTMLDivElement>(null);

  const interaction: GanttInteractionConfig = props;

  const geometry = useMemo(
    () => resolveGeometry(rowHeight, barHeight),
    [rowHeight, barHeight]
  );

  const [taskListWidth, setTaskListWidth] = useState(DEFAULT_GRID_WIDTH);
  const paneInset = showTaskList ? taskListWidth : 0;

  const collapse = useGanttCollapse({
    collapsedIds,
    defaultCollapsedIds,
    onCollapsedChange,
  });

  const { rows, tasks: rowTasks } = useGanttRowModel({
    tasks: transformedTasks,
    hierarchy,
    collapsedIds: collapse.collapsedIds,
  });

  useLayoutEffect(() => {
    storeApi.setState({ rowTasks });
  }, [rowTasks, storeApi]);

  const virtual = useGanttVirtualization({
    rowCount: rows.length,
    bottomRowCells,
    scrollRef,
    geometry,
  });

  const extension = useGanttRangeExtension({
    enabled: infiniteScroll,
    scrollRef,
    selectedScale,
    bottomRowCells,
    totalWidth: virtual.totalWidth,
    viewportInsetPx: paneInset,
    pinnedStart: !!visibleStart,
    pinnedEnd: !!visibleEnd,
  });

  const move = useGanttTaskMove({
    hierarchy,
    interaction,
    onTasksChange,
    onTaskMove,
    onExpand: collapse.expand,
  });

  const reorderEnabled = useMemo(
    () =>
      allowReorder === true ||
      rawTasks.some((task) => task.allowReorder === true),
    [allowReorder, rawTasks]
  );

  const holidayIndex = useMemo(() => indexHolidays(holidays), [holidays]);
  const workweek = useMemo(
    () =>
      createWorkingCalendar({
        workingWeekdays,
        holidays: holidayIndex.dates,
      }),
    [workingWeekdays, holidayIndex]
  );
  const nonWorkingDayAt = useCallback(
    (date: Dayjs): NonWorkingDay | null => {
      if (workweek.isWorkingDay(date.toDate())) return null;
      return (
        holidayIndex.byDate.get(date.format("YYYY-MM-DD")) ?? { key: OFF_DAY_KEY }
      );
    },
    [workweek, holidayIndex]
  );

  const calendar = workingCalendar ? workweek : CALENDAR_DAYS;

  const detailEnabled = showDetail ?? renderDetail !== undefined;

  const select = useGanttSelection({
    selectable: selectable ?? (detailEnabled ? true : undefined),
    onTaskSelect,
  });

  const detail = useGanttDetail({
    enabled: detailEnabled,
    tasks: transformedTasks,
    detailTaskId,
    onDetailChange,
  });

  const activateTask = (task: TaskTransformed, event: React.MouseEvent) => {
    onTaskClick?.(task, event);
    select(task);
    detail.open(task.id);
  };

  const slide = useGanttDetailSlide(detail.task);

  const canCreateTask = onTaskCreate !== undefined && canCreateTasks(interaction);
  const createdStartRef = useRef<string>(undefined);
  const createTask = (draft: GanttTaskDraft) => {
    createdStartRef.current = draft.startDate;
    onTaskCreate?.(draft);
  };
  const { onDrawPointerDown, consumeDrawClick, ghost } = useGanttDrawCreate({
    enabled: canCreateTask,
    rowCount: rows.length,
    onTaskCreate: createTask,
    geometry,
  });

  const proposeTask = () => {
    const el = scrollRef.current;
    if (!canCreateTask || !el) return;
    const viewCenterPx = el.scrollLeft + (el.clientWidth - paneInset) / 2;
    const draft = defaultTaskDraft(dayjs(), bottomRowCells, selectedScale, viewCenterPx);
    if (draft) createTask(draft);
  };

  const resolvedTheme = useResolvedTheme(theme);

  const syncedTasksRef = useRef<string | symbol | null>(null);

  useEffect(() => {
    const snapshot = snapshotTasks(tasks);
    if (snapshot === syncedTasksRef.current) return;

    syncedTasksRef.current = snapshot;
    storeApi.getState().syncTasksFromProps(tasks);
  }, [tasks, storeApi]);

  const visibleRange = useMemo(
    () =>
      visibleStart || visibleEnd
        ? {
            start: visibleStart ? dayjs(visibleStart) : undefined,
            end: visibleEnd ? dayjs(visibleEnd) : undefined,
          }
        : undefined,
    [visibleStart, visibleEnd]
  );

  const zoomTo = useGanttTimelineSync({
    rawTasks,
    selectedScale,
    visibleRange,
    hierarchy,
    extension,
    scrollRef,
    bottomRowCells,
    syncWindow: virtual.syncWindow,
    initialScrollTo,
    viewportInsetPx: paneInset,
    createdStartRef,
  });

  useGanttWheelZoom({
    enabled: zoomOnWheel,
    scrollRef,
    selectedScale,
    bottomRowCells,
    viewportInsetPx: paneInset,
    zoomTo,
  });

  useGanttRangeReport(bottomRowCells, selectedScale, onRangeChange);
  useGanttScaleReport(selectedScale, onScaleChange);

  const todayPx = useMemo(
    () => calculateDateOffsetPx(dayjs(), bottomRowCells, selectedScale),
    [bottomRowCells, selectedScale]
  );

  const nonWorkingRanges = useMemo(() => {
    if (!showNonWorkingDays) return [];
    return computeNonWorkingRanges(
      bottomRowCells,
      selectedScale,
      nonWorkingDayAt
    );
  }, [showNonWorkingDays, nonWorkingDayAt, bottomRowCells, selectedScale]);

  const scrollApi = useGanttScrollApi({
    scrollRef,
    bottomRowCells,
    transformedTasks: rowTasks,
    hierarchy,
    selectedScale,
    viewportInsetPx: paneInset,
    growsLeft: infiniteScroll && !visibleStart,
    zoomTo,
    geometry,
  });
  const handleRef = useLatestRef<GanttHandle>({
    ...scrollApi,
    openDetail: detail.open,
    closeDetail: detail.close,
    addTask: proposeTask,
  });
  const [handle] = useState<GanttHandle>(() => ({
    scrollToDate: (...args) => handleRef.current.scrollToDate(...args),
    scrollToToday: (...args) => handleRef.current.scrollToToday(...args),
    scrollToTask: (...args) => handleRef.current.scrollToTask(...args),
    setScale: (...args) => handleRef.current.setScale(...args),
    zoomToFit: () => handleRef.current.zoomToFit(),
    getScrollElement: () => handleRef.current.getScrollElement(),
    openDetail: (...args) => handleRef.current.openDetail(...args),
    closeDetail: () => handleRef.current.closeDetail(),
    addTask: () => handleRef.current.addTask(),
  }));
  useImperativeHandle(forwardedRef, () => handle, [handle]);

  const uncoverDetailTask = (panel: HTMLElement) => {
    const task = rowTasks.find((candidate) => candidate.id === slide.task?.id);
    const el = scrollRef.current;
    const { barDrag, linkDraft } = storeApi.getState();
    // A drag counts what the chart scrolls as its own movement.
    if (!task || !el || barDrag || linkDraft) return;

    const rowBottom = task.order * geometry.rowHeight - el.scrollTop;
    const below = rowBottom + HEADER_HEIGHT - el.clientHeight;
    if (getComputedStyle(panel.parentElement!).flexDirection === "column") {
      if (below > 0 && below < panel.offsetHeight + geometry.rowHeight) el.scrollTop += below;
      return;
    }
    if (rowBottom <= 0 || below >= geometry.rowHeight) return;
    const inView = el.scrollLeft + el.clientWidth - paneInset - task.barLeft;
    const enough = Math.min(drawnWidth(task), OPENING_LEAD_PX);
    const openedAt = task.barLeft - OPENING_LEAD_PX;
    if (inView < enough && inView > -panel.offsetWidth && el.scrollLeft < openedAt) {
      el.scrollLeft = openedAt;
    }
  };

  const handleRowClick = (task: TaskTransformed, event: React.MouseEvent) => {
    const el = scrollRef.current!;
    const barEnd = task.barLeft + drawnWidth(task);
    const offscreen =
      barEnd <= el.scrollLeft || task.barLeft >= el.scrollLeft + el.clientWidth - paneInset;
    if (task.barWidth && offscreen) el.scrollLeft = task.barLeft - OPENING_LEAD_PX;
    activateTask(task, event);
  };

  const handleContentClick = (event: React.MouseEvent) => {
    if (consumeDrawClick() || event.target !== event.currentTarget) return;
    // The second click of a double click on a bar that moved away for the panel.
    if (event.detail > 1) return;
    select(null);
    detail.close();
  };

  const containerStyle = {
    ...style,
    height: style?.height ?? height,
    width: style?.width ?? width,
    "--gantt-pane-inset": `${paneInset}px`,
    "--gantt-row-height": `${geometry.rowHeight}px`,
  } as React.CSSProperties;

  return (
    <section
      className={className ? `gantt-container ${className}` : "gantt-container"}
      data-theme={resolvedTheme}
      style={containerStyle}
    >
      <div className="gantt-layout">
        <div className="gantt-main">
          <div ref={scrollRef} className="gantt-scroll-container">
            <div className="gantt-body">
              {showTaskList && (
                <GanttTaskGrid
                  rows={rows}
                  virtualItems={virtual.virtualRows}
                  rowHeight={geometry.rowHeight}
                  totalHeight={virtual.totalHeight}
                  width={taskListWidth}
                  showRowNumbers={showRowNumbers}
                  hierarchy={hierarchy}
                  collapsedIds={collapse.collapsedIds}
                  onToggleCollapse={collapse.toggle}
                  onRowClick={
                    onTaskClick || (selectable ?? onTaskSelect) || detailEnabled
                      ? handleRowClick
                      : undefined
                  }
                  onRowDoubleClick={onTaskDoubleClick}
                  reorderEnabled={reorderEnabled}
                  interaction={interaction}
                  move={move}
                />
              )}

              <div className="gantt-timeline" style={{ width: `${virtual.totalWidth}px` }}>
                <div className="gantt-header-wrapper">
                  <GanttChartHeader
                    bottomRowCells={bottomRowCells}
                    selectedScale={selectedScale}
                    virtual={virtual}
                    formatters={formatters}
                    localeOptions={localeOptions}
                  />

                  <GanttHolidayLabels ranges={nonWorkingRanges} />
                  <GanttDragGuides formatters={formatters} />
                  {todayPx !== null && (
                    <div className="gantt-today-dot" style={{ left: `${todayPx}px` }} />
                  )}
                </div>

                <div
                  className={`gantt-content${canCreateTask ? " drawable" : ""}`}
                  style={{
                    height: `${virtual.totalHeight + (canCreateTask ? geometry.rowHeight : 0)}px`,
                  }}
                  onPointerDown={onDrawPointerDown}
                  onClick={handleContentClick}
                >
                  <GanttNonWorkingLayer ranges={nonWorkingRanges} />

                  <GanttRowsLayer
                    rows={rows}
                    virtualItems={virtual.virtualRows}
                  />

                  {virtual.virtualCells.map((cell) => (
                    <div
                      key={cell.index}
                      className="gantt-tick-line"
                      style={{ left: `${cell.start}px` }}
                    />
                  ))}

                  {todayPx !== null && (
                    <div className="gantt-today-marker" style={{ left: `${todayPx}px` }} />
                  )}

                  {ghost && (
                    <div
                      className="gantt-draw-ghost"
                      style={{
                        left: `${ghost.leftPx}px`,
                        width: `${ghost.widthPx}px`,
                        height: `${geometry.barHeight}px`,
                        marginTop: `${(geometry.rowHeight - geometry.barHeight) / 2}px`,
                        transform: `translateY(${ghost.topPx}px)`,
                      }}
                    />
                  )}

                  <GanttDependencyArrows
                    transformedTasks={rowTasks}
                    virtual={virtual}
                    interaction={interaction}
                    onTasksChange={onTasksChange}
                    onDependencyDelete={onDependencyDelete}
                    geometry={geometry}
                  />

                  <GanttBarsLayer
                    rows={rows}
                    virtualItems={virtual.virtualRows}
                    isBarVisible={virtual.isBarVisible}
                    options={{
                      onTasksChange,
                      onTaskActivate: activateTask,
                      onTaskDoubleClick,
                      showTooltip,
                      tooltip: formatters.tooltip,
                    }}
                    interaction={interaction}
                    calendar={calendar}
                    autoScrollOnDrag={autoScrollOnDrag}
                    onDependencyCreate={onDependencyCreate}
                    geometry={geometry}
                  />
                </div>
              </div>
            </div>
          </div>

          {showTaskList && (
            <GanttGridSplitter
              width={taskListWidth}
              onWidthChange={setTaskListWidth}
            />
          )}

          {showTaskList && canCreateTask && (
            <GanttTaskAddRow width={taskListWidth} onAdd={proposeTask} />
          )}
        </div>

        {slide.task && (
          <GanttDetailPanel
            task={slide.task}
            tasks={transformedTasks}
            scale={selectedScale}
            tooltip={formatters.tooltip}
            interaction={interaction}
            onClose={detail.close}
            onTasksChange={onTasksChange}
            render={renderDetail}
            open={slide.open}
            onOpened={uncoverDetailTask}
          />
        )}
      </div>
    </section>
  );
}

export default Gantt;
