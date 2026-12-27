import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGanttStoreApi } from "shared/context";
import { useLatestRef } from "shared/hooks/useLatestRef";
import { TaskTransformed } from "shared/task";

const holds = (list: { id: string }[], id: string) =>
  list.some((entry) => entry.id === id);

interface UseGanttDetailParams {
  enabled: boolean;
  tasks: TaskTransformed[];
  detailTaskId?: string | null;
  onDetailChange?: (task: TaskTransformed | null) => void;
}

interface GanttDetail {
  task: TaskTransformed | null;
  open: (taskId: string) => void;
  close: () => void;
}

export function useGanttDetail({
  enabled,
  tasks,
  detailTaskId,
  onDetailChange,
}: UseGanttDetailParams): GanttDetail {
  const storeApi = useGanttStoreApi();
  const [uncontrolled, setUncontrolled] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const controlled = detailTaskId !== undefined;

  const openId = enabled ? (controlled ? detailTaskId : uncontrolled) : null;
  const task = useMemo(
    () => tasks.find((entry) => entry.id === openId) ?? null,
    [tasks, openId]
  );

  const openIdRef = useLatestRef(task?.id ?? null);

  if (!controlled && uncontrolled !== null && task === null) setUncontrolled(null);

  const commit = useCallback(
    (nextId: string | null) => {
      pendingRef.current = null;
      if (!enabled) return;
      if (nextId === openIdRef.current) return;

      if (!controlled) {
        openIdRef.current = nextId;
        setUncontrolled(nextId);
      }
      onDetailChange?.(
        nextId ? (tasks.find((entry) => entry.id === nextId) ?? null) : null
      );
    },
    [enabled, openIdRef, controlled, onDetailChange, tasks]
  );

  const open = useCallback(
    (taskId: string) => {
      if (holds(tasks, taskId)) {
        commit(taskId);
        return;
      }
      if (holds(storeApi.getState().rawTasks, taskId)) pendingRef.current = taskId;
    },
    [commit, tasks, storeApi]
  );

  useEffect(() => {
    const pending = pendingRef.current;
    if (pending === null) return;

    if (holds(tasks, pending)) commit(pending);
    else if (!holds(storeApi.getState().rawTasks, pending)) pendingRef.current = null;
  }, [tasks, commit, storeApi]);

  const close = useCallback(() => commit(null), [commit]);

  return { task, open, close };
}
