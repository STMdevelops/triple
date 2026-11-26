// Local persistence for triple. Everything is stored on-device with
// AsyncStorage. There are no accounts and nothing is sent to a server.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { JourneyOption } from './journey';

const FAVOURITES_KEY = 'triple:favourites:v1';
const COMMUTE_KEY = 'triple:commute:v1';
const SAVED_ROUTES_KEY = 'triple:saved-routes:v1';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface CommutePreferences {
  morningTime: string;
  eveningTime: string;
  days: Weekday[];
  homeStation: string;
  workStation: string;
}

export const DEFAULT_COMMUTE: CommutePreferences = {
  morningTime: '07:30',
  eveningTime: '17:30',
  days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
  homeStation: 'Abbey Wood',
  workStation: 'Liverpool Street',
};

export const DEFAULT_FAVOURITES: string[] = ['elizabeth'];

export async function loadFavourites(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(FAVOURITES_KEY);
    if (!raw) return DEFAULT_FAVOURITES;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FAVOURITES;
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return DEFAULT_FAVOURITES;
  }
}

export async function saveFavourites(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(FAVOURITES_KEY, JSON.stringify(ids));
}

export async function loadCommute(): Promise<CommutePreferences> {
  try {
    const raw = await AsyncStorage.getItem(COMMUTE_KEY);
    if (!raw) return DEFAULT_COMMUTE;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_COMMUTE;
    const p = parsed as Partial<CommutePreferences>;
    return {
      morningTime: typeof p.morningTime === 'string' ? p.morningTime : DEFAULT_COMMUTE.morningTime,
      eveningTime: typeof p.eveningTime === 'string' ? p.eveningTime : DEFAULT_COMMUTE.eveningTime,
      days: Array.isArray(p.days)
        ? p.days.filter((d): d is Weekday => (WEEKDAYS as readonly string[]).includes(d))
        : DEFAULT_COMMUTE.days,
      homeStation: typeof p.homeStation === 'string' ? p.homeStation : DEFAULT_COMMUTE.homeStation,
      workStation: typeof p.workStation === 'string' ? p.workStation : DEFAULT_COMMUTE.workStation,
    };
  } catch {
    return DEFAULT_COMMUTE;
  }
}

export async function saveCommute(prefs: CommutePreferences): Promise<void> {
  await AsyncStorage.setItem(COMMUTE_KEY, JSON.stringify(prefs));
}

/** A leg summary kept with a saved route, so the saved tab can check
 * live line status for that route without re-planning it. */
export interface SavedLeg {
  modeId: string;
  lineName: string | null;
  departureName: string;
  arrivalName: string;
}

export interface SavedRoute {
  id: string;
  name: string;
  fromName: string;
  fromLat: number;
  fromLon: number;
  toName: string;
  toLat: number;
  toLon: number;
  /** Weekday the route is travelled, e.g. "Mon". */
  day: Weekday;
  /** Departure time, "HH:MM". */
  time: string;
  legs: SavedLeg[];
  createdAt: string;
}

export function savedRouteFromJourney(
  name: string,
  from: { name: string; lat: number; lon: number },
  to: { name: string; lat: number; lon: number },
  day: Weekday,
  time: string,
  journey: JourneyOption,
): SavedRoute {
  return {
    id: `${Date.now()}-${Math.floor(Math.random() * 100000)}`,
    name,
    fromName: from.name,
    fromLat: from.lat,
    fromLon: from.lon,
    toName: to.name,
    toLat: to.lat,
    toLon: to.lon,
    day,
    time,
    legs: journey.legs.map((leg) => ({
      modeId: leg.modeId,
      lineName: leg.lineName,
      departureName: leg.departureName,
      arrivalName: leg.arrivalName,
    })),
    createdAt: new Date().toISOString(),
  };
}

export async function loadSavedRoutes(): Promise<SavedRoute[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_ROUTES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is SavedRoute =>
        typeof r === 'object' &&
        r !== null &&
        typeof (r as SavedRoute).id === 'string' &&
        typeof (r as SavedRoute).name === 'string' &&
        typeof (r as SavedRoute).fromName === 'string' &&
        typeof (r as SavedRoute).toName === 'string' &&
        Array.isArray((r as SavedRoute).legs),
    );
  } catch {
    return [];
  }
}

export async function saveSavedRoutes(routes: SavedRoute[]): Promise<void> {
  await AsyncStorage.setItem(SAVED_ROUTES_KEY, JSON.stringify(routes));
}
