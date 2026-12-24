// Journeys the app cannot make with the town yet, each with the reason. This list may only get shorter.
const PANEL = 'neighbors do not decide with the town yet (milestone 3)';
const EDITS = 'it changes the saved practice world by hand, and with the town a ride is what the programs say it is';

export const NOT_YET = {
  'A reload loses nothing while neighbors decide': PANEL,
  'Problem: neighbors decide and the money adds up': PANEL,
  'Neighbor: reads a case, votes, sees the result, and steps aside from another': PANEL,
  'Giving in: the rider drops the problem while neighbors decide': PANEL,
  'The page where neighbors decide, on a phone, in the dark and on a computer': PANEL,
  'Safety: a driver learns of a report only after the ride': `${EDITS}; no second person can report from another phone yet`,
  'Five wrong numbers, seen by the rider': `${EDITS}; the driver of the town never mistypes`,
  'In sight without scrolling at 390x844: the arrival, the offer and the number pad': EDITS,
  'In sight without scrolling at 390x700: the arrival, the offer and the number pad': EDITS,
  'In sight without scrolling at 360x640: the arrival, the offer and the number pad': EDITS,
  'My money and signing out, in Spanish': EDITS,
  'A world saved before there were accounts belongs to the first person who signs in': 'only practice mode was ever saved without accounts',
  'Without a connection the ride goes on': 'every step of a ride is sent to the town; without it the app says that nothing was sent',
};
