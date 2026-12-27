export const TOUCH_LONG_PRESS_MS = 400;
export const TOUCH_SLOP_PX = 10;

interface PointerGestureStart {
  pointerType: string;
  pointerId: number;
  clientX: number;
  clientY: number;
}

export function armPointerGesture(
  start: PointerGestureStart,
  onStart: (clientX: number, clientY: number) => void,
  target: EventTarget = document
): (() => void) | null {
  if (start.pointerType === 'mouse') {
    onStart(start.clientX, start.clientY);
    return null;
  }

  let currentX = start.clientX;
  let currentY = start.clientY;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    target.removeEventListener('pointermove', handleMove);
    target.removeEventListener('pointerup', handleEnd);
    target.removeEventListener('pointercancel', handleEnd);
  };

  function handleMove(event: Event) {
    const moveEvent = event as PointerEvent;
    if (moveEvent.pointerId !== start.pointerId) return;

    const drift =
      Math.abs(moveEvent.clientX - start.clientX) +
      Math.abs(moveEvent.clientY - start.clientY);

    if (drift > TOUCH_SLOP_PX) {
      cancel();
      return;
    }

    currentX = moveEvent.clientX;
    currentY = moveEvent.clientY;
  }

  function handleEnd(event: Event) {
    if ((event as PointerEvent).pointerId !== start.pointerId) return;
    cancel();
  }

  target.addEventListener('pointermove', handleMove);
  target.addEventListener('pointerup', handleEnd);
  target.addEventListener('pointercancel', handleEnd);

  timer = setTimeout(() => {
    cancel();
    onStart(currentX, currentY);
  }, TOUCH_LONG_PRESS_MS);

  return cancel;
}

export function suppressTouchScroll(target: EventTarget = document): () => void {
  const block = (event: Event) => event.preventDefault();
  target.addEventListener('touchmove', block, { passive: false });
  return () => target.removeEventListener('touchmove', block);
}
