// Journey planning for triple, built on the TfL Journey Planner API.
//
// Data source: Transport for London Unified API, https://api.tfl.gov.uk
// No API key is used. Anonymous requests are rate limited by TfL
// (50 requests/minute at the time of writing).
//
// What the API actually returns, verified live on 26 November 2026
// (Abbey Wood to Liverpool Street, 27 November 2026 at 07:30):
// a single JourneyResults call returns 3 journeys, but they are
// successive departures of the SAME route, not distinct alternatives.
// Changing journeyPreference (LeastTime / LeastInterchange /
// LeastWalking) also returns the same route for that pair. So the
// comparison engine queries all three preferences in parallel and
// dedupes by route signature (the sequence of non-walking legs).
// That is what produces genuinely different routes when they exist,
// instead of three copies of one departure. A pair with only one
// sensible route, such as Abbey Wood to Liverpool Street, correctly
// yields one comparison row, not three.
//
// Extension point: a UK-wide National Rail source plugs in by
// implementing JourneyProvider (searchPlaces + fetchJourneys) and
// being added to the providers list. Nothing in the UI depends on
// TfL specifics beyond the Place type.

export interface Place {
  /** TfL stop point id, e.g. "HUBABW". */
  id: string;
  /** Display name, e.g. "Abbey Wood". */
  name: string;
  /** Latitude, when the API supplies it. */
  lat: number | null;
  /** Longitude, when the API supplies it. */
  lon: number | null;
  /** Modes serving the place, e.g. ["elizabeth-line", "national-rail"]. */
  modes: string[];
}

export interface JourneyLeg {
  /** TfL mode id: "walking", "elizabeth-line", "tube", ... */
  modeId: string;
  /** Display mode name. */
  modeName: string;
  /** Human-readable summary, e.g. "Elizabeth line to Liverpool Street Station". */
  summary: string;
  /** Line or route name, e.g. "Elizabeth line". Null for walking legs. */
  lineName: string | null;
  departureName: string;
  arrivalName: string;
  /** ISO date-time, when the API supplies it. */
  departureTime: string | null;
  /** ISO date-time, when the API supplies it. */
  arrivalTime: string | null;
  /** Leg duration in minutes. */
  duration: number;
  /** Platform name, when the API supplies it. */
  platformName: string | null;
}

export interface JourneyOption {
  /** ISO start date-time. */
  startTime: string | null;
  /** ISO arrival date-time. */
  arrivalTime: string | null;
  /** Total duration in minutes, including walking and waiting. */
  duration: number;
  legs: JourneyLeg[];
  /** Total fare in pence, when the API supplies one. Null when unknown. */
  farePence: number | null;
}

/** Number of changes: non-walking legs minus one, never below zero. */
export function changesOf(journey: JourneyOption): number {
  const rides = journey.legs.filter((l) => l.modeId !== 'walking').length;
  return Math.max(0, rides - 1);
}

/** Total walking minutes across the journey. */
export function walkingMinutesOf(journey: JourneyOption): number {
  return journey.legs
    .filter((l) => l.modeId === 'walking')
    .reduce((sum, l) => sum + l.duration, 0);
}

/**
 * Route signature: the sequence of non-walking legs (mode, line,
 * from, to). Two journeys with the same signature are the same route
 * at different departure times, and collapse to one comparison row.
 */
export function routeSignature(journey: JourneyOption): string {
  return journey.legs
    .filter((l) => l.modeId !== 'walking')
    .map((l) => `${l.modeId}|${l.lineName ?? ''}|${l.departureName}|${l.arrivalName}`)
    .join(' > ');
}

export type SortKey = 'fastest' | 'fewestChanges' | 'earliestArrival' | 'leastWalking';

export const SORT_LABELS: Record<SortKey, string> = {
  fastest: 'Fastest',
  fewestChanges: 'Fewest changes',
  earliestArrival: 'Earliest arrival',
  leastWalking: 'Least walking',
};

