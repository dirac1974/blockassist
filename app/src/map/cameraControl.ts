import { between, keepInArea, moveBy, zoomAt, type Camera, type Frame, type XY } from './camera';

const FIT_TIME = 650; // ms
const GLIDE_TIME = 500; // ms, however few frames the device draws in it
const REST = 220; // ms without any movement before the map counts as resting
const FASTEST = 2.5; // px per ms
const SLOWEST = 0.15; // slower than this is putting the map down, not throwing it
const RECENT = 100; // ms of a drag that say how fast it ended
const STILL = 80; // ms without movement before letting go: held, so no glide
const EDGE = 0.02; // degrees, about 2 km around the service area when only looking around

export interface Clock {
  now(): number;
  frame(run: () => void): number;
  cancelFrame(id: number): void;
  wait(run: () => void, ms: number): unknown;
  cancelWait(id: unknown): void;
}

export interface ControlOptions {
  frame: Frame;
  pinned: boolean; // choosing a point: zoom around the middle, and never leave the service area
  reducedMotion: boolean;
  onUserMove: () => void;
  onRest: (camera: Camera) => void; // once after every movement by a person, when nothing moves any more
}

// Holds the view and everything that changes it. No React and no real clock, so odd timing can be tested.
export function createCameraControl(start: Camera, clock: Clock, options: () => ControlOptions, show: (camera: Camera) => void) {
  let camera = keepInArea(start, EDGE) ?? start;
  let animation: number | null = null;
  let timer: unknown = null;
  let held = false;
  let unrested = false; // a person moved the map and onRest has not been called for it
  let trail: { x: number; y: number; at: number }[] = [];

  // Every change of the view goes through here. A view that is not a number is dropped: it would blank
  // the map for good.
  const put = (next: Camera) => {
    const kept = keepInArea(next, options().pinned ? 0 : EDGE);
    if (!kept) return;
    camera = kept;
    show(camera);
  };
  const stop = () => {
    if (animation !== null) clock.cancelFrame(animation);
    animation = null;
  };
  const cancelRest = () => {
    if (timer !== null) clock.cancelWait(timer);
    timer = null;
  };
  const restLater = () => {
    cancelRest();
    if (!unrested || held || animation !== null) return;
    timer = clock.wait(() => {
      timer = null;
      unrested = false;
      options().onRest(camera);
    }, REST);
  };
  const byUser = (next: Camera) => {
    cancelRest();
    unrested = true;
    options().onUserMove();
    put(next);
  };
  // Where things are depends on the time that passed, never on the number of frames.
  const animate = (time: number, step: (t: number) => void, done: () => void) => {
    stop();
    const began = clock.now();
    const tick = () => {
      const t = Math.min(1, Math.max(0, (clock.now() - began) / time));
      animation = t < 1 ? clock.frame(tick) : null;
      step(1 - (1 - t) ** 3);
      if (t === 1) done();
    };
    animation = clock.frame(tick);
  };

  return {
    camera: () => camera,
    // True from the first movement by a person until onRest. The view is theirs for that time.
    busy: () => held || unrested,

    goTo(next: Camera, animated: boolean) {
      stop();
      cancelRest();
      unrested = false;
      if (!animated || options().reducedMotion) return put(next);
      const from = camera;
      animate(FIT_TIME, (t) => put(between(from, next, t)), () => {});
    },

    pan(dx: number, dy: number) {
      stop();
      byUser(moveBy(camera, dx, dy));
      restLater();
    },
    zoom(by: number, point?: XY) {
      stop();
      const { frame, pinned } = options();
      byUser(zoomAt(camera, frame, camera.zoom + by, pinned ? undefined : point));
      restLater();
    },

    grab() {
      stop();
      cancelRest();
      held = true;
      trail = [];
    },
    // at: when the finger was there, which on a slow device is long before we hear of it.
    drag(dx: number, dy: number, at: number) {
      const last = trail[trail.length - 1];
      trail.push({ x: (last?.x ?? 0) + dx, y: (last?.y ?? 0) + dy, at });
      if (trail.length > 40) trail.shift();
      byUser(moveBy(camera, dx, dy));
    },
    letGo(at: number, glide = true) {
      held = false;
      const last = trail[trail.length - 1];
      const recent = last ? trail.filter((p) => last.at - p.at <= RECENT) : [];
      const first = recent[0];
      trail = [];
      if (last && first && glide && !options().reducedMotion && at - last.at <= STILL) {
        const time = Math.max(16, last.at - first.at); // several events can carry the same time
        const vx = (last.x - first.x) / time;
        const vy = (last.y - first.y) / time;
        const speed = Math.hypot(vx, vy);
        if (speed > SLOWEST) {
          const reach = (Math.min(1, FASTEST / speed) * GLIDE_TIME) / 3; // starts at the speed of the finger
          const from = camera;
          animate(GLIDE_TIME, (t) => byUser(moveBy(from, vx * reach * t, vy * reach * t)), restLater);
          return;
        }
      }
      restLater();
    },

    dispose() {
      stop();
      cancelRest();
    },
  };
}
export type CameraControl = ReturnType<typeof createCameraControl>;
