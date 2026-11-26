import { describe, expect, it } from '@jest/globals';
import {
  changesOf,
  dedupeJourneys,
  routeSignature,
  sortJourneys,
  walkingMinutesOf,
  type JourneyLeg,
  type JourneyOption,
} from '../journey';

function leg(overrides: Partial<JourneyLeg>): JourneyLeg {
  return {
    modeId: 'walking',
    modeName: 'Walking',
    summary: 'Walk',
    lineName: null,
    departureName: '',
    arrivalName: '',
    departureTime: null,
    arrivalTime: null,
    duration: 0,
    platformName: null,
    ...overrides,
  };
}

function journey(overrides: Partial<JourneyOption>): JourneyOption {
  return {
    startTime: '2026-11-27T07:30:00',
    arrivalTime: '2026-11-27T08:01:00',
    duration: 31,
    legs: [],
    farePence: null,
    ...overrides,
  };
}

// Direct Elizabeth line, Abbey Wood to Liverpool Street, as returned
// live by TfL on 26 November 2026 (walking legs at both ends).
const direct = journey({
  startTime: '2026-11-27T07:30:00',
  arrivalTime: '2026-11-27T08:01:00',
  duration: 31,
  legs: [
    leg({ modeId: 'walking', modeName: 'Walking', summary: 'Walk to Abbey Wood Station', departureName: 'Florence Road', arrivalName: 'Abbey Wood', duration: 4 }),
    leg({
      modeId: 'elizabeth-line',
      modeName: 'Elizabeth line',
      summary: 'Elizabeth line to Liverpool Street Station',
      lineName: 'Elizabeth line',
      departureName: 'Abbey Wood',
      arrivalName: 'Liverpool Street Station',
      departureTime: '2026-11-27T07:30:00',
      arrivalTime: '2026-11-27T07:48:00',
      duration: 18,
    }),
    leg({ modeId: 'walking', modeName: 'Walking', summary: 'Walk to Bishopsgate', departureName: 'Liverpool Street Station', arrivalName: 'Bishopsgate', duration: 9 }),
  ],
});

// Same route, next departure: TfL returns this as a separate journey.
const directLater = journey({
  startTime: '2026-11-27T07:35:00',
  arrivalTime: '2026-11-27T08:06:00',
  duration: 31,
  legs: direct.legs.map((l) =>
    l.modeId === 'elizabeth-line'
      ? { ...l, departureTime: '2026-11-27T07:35:00', arrivalTime: '2026-11-27T07:53:00' }
      : l,
  ),
});

// A slower two-change alternative via central London.
const viaChange = journey({
  startTime: '2026-11-27T07:30:00',
  arrivalTime: '2026-11-27T08:20:00',
  duration: 50,
  legs: [
    leg({
      modeId: 'elizabeth-line',
      modeName: 'Elizabeth line',
      summary: 'Elizabeth line to Whitechapel',
      lineName: 'Elizabeth line',
      departureName: 'Abbey Wood',
      arrivalName: 'Whitechapel',
      duration: 12,
    }),
    leg({ modeId: 'walking', modeName: 'Walking', summary: 'Walk to Whitechapel', departureName: 'Whitechapel', arrivalName: 'Whitechapel', duration: 3 }),
    leg({
      modeId: 'district',
      modeName: 'District',
      summary: 'District line to Liverpool Street',
      lineName: 'District line',
      departureName: 'Whitechapel',
      arrivalName: 'Liverpool Street Station',
      duration: 10,
    }),
  ],
});

describe('routeSignature and dedupeJourneys', () => {
  it('gives the same signature to successive departures of one route', () => {
    expect(routeSignature(direct)).toBe(routeSignature(directLater));
  });

  it('collapses successive departures into one comparison row', () => {
    const deduped = dedupeJourneys([directLater, direct, viaChange]);
    expect(deduped).toHaveLength(2);
    expect(deduped.map((j) => j.startTime)).toContain('2026-11-27T07:30:00');
  });

  it('keeps genuinely different routes apart', () => {
    expect(routeSignature(direct)).not.toBe(routeSignature(viaChange));
  });
});

describe('changesOf and walkingMinutesOf', () => {
  it('counts zero changes for a direct ride', () => {
    expect(changesOf(direct)).toBe(0);
  });

  it('counts one change for a two-ride journey', () => {
    expect(changesOf(viaChange)).toBe(1);
  });

  it('sums walking minutes across legs', () => {
    expect(walkingMinutesOf(direct)).toBe(13);
    expect(walkingMinutesOf(viaChange)).toBe(3);
  });
});

describe('sortJourneys', () => {
  it('ranks fastest first', () => {
    expect(sortJourneys([viaChange, direct], 'fastest')[0]).toBe(direct);
  });

  it('ranks fewest changes first', () => {
    expect(sortJourneys([viaChange, direct], 'fewestChanges')[0]).toBe(direct);
  });

  it('ranks earliest arrival first', () => {
    expect(sortJourneys([viaChange, direct], 'earliestArrival')[0]).toBe(direct);
  });

  it('ranks least walking first', () => {
    expect(sortJourneys([direct, viaChange], 'leastWalking')[0]).toBe(viaChange);
  });

  it('does not mutate the input array', () => {
    const input = [viaChange, direct];
    sortJourneys(input, 'fastest');
    expect(input[0]).toBe(viaChange);
  });
});
