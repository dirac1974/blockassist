import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { PanResponder, type GestureResponderEvent } from 'react-native';
import { between, moveBy, zoomAt, type Camera, type Frame, type XY } from './camera';
import { useWebInput, type ViewElement } from './useWebInput';

const MOVE_TIME = 650;
const REST = 220; // ms without movement before the map counts as resting

interface Options {
  box: RefObject<ViewElement | null>;
  frame: Frame;
  enabled: boolean;
  pinned: boolean; // zoom around the sign in the middle, never around the fingers
  reducedMotion: boolean;
  onUserMove: () => void;
  onRest: (camera: Camera) => void; // only after a person moved the map
}

interface Touch { x: number; y: number; spread: number; count: number }
function readTouch(e: GestureResponderEvent): Touch {
  const touches = e.nativeEvent.touches ?? [];
  const [a, b] = touches;
  if (a && b) return { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, spread: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), count: 2 };
  return { x: a?.pageX ?? e.nativeEvent.pageX, y: a?.pageY ?? e.nativeEvent.pageY, spread: 0, count: 1 };
}

// Holds the view and everything that changes it: fitting, dragging, pinching, wheel, keys, buttons.
export function useCamera(start: Camera, options: Options) {
  const [camera, setCamera] = useState(start);
  const current = useRef(start);
  const latest = useRef(options);
  latest.current = options;
  const running = useRef(0);
  const rest = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const put = useCallback((next: Camera) => { current.current = next; setCamera(next); }, []);
  const stop = useCallback(() => cancelAnimationFrame(running.current), []);
  useEffect(() => () => { stop(); clearTimeout(rest.current); }, [stop]);

  const goTo = useCallback((next: Camera, animate: boolean, done?: () => void) => {
    stop();
    if (!animate || latest.current.reducedMotion) { put(next); done?.(); return; }
    const from = current.current;
    const began = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - began) / MOVE_TIME);
      put(between(from, next, 1 - (1 - t) ** 3));
      if (t < 1) running.current = requestAnimationFrame(tick);
      else done?.();
    };
    running.current = requestAnimationFrame(tick);
  }, [put, stop]);

  // A finger that holds still is not done yet.
  const touching = useRef(false);
  const waitForRest = useCallback(() => {
    clearTimeout(rest.current);
    if (!touching.current) rest.current = setTimeout(() => latest.current.onRest(current.current), REST);
  }, []);

  const byUser = useCallback((next: Camera) => {
    latest.current.onUserMove();
    put(next);
    waitForRest();
  }, [put, waitForRest]);

  const pan = useCallback((dx: number, dy: number) => { stop(); byUser(moveBy(current.current, dx, dy)); }, [byUser, stop]);
  const zoom = useCallback((by: number, at?: XY) => {
    stop();
    const { frame, pinned } = latest.current;
    byUser(zoomAt(current.current, frame, current.current.zoom + by, pinned ? undefined : at));
  }, [byUser, stop]);

  const responder = useMemo(() => {
    let last: Touch | null = null;
    let dragged = false;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.enabled,
      onMoveShouldSetPanResponder: () => latest.current.enabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { stop(); touching.current = true; dragged = false; last = readTouch(e); },
      onPanResponderMove: (e) => {
        const now = readTouch(e);
        const before = last;
        last = now;
        if (!before || before.count !== now.count) return;
        const dx = now.x - before.x;
        const dy = now.y - before.y;
        if (dx || dy) { dragged = true; pan(dx, dy); }
        if (now.count === 2 && before.spread > 0 && now.spread > 0 && now.spread !== before.spread) {
          latest.current.box.current?.measureInWindow((left, top) => zoom(Math.log2(now.spread / before.spread), { x: now.x - left, y: now.y - top }));
        }
      },
      onPanResponderRelease: (_, g) => {
        last = null;
        touching.current = false;
        if (dragged) waitForRest();
        let vx = g.vx * 16;
        let vy = g.vy * 16;
        if (latest.current.reducedMotion || Math.hypot(vx, vy) < 3) return;
        const roll = () => {
          vx *= 0.92;
          vy *= 0.92;
          byUser(moveBy(current.current, vx, vy));
          if (Math.hypot(vx, vy) > 0.4) running.current = requestAnimationFrame(roll);
        };
        running.current = requestAnimationFrame(roll);
      },
    });
  }, [byUser, pan, stop, waitForRest, zoom]);

  useWebInput(options.box, { enabled: options.enabled, onPan: pan, onZoom: zoom });
  return { camera, current, goTo, zoom, handlers: responder.panHandlers };
}
