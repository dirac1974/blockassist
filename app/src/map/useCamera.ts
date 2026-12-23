import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { PanResponder, type GestureResponderEvent } from 'react-native';
import type { Camera } from './camera';
import { createCameraControl, type Clock, type ControlOptions } from './cameraControl';
import { useWebInput, type ViewElement } from './useWebInput';

const CLOCK: Clock = {
  now: () => performance.now(),
  frame: (run) => requestAnimationFrame(run),
  cancelFrame: (id) => cancelAnimationFrame(id),
  wait: (run, ms) => setTimeout(run, ms),
  cancelWait: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

interface Options extends ControlOptions { box: RefObject<ViewElement | null>; enabled: boolean }

interface Touch { x: number; y: number; spread: number; count: number }
function readTouch(e: GestureResponderEvent): Touch {
  const touches = e.nativeEvent.touches ?? [];
  const [a, b] = touches;
  if (a && b) return { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, spread: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), count: 2 };
  return { x: a?.pageX ?? e.nativeEvent.pageX, y: a?.pageY ?? e.nativeEvent.pageY, spread: 0, count: 1 };
}

// Connects fingers, mouse, wheel and keys to the camera control.
export function useCamera(start: Camera, options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const [camera, setCamera] = useState(start);
  const [control] = useState(() => createCameraControl(start, CLOCK, () => latest.current, setCamera));
  useEffect(() => () => control.dispose(), [control]);

  const responder = useMemo(() => {
    let last: Touch | null = null;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => latest.current.enabled,
      onMoveShouldSetPanResponder: () => latest.current.enabled,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => { control.grab(); last = readTouch(e); },
      onPanResponderMove: (e) => {
        const now = readTouch(e);
        const before = last;
        last = now;
        if (!before || before.count !== now.count) return;
        const dx = now.x - before.x;
        const dy = now.y - before.y;
        if (dx || dy) control.drag(dx, dy, e.nativeEvent.timestamp);
        if (now.count === 2 && before.spread > 0 && now.spread > 0 && now.spread !== before.spread) {
          latest.current.box.current?.measureInWindow((left, top) => control.zoom(Math.log2(now.spread / before.spread), { x: now.x - left, y: now.y - top }));
        }
      },
      onPanResponderRelease: (e) => { last = null; control.letGo(e.nativeEvent.timestamp); },
      onPanResponderTerminate: (e) => { last = null; control.letGo(e.nativeEvent.timestamp, false); },
    });
  }, [control]);

  useWebInput(options.box, { enabled: options.enabled, onPan: control.pan, onZoom: control.zoom });
  return { camera, control, handlers: responder.panHandlers };
}