function timeValue(iso: string | null): number {
  if (!iso) return Number.POSITIVE_INFINITY;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

/**
 * Rank journey options by the chosen key. Ties fall back to earliest
 * departure, then shortest duration, so the order is deterministic.
 */
export function sortJourneys(journeys: JourneyOption[], sortKey: SortKey): JourneyOption[] {
  const copy = [...journeys];
  copy.sort((a, b) => {
    let primary = 0;
    if (sortKey === 'fastest') primary = a.duration - b.duration;
    else if (sortKey === 'fewestChanges') primary = changesOf(a) - changesOf(b);
    else if (sortKey === 'earliestArrival') primary = timeValue(a.arrivalTime) - timeValue(b.arrivalTime);
    else primary = walkingMinutesOf(a) - walkingMinutesOf(b);
    if (primary !== 0) return primary;
    const byStart = timeValue(a.startTime) - timeValue(b.startTime);
    if (byStart !== 0) return byStart;
    return a.duration - b.duration;
  });
  return copy;
}

/**
 * Dedupe journeys by route signature, keeping the earliest departure
 * of each distinct route. This is what turns TfL's three successive
 * departures of one route into a single comparison row.
 */
export function dedupeJourneys(journeys: JourneyOption[]): JourneyOption[] {
  const bySignature = new Map<string, JourneyOption>();
  for (const journey of sortJourneys(journeys, 'earliestArrival')) {
    const signature = routeSignature(journey);
    if (!bySignature.has(signature)) bySignature.set(signature, journey);
  }
  return [...bySignature.values()];
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parsePlace(raw: unknown): Place | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  const name = asString(raw.commonName) ?? asString(raw.name);
  if (!id || !name) return null;
  const lat = asNumber(raw.lat);
  const lon = asNumber(raw.lon);
  const modes = Array.isArray(raw.modes)
    ? raw.modes.filter((m): m is string => typeof m === 'string')
    : [];
  return { id, name, lat, lon, modes };
}

function parseLeg(raw: unknown): JourneyLeg | null {
  if (!isRecord(raw)) return null;
  const mode = isRecord(raw.mode) ? raw.mode : null;
  const modeId = asString(mode?.id) ?? 'unknown';
  const modeName = asString(mode?.name) ?? modeId;
  const instruction = isRecord(raw.instruction) ? raw.instruction : null;
  const summary = asString(instruction?.summary) ?? modeName;
  const routeOptions = Array.isArray(raw.routeOptions) ? raw.routeOptions : [];
  const firstRoute = routeOptions.length > 0 && isRecord(routeOptions[0]) ? routeOptions[0] : null;
  const lineName = asString(firstRoute?.name);
  const departurePoint = isRecord(raw.departurePoint) ? raw.departurePoint : null;
  const arrivalPoint = isRecord(raw.arrivalPoint) ? raw.arrivalPoint : null;
  return {
    modeId,
    modeName,
    summary,
    lineName,
    departureName: asString(departurePoint?.commonName) ?? '',
    arrivalName: asString(arrivalPoint?.commonName) ?? '',
    departureTime: asString(raw.departureTime),
    arrivalTime: asString(raw.arrivalTime),
    duration: asNumber(raw.duration) ?? 0,
    platformName: asString(departurePoint?.platformName),
  };
}

function parseFare(raw: unknown): number | null {
  if (!isRecord(raw)) return null;
  const totalCost = asNumber(raw.totalCost);
  if (totalCost !== null) return totalCost;
  const fares = Array.isArray(raw.fares) ? raw.fares : [];
  let min: number | null = null;
  for (const fare of fares) {
    if (!isRecord(fare)) continue;
    const cost = asNumber(fare.cost);
    if (cost !== null && (min === null || cost < min)) min = cost;
  }
  return min;
}

function parseJourney(raw: unknown): JourneyOption | null {
  if (!isRecord(raw)) return null;
  const legs = Array.isArray(raw.legs) ? raw.legs : [];
  const parsedLegs = legs.map(parseLeg).filter((l): l is JourneyLeg => l !== null);
  if (parsedLegs.length === 0) return null;
  return {
    startTime: asString(raw.startDateTime),
    arrivalTime: asString(raw.arrivalDateTime),
    duration: asNumber(raw.duration) ?? 0,
    legs: parsedLegs,
    farePence: parseFare(raw.fare),
  };
}

export interface JourneySearchResult {
  journeys: JourneyOption[];
  /**
   * True when TfL returned a disambiguation result (HTTP 300) instead
   * of journeys, meaning the origin or destination was ambiguous and
   * a more specific place is needed.
   */
  disambiguated: boolean;
}

function parseJourneyResults(data: unknown): JourneySearchResult {
  if (!isRecord(data)) return { journeys: [], disambiguated: false };
  const type = asString(data.$type) ?? '';
  if (type.includes('DisambiguationResult')) return { journeys: [], disambiguated: true };
  const journeys = Array.isArray(data.journeys) ? data.journeys : [];
  const parsed = journeys
    .map(parseJourney)
    .filter((j): j is JourneyOption => j !== null);
  return { journeys: parsed, disambiguated: false };
}

async function fetchJson(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { signal: controller.signal });
    if (!response.ok) {
      if (response.status === 300) {
        // TfL returns 300 with a disambiguation body for ambiguous places.
        return await response.json();
      }
      throw new Error(`TfL request failed with HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const JOURNEY_PREFERENCES = ['LeastTime', 'LeastInterchange', 'LeastWalking'] as const;

/**
 * A journey planner source. TfL implements this today; a UK-wide
 * National Rail source would implement the same two methods and be
 * added alongside it, with the UI unchanged.
 */
export interface JourneyProvider {
  searchPlaces(query: string, fetchImpl?: typeof fetch): Promise<Place[]>;
  fetchPlace(id: string, fetchImpl?: typeof fetch): Promise<Place | null>;
  fetchJourneys(
    from: Place,
    to: Place,
    date: string,
    time: string,
    timeIs: 'Departing' | 'Arriving',
    fetchImpl?: typeof fetch,
  ): Promise<JourneySearchResult>;
}

export class TflJourneyProvider implements JourneyProvider {
  async searchPlaces(query: string, fetchImpl: typeof fetch = fetch): Promise<Place[]> {
    const url = `https://api.tfl.gov.uk/StopPoint/Search/${encodeURIComponent(query)}?modes=tube,dlr,overground,elizabeth-line,national-rail,bus`;
    const data = await fetchJson(url, fetchImpl, 15000);
    if (!isRecord(data) || !Array.isArray(data.matches)) return [];
    return data.matches.map(parsePlace).filter((p): p is Place => p !== null);
  }

  async fetchPlace(id: string, fetchImpl: typeof fetch = fetch): Promise<Place | null> {
    const url = `https://api.tfl.gov.uk/StopPoint/${encodeURIComponent(id)}`;
    const data = await fetchJson(url, fetchImpl, 15000);
    return parsePlace(data);
  }

  async fetchJourneys(
    from: Place,
    to: Place,
    date: string,
    time: string,
    timeIs: 'Departing' | 'Arriving',
    fetchImpl: typeof fetch = fetch,
  ): Promise<JourneySearchResult> {
    if (from.lat === null || from.lon === null || to.lat === null || to.lon === null) {
      throw new Error('Both places need coordinates to plan a journey.');
    }
    const fromParam = `${from.lat},${from.lon}`;
    const toParam = `${to.lat},${to.lon}`;
    const dateParam = date.replace(/-/g, '');
    const timeParam = time.replace(':', '');
    // One call per preference, in parallel: each returns successive
    // departures of its own best route, and deduping by signature
    // across all three is what surfaces genuinely different routes.
    const results = await Promise.allSettled(
      JOURNEY_PREFERENCES.map((preference) => {
        const url =
          `https://api.tfl.gov.uk/Journey/JourneyResults/${fromParam}/to/${toParam}` +
          `?date=${dateParam}&time=${timeParam}&timeIs=${timeIs}&journeyPreference=${preference}`;
        return fetchJson(url, fetchImpl, 20000).then(parseJourneyResults);
      }),
    );
    const journeys: JourneyOption[] = [];
    let disambiguated = false;
    let sawAny = false;
    for (const result of results) {
      if (result.status !== 'fulfilled') continue;
      sawAny = true;
      journeys.push(...result.value.journeys);
      disambiguated = disambiguated || result.value.disambiguated;
    }
    if (!sawAny) throw new Error('TfL journey search failed.');
    return { journeys: dedupeJourneys(journeys), disambiguated };
  }
}

/** The provider used by the app today. */
export const journeyProvider: JourneyProvider = new TflJourneyProvider();
