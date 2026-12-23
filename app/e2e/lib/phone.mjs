// Runs inside every page before the app does. Two things a test needs and a person does not:
// the clock can be held while a screen is looked at, and the app's dice can be thrown again (same seed, same dice).
export function preparePage({ seed, startHeld }) {
  const KEY = 'e2e.clock'; // kept per tab, so that a reload goes on from the same moment
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  // shift: milliseconds added to the real time. heldAt: the moment the clock stands at, or null while it runs.
  let { shift, heldAt } = JSON.parse(sessionStorage.getItem(KEY)) ?? { shift: 0, heldAt: startHeld ? realNow() : null };
  const now = () => heldAt ?? realNow() + shift;
  const keep = () => sessionStorage.setItem(KEY, JSON.stringify({ shift, heldAt }));
  keep();
  window.Date = new Proxy(RealDate, {
    construct: (target, args) => (args.length ? new target(...args) : new target(now())),
    apply: () => new RealDate(now()).toString(),
    get: (target, key) => (key === 'now' ? now : target[key]),
  });
  window.e2e = {
    held: () => heldAt !== null,
    hold() { heldAt ??= now(); keep(); },
    release() { if (heldAt !== null) shift = heldAt - realNow(); heldAt = null; keep(); },
    later(ms) { if (heldAt !== null) heldAt += ms; shift += ms; keep(); },
  };

  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
