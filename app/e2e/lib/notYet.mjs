// Journeys the app cannot make with the town yet, each with the reason. This list may only get shorter.
const EDITS = 'it changes the saved practice world by hand, and with the town a ride is what the programs say it is';

export const NOT_YET = {
  'Safety: a driver learns of a report only after the ride': `${EDITS}; no second person can report from another phone yet`,
  'Safety: a driver whose ride was stopped at the pickup is told to drive on, and no reason': `${EDITS}; no second person can report from another phone yet`,
  'Safety: a rider learns that the fare is on hold when the driver reported, only after the ride, and no reason': `${EDITS}; the driver of the town never reports`,
  'Five wrong numbers, seen by the rider': `${EDITS}; the driver of the town never mistypes`,
  'In sight without scrolling at 390x844: the arrival, the offer and the number pad': EDITS,
  'In sight without scrolling at 390x700: the arrival, the offer and the number pad': EDITS,
  'In sight without scrolling at 360x640: the arrival, the offer and the number pad': EDITS,
  'My money and signing out, in Spanish': EDITS,
  'A world saved before there were accounts belongs to the first person who signs in': 'only practice mode was ever saved without accounts',
  'Without a connection the ride goes on': 'every step of a ride is sent to the town; without it the app says that nothing was sent',
};
