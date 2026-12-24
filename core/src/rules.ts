import raw from '../rules/ride-rules.json';
import type { Bps, Cents } from './types';

export type ClockName = keyof typeof raw.clocks;

export interface RuleTransition {
  from: string; // one state, or several joined with "|"
  event: string;
  by: string;
  to: string;
  clock?: string;
  guard?: string;
  endedBy?: string;
  refundBps?: Bps | string;
}

export interface RideRules {
  version: number;
  clocks: Readonly<Record<ClockName, number>>; // seconds
  fare: {
    formulaVersion: number;
    baseCents: Cents;
    perMileCents: Cents;
    perMinuteCents: Cents;
    minimumCents: Cents;
    maximumCents: Cents;
    roundToCents: Cents;
    platformFeeBps: Bps;
  };
  start: { pinDigits: number; maxPinAttempts: number };
  panel: {
    seats: number;
    driverSeats: number;
    riderSeats: number;
    quorum: number;
    maxRedraws: number;
    invitesPerSeat: number;
    minList: number; // people on each of the two lists
    firstDrawAfter: number; // seconds after the report
    redrawAfter: number; // seconds after the first panel's last deadline
    choicesBps: readonly Bps[];
    maxOpenSeats: number;
    maxSeatsPer30Days: number; // only problems that are not settled yet
    minAccountAgeDays: number;
    minCompletedRides: number;
    reviewerCreditCents: Cents;
  };
  suggestions: { shortDropoffMeters: number; veryLateSeconds: number };
  states: readonly string[];
  transitions: readonly RuleTransition[];
}

export const RULES: RideRules = raw;

export const clockMs = (name: ClockName): number => RULES.clocks[name] * 1000;
