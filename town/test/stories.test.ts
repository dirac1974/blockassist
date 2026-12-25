import { describe, expect, it } from 'vitest';
import { createChance } from '../../app/src/adapters/sim/chance';
import { createRoads } from '../../app/src/adapters/sim/trips';
import { createPlaces } from '../../app/src/adapters/geo/places';
import { createRouter } from '../../app/src/adapters/geo/router';
import { Keypair } from '../src/solana';
import { longestStory, tell, TOLD } from '../src/stories';
import { dice } from './phone';

const net = { getJson: () => Promise.reject(new Error('offline')), remote: false };
const chance = createChance(dice(3));
const places = createPlaces(net);
const from = { places, chance, roads: createRoads(places, createRouter(net), chance) };
const HOUR = 3_600_000;

describe('the problems neighbors are asked about', () => {
  it('leaves out only the one where nothing is asked for, which the program does not take', () => expect(TOLD).toHaveLength(11));

  for (const story of TOLD) it(`${story.id}: in order, within the time planned for it, and as late as its words say`, async () => {
    for (const told of [1.5 * HOUR, 18 * HOUR]) {
      const { events, trip } = await tell(story, told, { rider: Keypair.generate(), driver: Keypair.generate() }, from);
      const times = events.map(([at]) => at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(times[0]).toBeGreaterThanOrEqual(-longestStory(told));
      expect(events.find(([, e]) => e?.type === 'report')![0]).toBe(0);
      expect(events.some(([, e]) => e?.type === 'offer')).toBe(story.offers !== null);
      expect(events.some(([, e]) => e?.type === 'statement')).toBe(story.rider !== null && story.driver !== null);
      const at = (type: string): number => events.find(([, e]) => e?.type === type)![0];
      expect((at('driver_arrives') - at('driver_accepts')) / 60_000 - trip.terms.pickupMinutes).toBe(story.lateBy ?? 0);
    }
  });
});
