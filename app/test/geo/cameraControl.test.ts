import { beforeEach, describe, expect, it } from 'vitest';
import { inServiceArea } from '../../src/adapters/geo/area';
import { toWorld, type Camera } from '../../src/map/camera';
import { createCameraControl, type CameraControl, type Clock } from '../../src/map/cameraControl';

const START: Camera = { center: [-115.17, 36.13], zoom: 14 };
const frame = { width: 390, height: 600, padding: { top: 0, right: 0, bottom: 0, left: 0 } };

// A device whose frames take as long as the test says. Timers fire on time, also between slow frames.
class Device implements Clock {
  time = 1000;
  private frames = new Map<number, () => void>();
  private timers = new Map<number, { run: () => void; at: number }>();
  private ids = 0;
  now = () => this.time;
  frame = (run: () => void) => { this.frames.set(++this.ids, run); return this.ids; };
  cancelFrame = (id: number) => { this.frames.delete(id); };
  wait = (run: () => void, ms: number) => { this.timers.set(++this.ids, { run, at: this.time + ms }); return this.ids; };
  cancelWait = (id: unknown) => { this.timers.delete(id as number); };
  get animating() { return this.frames.size > 0; }
  pass(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.timers.delete(due[0]);
      this.time = due[1].at;
      due[1].run();
    }
    this.time = end;
    const frames = [...this.frames.values()];
    this.frames.clear();
    for (const run of frames) run();
  }
}

let device: Device;
let control: CameraControl;
let rests: { at: number; camera: Camera }[];
let shown: { at: number; camera: Camera }[];
let options: { pinned: boolean; reducedMotion: boolean };
beforeEach(() => {
  device = new Device();
  rests = [];
  shown = [];
  options = { pinned: true, reducedMotion: false };
  control = createCameraControl(START, device, () => ({ frame, ...options, onUserMove: () => {}, onRest: (camera) => rests.push({ at: device.time, camera }) }), (camera) => shown.push({ at: device.time, camera }));
});

const px = (a: Camera, b: Camera) => {
  const p = toWorld(a.center, 14);
  const q = toWorld(b.center, 14);
  return Math.hypot(p.x - q.x, p.y - q.y);
};
const flick = (dx = 20, dy = 0, gap = 16) => {
  control.grab();
  for (let i = 0; i < 6; i++) control.drag(dx, dy, i * gap);
  control.letGo(5 * gap + 4);
};
const run = (frames: number[]) => { for (const ms of frames) device.pass(ms); };

describe('glide', () => {
  const smooth = Array.from({ length: 80 }, () => 16);
  const uneven = [3, 210, 1, 90, 340, 16, 16, 400, 16, 16, 16, 16, 500];
  const slow = [900, 900, 900];

  it.each([['smooth', smooth], ['uneven', uneven], ['very slow', slow]])('goes the same way and ends in time with %s frames', (_, frames) => {
    flick();
    const released = control.camera();
    run(frames);
    expect(device.animating).toBe(false);
    expect(px(released, control.camera())).toBeCloseTo((20 / 16) * 500 / 3, 0);
  });

  it('is over after half a second', () => {
    flick();
    const began = device.time;
    run(smooth);
    expect(shown.at(-1)!.at - began).toBeLessThanOrEqual(520);
  });

  it.each([['smooth', smooth], ['uneven', uneven], ['very slow', slow]])('rests once, after the last movement, with %s frames', (_, frames) => {
    flick();
    run(frames);
    run([300, 300]);
    expect(rests).toHaveLength(1);
    expect(rests[0]!.at - shown.at(-1)!.at).toBe(220);
    expect(rests[0]!.camera).toEqual(control.camera());
  });

  it('has a top speed, also when all events carry the same time', () => {
    flick(60, 0, 0);
    const released = control.camera();
    run(smooth);
    expect(px(released, control.camera())).toBeLessThanOrEqual(2.5 * 500 / 3 + 1);
    expect(Number.isFinite(control.camera().center[0])).toBe(true);
  });

  it('does not happen after holding still, with a slow hand, or with reduced motion', () => {
    control.grab();
    control.drag(50, 0, 0);
    control.drag(50, 0, 16);
    control.letGo(400);
    expect(device.animating).toBe(false);
    control.grab();
    for (let i = 0; i < 6; i++) control.drag(1, 0, i * 16);
    control.letGo(84);
    expect(device.animating).toBe(false);
    options.reducedMotion = true;
    flick();
    expect(device.animating).toBe(false);
    device.pass(220);
    expect(rests).toHaveLength(1);
  });
});

describe('rest', () => {
  it('waits for a finger that holds still', () => {
    control.grab();
    control.drag(30, 0, 0);
    device.pass(5000);
    expect(rests).toHaveLength(0);
    expect(control.busy()).toBe(true);
    control.letGo(5000);
    device.pass(219);
    expect(rests).toHaveLength(0);
    device.pass(1);
    expect(rests).toHaveLength(1);
    expect(control.busy()).toBe(false);
  });

  it('still comes when a tap stops the glide', () => {
    flick();
    device.pass(100);
    control.grab();
    const stopped = control.camera();
    device.pass(1000);
    expect(rests).toHaveLength(0);
    control.letGo(2000);
    device.pass(300);
    expect(rests).toEqual([{ at: expect.any(Number), camera: stopped }]);
  });

  it('comes once after a series of keys or wheel steps, and never after a tap or a fitted view', () => {
    for (let i = 0; i < 5; i++) { control.pan(80, 0); device.pass(150); control.zoom(0.2, { x: 1, y: 1 }); device.pass(150); }
    device.pass(500);
    expect(rests).toHaveLength(1);
    control.grab();
    control.letGo(0);
    control.goTo({ center: [-115.2, 36.1], zoom: 12 }, true);
    run([200, 500, 500]);
    expect(control.camera()).toEqual({ center: [-115.2, 36.1], zoom: 12 });
    expect(rests).toHaveLength(1);
  });
});

describe('edges', () => {
  const push: [string, () => void][] = [
    ['drag', () => { control.grab(); control.drag(-50_000, 50_000, 0); }],
    ['glide', () => { control.goTo({ center: [-114.921, 36.339], zoom: 17 }, false); flick(-60, 60); run([100, 300, 300]); }],
    ['keys', () => { for (let i = 0; i < 900; i++) control.pan(-80, 80); }],
    ['wheel or pinch', () => { control.goTo({ center: [-114.921, 36.339], zoom: 9 }, false); control.zoom(1, { x: 390, y: 0 }); control.zoom(-1, { x: 0, y: 600 }); control.zoom(6, { x: 390, y: 0 }); }],
    ['fitting', () => control.goTo({ center: [-80, 50], zoom: 14 }, false)],
  ];
  it.each(push)('%s stays in the service area while choosing, and within 2 km of it otherwise', (_, act) => {
    act();
    expect(inServiceArea(control.camera().center)).toBe(true);
    options.pinned = false;
    act();
    const [lng, lat] = control.camera().center;
    expect(lng).toBeLessThan(-114.8999);
    expect(lat).toBeLessThan(36.3601);
    for (const s of shown) expect(s.camera.center.every(Number.isFinite)).toBe(true);
  });

  it('ignores movements that are not numbers', () => {
    control.pan(NaN, 0);
    control.pan(Infinity, 0);
    control.zoom(NaN);
    expect(control.camera()).toEqual(START);
  });
});
