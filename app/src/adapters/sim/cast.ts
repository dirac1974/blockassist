import type { Car, Driver, Needs, Person, PoolMember, Role } from '@blockassist/core';
import type { Lang } from '../../i18n/dictionary';
import type { Chance } from './chance';

// Everybody here is invented. The plates cannot be real: no state issues plates that say DEMO.

export interface CastDriver extends Omit<Driver, 'car'> {
  car: Omit<Car, 'colorName'> & { colorName: Record<Lang, string> };
  roomyTrunk: boolean; // takes a folded walker or wheelchair
  helpsToDoor: boolean;
}

const COLORS = {
  blue: ['#2F5F9E', 'Blue', 'azul'], white: ['#F4F5F2', 'White', 'blanco'], silver: ['#B9C0C2', 'Silver', 'plateado'], red: ['#A8332B', 'Red', 'rojo'],
  gray: ['#6D7678', 'Gray', 'gris'], black: ['#1F2426', 'Black', 'negro'], green: ['#3F6B4F', 'Green', 'verde'], gold: ['#B9975B', 'Gold', 'dorado'],
} as const;

type Row = [name: string, photo: string, rides: number, good: number, color: keyof typeof COLORS, make: string, model: string, takes: string];

// takes: w = wheelchair ready, t = roomy trunk, h = helps to the door
const DRIVERS: Row[] = [
  ['Marisol', 'long:2:0', 212, 208, 'blue', 'Toyota', 'Camry', 'th'],
  ['Walter', 'bald:3:3', 540, 531, 'white', 'Chrysler', 'Pacifica', 'wth'],
  ['Denise', 'curls:4:5', 96, 94, 'red', 'Honda', 'CR-V', 'th'],
  ['Tomas', 'short:1:1', 38, 37, 'silver', 'Nissan', 'Altima', 't'],
  ['Lani', 'bun:2:5', 301, 296, 'green', 'Subaru', 'Outback', 'th'],
  ['Gus', 'short:0:2', 727, 712, 'gray', 'Toyota', 'Sienna', 'wth'],
  ['Priya', 'long:3:5', 154, 152, 'black', 'Hyundai', 'Elantra', 'h'],
  ['Emmett', 'short:4:5', 12, 12, 'gold', 'Ford', 'Escape', 't'],
];

export const CAST_DRIVERS: readonly CastDriver[] = DRIVERS.map(([firstName, photo, ridesCompleted, ridesAllGood, color, make, model, takes], i) => {
  const [colorHex, en, es] = COLORS[color];
  return {
    id: `driver-${i + 1}`, firstName, photo, ridesCompleted, ridesAllGood,
    car: { colorName: { en, es }, colorHex, make, model, plate: `DEMO ${21 + i * 7}`, wheelchairReady: takes.includes('w') },
    roomyTrunk: takes.includes('t'), helpsToDoor: takes.includes('h'),
  };
});

/** Service animals are not a matter of choice: every driver takes them. */
export const canTake = (driver: CastDriver, needs: Needs): boolean =>
  (!needs.wheelchair || driver.car.wheelchairReady) && (!needs.walker || driver.roomyTrunk) && (!needs.doorHelp || driver.helpsToDoor);

/** Somebody who can really take this rider, or null. Not the same driver twice in a row when there is a choice. */
export function chooseDriver(drivers: readonly CastDriver[], needs: Needs, lastId: string | null, lang: Lang, chance: Chance): Driver | null {
  const able = drivers.filter((d) => canTake(d, needs));
  if (able.length === 0) return null;
  const others = able.filter((d) => d.id !== lastId);
  const { roomyTrunk: _, helpsToDoor: __, car, ...person } = chance.pick(others.length > 0 ? others : able);
  return { ...person, car: { ...car, colorName: car.colorName[lang] } };
}

/** The car of the person holding the phone. It has no ramp, so wheelchair rides never come to them. */
export const myPracticeCar = (lang: Lang): Car => ({
  colorName: { en: 'White', es: 'blanco' }[lang], colorHex: '#F4F5F2', make: 'Toyota', model: 'Corolla', plate: 'DEMO 10', wheelchairReady: false,
});

export interface CastRider extends Person { needs: Needs }

const needs = (list = ''): Needs => ({
  wheelchair: false, walker: list.includes('walker'), doorHelp: list.includes('door'), serviceAnimal: list.includes('animal'),
});

export const CAST_RIDERS: readonly CastRider[] = ([
  ['Rosa', 'bun:2:3', 44, 'walker door'], ['Harold', 'bald:0:3', 18, 'door'], ['Mei', 'short:1:2', 73, ''], ['Curtis', 'short:4:2', 29, 'animal'],
  ['Ines', 'long:2:4', 9, ''], ['Vernon', 'bald:3:2', 61, 'walker'], ['Joyce', 'curls:0:3', 112, 'door'], ['Dev', 'short:3:5', 5, ''], ['Ofelia', 'long:3:2', 37, 'walker door'],
] as const).map(([firstName, photo, rides, list], i) => ({
  id: `rider-${i + 1}`, firstName, photo, ridesCompleted: rides, ridesAllGood: rides - (rides % 3), needs: needs(list),
}));

const POOL_SIZE = 60;

/**
 * The neighbors who may be asked to decide. A few of them may not: too new, staff, resting, or linked to a driver.
 * That is on purpose, so practice panels go through the same checks as real ones.
 */
export const NEIGHBORS: readonly PoolMember[] = Array.from({ length: POOL_SIZE }, (_, i) => {
  const role: Role = i % 2 === 0 ? 'rider' : 'driver';
  return {
    id: `neighbor-${i + 1}`, role,
    accountAgeDays: i % 17 === 5 ? 6 : 30 + ((i * 47) % 600),
    completedRides: i % 23 === 7 ? 1 : 4 + ((i * 31) % 180),
    distinctPartners: 3 + ((i * 13) % 40),
    openSeats: 0, seatsLast30Days: 0,
    resting: i % 19 === 11, staff: i === 40,
    linkedTo: i % 9 === 4 ? [`driver-${1 + (i % DRIVERS.length)}`] : [],
  };
});
