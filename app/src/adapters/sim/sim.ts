import type { PoolMember, RideEvent, VoteChoice } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';
import type { CastDriver } from './cast';
import type { Chance } from './chance';
import type { Entry, Task, World } from './world';

/** For tests only: fixes what the simulated people would otherwise decide by chance. */
export interface Script {
  drivers?: readonly CastDriver[];
  pool?: readonly PoolMember[];
  typesNumber?: (number: string, tries: number) => string;
  answers?: 'agree' | 'counter' | 'silent';
  riderAfterwards?: 'all_good' | 'silent';
  neighborSaysYes?: boolean;
  neighborVotes?: (index: number) => VoteChoice | null; // null: never answers
}

/** What the simulated people can see and do. The engine gives it to them. */
export interface Sim {
  world(): World;
  time(): number; // whole milliseconds of practice time
  lang(): Lang;
  chance: Chance;
  script: Script;
  /** Runs one event through the rules. Throws RideError if they refuse it. */
  perform(entry: Entry, event: RideEvent): void;
  /** Plans something for this stage of the ride; it is forgotten if the ride moves on first. */
  later(entry: Entry, what: Task['do'], fromSeconds: number, toSeconds: number, neighbor?: string): void;
}
