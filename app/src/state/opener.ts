import type { Services } from '../ports';

export interface Opener {
  open(): Promise<Services>;
  startOver(): Promise<Services>; // erases what is saved, only after the person said so
}

/** The same services for everybody who asks, except that a failure is not kept: asking again really tries again. */
export function createOpener(create: (startClean: boolean) => Promise<Services>): Opener {
  let opened: Promise<Services> | null = null;

  function start(startClean: boolean): Promise<Services> {
    const mine = create(startClean);
    opened = mine;
    mine.catch(() => { if (opened === mine) opened = null; });
    return mine;
  }

  return { open: () => opened ?? start(false), startOver: () => start(true) };
}
