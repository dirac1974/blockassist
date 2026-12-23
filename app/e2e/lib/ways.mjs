// Things many journeys do on the way to what they are about.
export const DAY = 86_400_000;

export const ON_THE_WAY = /minutes? away$|is almost here$/;
export const HERE = /is here$/;

/** First visit, without looking around. Ends on the first page of a rider or a driver. */
export async function moveIn(p, { name = 'Ana', drives = false } = {}) {
  await p.open('/');
  await p.tap('Continue in English');
  await p.write('First name', name);
  await p.tap('Continue');
  await p.tap(drives ? 'I drive' : 'I need rides');
  if (!drives) await p.tap('Skip for now');
  await p.tap('Start practicing');
  await p.heading(drives ? 'You are offline' : 'Where to?').waitFor();
}

/** From "Where to?" to a booked ride home. Returns the ride's id. */
export async function bookHome(p) {
  await p.tap(/^Home/);
  await p.tap('Yes, pick me up here');
  await p.tap('Book this ride');
  await p.heading('Looking for a driver').waitFor();
  return p.path().split('/').at(-1);
}

/** Presses "Skip the wait" until the ride shows this heading. */
export async function skipTo(p, heading) {
  for (let i = 0; i < 6; i++) {
    await p.changes(() => p.tap('Skip the wait'));
    if (await p.heading(heading).count()) return;
  }
  throw new Error(`Skipping the wait never led to "${heading}"`);
}

/** Books a ride home and skips to its end. Returns the ride's id. */
export async function rideHome(p, end = 'You have arrived.') {
  const id = await bookHome(p);
  await skipTo(p, end);
  return id;
}

/** On the Me page: what the next practice ride will be like. */
export async function nextRide(p, kind) {
  await p.tab('Me');
  await p.tap(/^Your next ride/);
  await p.tap(kind, 'radio');
  await p.tap('Close');
  await p.tab('Ride');
  await p.heading('Where to?').waitFor();
}
