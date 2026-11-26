import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { fetchLineStatuses, isDisrupted, LINES, type LineInfo, type LineStatus } from './src/tfl';
import {
  changesOf,
  journeyProvider,
  routeSignature,
  sortJourneys,
  walkingMinutesOf,
  SORT_LABELS,
  type JourneyOption,
  type Place,
  type SortKey,
} from './src/journey';
import {
  DEFAULT_COMMUTE,
  loadCommute,
  loadFavourites,
  loadSavedRoutes,
  saveFavourites,
  saveSavedRoutes,
  savedRouteFromJourney,
  WEEKDAYS,
  type CommutePreferences,
  type SavedRoute,
  type Weekday,
} from './src/storage';

type Tab = 'plan' | 'saved' | 'status';
type LoadState = 'loading' | 'ready' | 'error';

const ABBEY_WOOD: Place = { id: 'HUBABW', name: 'Abbey Wood', lat: 51.491247, lon: 0.121057, modes: ['elizabeth-line', 'national-rail'] };
const LIVERPOOL_STREET: Place = { id: 'HUBLST', name: 'Liverpool Street', lat: 51.5179, lon: -0.0826, modes: ['elizabeth-line', 'national-rail', 'overground', 'tube'] };

function todayDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function nowTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function fmtTime(iso: string | null): string {
  if (!iso) return '--:--';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function weekdayOf(date: string): Weekday {
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T12:00:00`).getDay()] as Weekday;
  return day;
}

function statusColour(status: LineStatus): string {
  if (status.severity >= 10) return '#007229';
  if (status.severity >= 8) return '#b36305';
  return '#c00000';
}

function lineIdForName(name: string | null): string | null {
  if (!name) return null;
  const match = LINES.find((l) => l.name.toLowerCase() === name.toLowerCase() || name.toLowerCase().includes(l.name.toLowerCase().split(' (')[0]));
  return match ? match.id : null;
}

function LegRow({ leg }: { leg: JourneyOption['legs'][number] }) {
  return (
    <View style={styles.legRow}>
      <Text style={styles.legMode}>{leg.modeName}</Text>
      <Text style={styles.legSummary}>{leg.summary}</Text>
      <Text style={styles.legDetail}>
        {leg.departureName} {leg.departureTime ? fmtTime(leg.departureTime) : ''} → {leg.arrivalName}{' '}
        {leg.arrivalTime ? fmtTime(leg.arrivalTime) : ''} · {leg.duration} min
        {leg.platformName ? ` · Platform ${leg.platformName}` : ''}
      </Text>
    </View>
  );
}

export default function App() {
  const [tab, setTab] = useState<Tab>('plan');

  // Plan state
  const [fromQuery, setFromQuery] = useState('Abbey Wood');
  const [toQuery, setToQuery] = useState('Liverpool Street');
  const [fromPlace, setFromPlace] = useState<Place | null>(ABBEY_WOOD);
  const [toPlace, setToPlace] = useState<Place | null>(LIVERPOOL_STREET);
  const [searching, setSearching] = useState<'from' | 'to' | null>(null);
  const [searchedField, setSearchedField] = useState<'from' | 'to'>('from');
  const [searchResults, setSearchResults] = useState<Place[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [date, setDate] = useState(todayDate());
  const [time, setTime] = useState(nowTime());
  const [timeIs, setTimeIs] = useState<'Departing' | 'Arriving'>('Departing');
  const [sortKey, setSortKey] = useState<SortKey>('fastest');
  const [journeys, setJourneys] = useState<JourneyOption[]>([]);
  const [journeyState, setJourneyState] = useState<LoadState>('ready');
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [journeyWarning, setJourneyWarning] = useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [saveName, setSaveName] = useState('');
  const [savingIndex, setSavingIndex] = useState<number | null>(null);

  // Saved state
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
  const [savedChecks, setSavedChecks] = useState<Record<string, { lineName: string; ok: boolean | null; note: string }[]>>({});
  const [checkingId, setCheckingId] = useState<string | null>(null);

  // Status state (carried over from line-check)
  const [statuses, setStatuses] = useState<LineStatus[]>([]);
  const [statusState, setStatusState] = useState<LoadState>('loading');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [commute, setCommute] = useState<CommutePreferences>(DEFAULT_COMMUTE);
  const [refreshing, setRefreshing] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    loadFavourites().then((f) => { if (mountedRef.current) setFavourites(f); });
    loadCommute().then((c) => { if (mountedRef.current) setCommute(c); });
    loadSavedRoutes().then((r) => { if (mountedRef.current) setSavedRoutes(r); });
    return () => { mountedRef.current = false; };
  }, []);

  const refreshStatuses = useCallback(async () => {
    try {
      const fresh = await fetchLineStatuses();
      if (!mountedRef.current) return;
      setStatuses(fresh);
      setStatusState('ready');
      setStatusError(null);
    } catch {
      if (!mountedRef.current) return;
      setStatusError('Could not load live status. Showing the last loaded data.');
      if (statuses.length === 0) setStatusState('error');
    }
  }, [statuses.length]);

  useEffect(() => {
    refreshStatuses();
    const timer = setInterval(refreshStatuses, 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await refreshStatuses();
    setRefreshing(false);
  }, [refreshStatuses]);

  const statusById = useMemo(() => {
    const map = new Map<string, LineStatus>();
    for (const s of statuses) map.set(s.id, s);
    return map;
  }, [statuses]);

  const sortedJourneys = useMemo(() => sortJourneys(journeys, sortKey), [journeys, sortKey]);

  async function searchPlaces(which: 'from' | 'to') {
    const query = which === 'from' ? fromQuery : toQuery;
    if (query.trim().length < 2) return;
    setSearching(which);
    setSearchedField(which);
    setSearchError(null);
    try {
      const results = await journeyProvider.searchPlaces(query.trim());
      setSearchResults(results);
      if (results.length === 0) setSearchError('No stations found for that search.');
    } catch {
      setSearchError('Station search failed. Check your connection and try again.');
    } finally {
      setSearching(null);
    }
  }

  async function pickPlace(which: 'from' | 'to', place: Place) {
    setSearchResults([]);
    try {
      const detailed = place.lat !== null && place.lon !== null ? place : await journeyProvider.fetchPlace(place.id);
      if (!detailed || detailed.lat === null || detailed.lon === null) {
        setSearchError('Could not get coordinates for that station. Pick another.');
        return;
      }
      if (which === 'from') {
        setFromPlace(detailed);
        setFromQuery(detailed.name);
      } else {
        setToPlace(detailed);
        setToQuery(detailed.name);
      }
    } catch {
      setSearchError('Could not get details for that station. Pick another.');
    }
  }

  async function searchJourneys() {
    if (!fromPlace || !toPlace) {
      setJourneyError('Pick an origin and a destination first.');
      return;
    }
    setJourneyState('loading');
    setJourneyError(null);
    setJourneyWarning(null);
    setSelectedIndex(null);
    try {
      const result = await journeyProvider.fetchJourneys(fromPlace, toPlace, date, time, timeIs);
      if (result.journeys.length === 0) {
        setJourneyError(
          result.disambiguated
            ? 'That place was ambiguous. Pick a specific station from the search results.'
            : 'No journeys found for that time. Try a different time.',
        );
        setJourneyState('error');
        return;
      }
      setJourneys(result.journeys);
      setJourneyState('ready');
    } catch {
      setJourneyError('Journey search failed. Check your connection and try again.');
      setJourneyState('error');
      if (journeys.length > 0) setJourneyWarning('Showing the last loaded journeys.');
    }
  }

  async function saveJourney(index: number) {
    const journey = sortedJourneys[index];
    if (!journey || !fromPlace || !toPlace || fromPlace.lat === null || fromPlace.lon === null || toPlace.lat === null || toPlace.lon === null) return;
    const name = saveName.trim() || `${fromPlace.name} to ${toPlace.name}`;
    const route = savedRouteFromJourney(
      name,
      { name: fromPlace.name, lat: fromPlace.lat, lon: fromPlace.lon },
      { name: toPlace.name, lat: toPlace.lat, lon: toPlace.lon },
      weekdayOf(date),
      fmtTime(journey.startTime),
      journey,
    );
    const next = [...savedRoutes, route];
    setSavedRoutes(next);
    await saveSavedRoutes(next);
    setSavingIndex(null);
    setSaveName('');
  }

  async function deleteSavedRoute(id: string) {
    const next = savedRoutes.filter((r) => r.id !== id);
    setSavedRoutes(next);
    await saveSavedRoutes(next);
  }

  async function checkSavedRoute(route: SavedRoute) {
    setCheckingId(route.id);
    try {
      const fresh = await fetchLineStatuses();
      const checks = route.legs
        .filter((leg) => leg.modeId !== 'walking')
        .map((leg) => {
          const lineId = lineIdForName(leg.lineName);
          if (!lineId) return { lineName: leg.lineName ?? leg.modeId, ok: null as boolean | null, note: 'Not tracked here' };
          const status = fresh.find((s) => s.id === lineId);
          if (!status) return { lineName: leg.lineName ?? leg.modeId, ok: null, note: 'No live status' };
          return {
            lineName: leg.lineName ?? leg.modeId,
            ok: !isDisrupted(status),
            note: status.severityDescription + (status.reason ? ` — ${status.reason}` : ''),
          };
        });
      setSavedChecks((prev) => ({ ...prev, [route.id]: checks }));
    } catch {
      setSavedChecks((prev) => ({
        ...prev,
        [route.id]: [{ lineName: 'Live status', ok: null, note: 'Could not load live status. Try again.' }],
      }));
    } finally {
      setCheckingId(null);
    }
  }

  async function toggleFavourite(lineId: string) {
    const next = favourites.includes(lineId) ? favourites.filter((id) => id !== lineId) : [...favourites, lineId];
    setFavourites(next);
    await saveFavourites(next);
  }

  const orderedLines: LineInfo[] = useMemo(() => {
    const fav = LINES.filter((l) => favourites.includes(l.id));
    const rest = LINES.filter((l) => !favourites.includes(l.id));
    return [...fav, ...rest];
  }, [favourites]);

  const disruptedFavourites = useMemo(
    () => orderedLines.filter((l) => favourites.includes(l.id) && statusById.get(l.id) && isDisrupted(statusById.get(l.id)!)),
    [orderedLines, favourites, statusById],
  );

  const renderPlan = () => (
    <View>
      <Text style={styles.sectionTitle}>Plan a journey</Text>
      <Text style={styles.label}>From</Text>
      <View style={styles.searchRow}>
        <TextInput style={styles.inputFlex} value={fromQuery} onChangeText={(t) => { setFromQuery(t); setFromPlace(null); }} placeholder="Station, e.g. Abbey Wood" />
        <Pressable style={styles.smallButton} onPress={() => searchPlaces('from')}>
          <Text style={styles.smallButtonText}>{searching === 'from' ? '…' : 'Find'}</Text>
        </Pressable>
      </View>
      <Text style={styles.label}>To</Text>
      <View style={styles.searchRow}>
        <TextInput style={styles.inputFlex} value={toQuery} onChangeText={(t) => { setToQuery(t); setToPlace(null); }} placeholder="Station, e.g. Liverpool Street" />
        <Pressable style={styles.smallButton} onPress={() => searchPlaces('to')}>
          <Text style={styles.smallButtonText}>{searching === 'to' ? '…' : 'Find'}</Text>
        </Pressable>
      </View>
      {searchResults.length > 0 && (
        <View style={styles.resultsBox}>
          {searchResults.slice(0, 8).map((place) => (
            <Pressable key={place.id} style={styles.searchResult} onPress={() => pickPlace(searchedField, place)}>
              <Text style={styles.searchResultText}>{place.name}</Text>
              <Text style={styles.searchResultModes}>{place.modes.join(', ')}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {searchError && <Text style={styles.errorText}>{searchError}</Text>}
      <View style={styles.row}>
        <View style={styles.halfField}>
          <Text style={styles.label}>Date</Text>
          <TextInput style={styles.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
        </View>
        <View style={styles.halfField}>
          <Text style={styles.label}>Time</Text>
          <TextInput style={styles.input} value={time} onChangeText={setTime} placeholder="HH:MM" />
        </View>
      </View>
      <View style={styles.row}>
        {(['Departing', 'Arriving'] as const).map((option) => (
          <Pressable key={option} style={[styles.chip, timeIs === option && styles.chipActive]} onPress={() => setTimeIs(option)}>
            <Text style={[styles.chipText, timeIs === option && styles.chipTextActive]}>{option}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable style={styles.primaryButton} onPress={searchJourneys}>
        <Text style={styles.primaryButtonText}>Search journeys</Text>
      </Pressable>
      {journeyWarning && <Text style={styles.warningText}>{journeyWarning}</Text>}
      {journeyState === 'loading' && <ActivityIndicator style={styles.spinner} />}
      {journeyState === 'error' && journeyError && (
        <View>
          <Text style={styles.errorText}>{journeyError}</Text>
          <Pressable style={styles.smallButton} onPress={searchJourneys}>
            <Text style={styles.smallButtonText}>Retry</Text>
          </Pressable>
        </View>
      )}
      {sortedJourneys.length > 0 && (
        <View>
          <Text style={styles.sectionTitle}>
            {sortedJourneys.length} route{sortedJourneys.length === 1 ? '' : 's'} — compare, don't just take the first
          </Text>
          <View style={styles.row}>
            {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
              <Pressable key={key} style={[styles.chip, sortKey === key && styles.chipActive]} onPress={() => setSortKey(key)}>
                <Text style={[styles.chipText, sortKey === key && styles.chipTextActive]}>{SORT_LABELS[key]}</Text>
              </Pressable>
            ))}
          </View>
          {sortedJourneys.map((journey, index) => {
            const isBest = index === 0;
            const modes = [...new Set(journey.legs.filter((l) => l.modeId !== 'walking').map((l) => l.modeName))].join(' · ');
            return (
              <Pressable
                key={`${routeSignature(journey)}-${journey.startTime}`}
                style={[styles.journeyCard, selectedIndex === index && styles.journeyCardSelected]}
                onPress={() => setSelectedIndex(selectedIndex === index ? null : index)}
              >
                <View style={styles.journeyHeader}>
                  <Text style={styles.journeyTimes}>{fmtTime(journey.startTime)} → {fmtTime(journey.arrivalTime)}</Text>
                  {isBest && <Text style={styles.bestBadge}>{SORT_LABELS[sortKey]}</Text>}
                </View>
                <Text style={styles.journeyMeta}>
                  {journey.duration} min · {changesOf(journey)} change{changesOf(journey) === 1 ? '' : 's'} · {walkingMinutesOf(journey)} min walking
                  {journey.farePence !== null ? ` · £${(journey.farePence / 100).toFixed(2)}` : ''}
                </Text>
                <Text style={styles.journeyModes}>{modes || 'Walking only'}</Text>
                {selectedIndex === index && (
                  <View>
                    {journey.legs.map((leg, legIndex) => (
                      <LegRow key={legIndex} leg={leg} />
                    ))}
                    {savingIndex === index ? (
                      <View>
                        <TextInput style={styles.input} value={saveName} onChangeText={setSaveName} placeholder="Route name, e.g. Morning commute" />
                        <Pressable style={styles.primaryButton} onPress={() => saveJourney(index)}>
                          <Text style={styles.primaryButtonText}>Save this route</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <Pressable style={styles.smallButton} onPress={() => { setSavingIndex(index); setSaveName(`${fromPlace?.name ?? ''} to ${toPlace?.name ?? ''}`); }}>
                        <Text style={styles.smallButtonText}>Save this route</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );

  const renderSaved = () => (
    <View>
      <Text style={styles.sectionTitle}>Saved routes</Text>
      <Text style={styles.helperText}>
        Saved routes live on this device. Tap “Check now” to see live line status for that route, right here in the app.
      </Text>
      {savedRoutes.length === 0 && <Text style={styles.helperText}>No saved routes yet. Search a journey on the Plan tab and save one.</Text>}
      {savedRoutes.map((route) => {
        const checks = savedChecks[route.id];
        const disrupted = checks?.some((c) => c.ok === false);
        return (
          <View key={route.id} style={styles.journeyCard}>
            <Text style={styles.journeyTimes}>{route.name}</Text>
            <Text style={styles.journeyMeta}>
              {route.fromName} → {route.toName} · {route.day}s · {route.time}
            </Text>
            <Text style={styles.journeyModes}>
              {[...new Set(route.legs.filter((l) => l.modeId !== 'walking').map((l) => l.lineName ?? l.modeId))].join(' · ') || 'Walking only'}
            </Text>
            {disrupted && <Text style={styles.alertText}>Disruption on this route — check the details below.</Text>}
            {checks && checks.map((check, i) => (
              <Text key={i} style={[styles.checkLine, check.ok === false && styles.checkLineBad]}>
                {check.ok === true ? '✓ ' : check.ok === false ? '! ' : '· '}
                {check.lineName}: {check.note}
              </Text>
            ))}
            <View style={styles.row}>
              <Pressable style={styles.smallButton} onPress={() => checkSavedRoute(route)}>
                <Text style={styles.smallButtonText}>{checkingId === route.id ? 'Checking…' : 'Check now'}</Text>
              </Pressable>
              <Pressable style={styles.smallButton} onPress={() => deleteSavedRoute(route.id)}>
                <Text style={styles.smallButtonText}>Delete</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );

  const renderStatus = () => (
    <View>
      <Text style={styles.sectionTitle}>Live line status</Text>
      {statusError && <Text style={styles.warningText}>{statusError}</Text>}
      {statusState === 'loading' && <ActivityIndicator style={styles.spinner} />}
      {statusState === 'error' && statuses.length === 0 && (
        <View>
          <Text style={styles.errorText}>Could not load live status.</Text>
          <Pressable style={styles.smallButton} onPress={refreshStatuses}>
            <Text style={styles.smallButtonText}>Retry</Text>
          </Pressable>
        </View>
      )}
      {disruptedFavourites.length > 0 && (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            Disruption on a favourite: {disruptedFavourites.map((l) => l.name).join(', ')}
          </Text>
        </View>
      )}
      {orderedLines.map((line) => {
        const status = statusById.get(line.id);
        const isFavourite = favourites.includes(line.id);
        return (
          <View key={line.id} style={styles.lineRow}>
            <View style={[styles.lineBadge, { backgroundColor: line.colour }]} />
            <View style={styles.lineText}>
              <Text style={styles.lineName}>{line.name}</Text>
              <Text style={[styles.lineStatus, status ? { color: statusColour(status) } : undefined]}>
                {status ? status.severityDescription : 'Loading…'}
              </Text>
              {status?.reason && <Text style={styles.lineReason}>{status.reason}</Text>}
            </View>
            <Pressable style={styles.starButton} onPress={() => toggleFavourite(line.id)}>
              <Text style={styles.starText}>{isFavourite ? '★' : '☆'}</Text>
            </Pressable>
          </View>
        );
      })}
      <Text style={styles.helperText}>
        Commute: {commute.homeStation} to {commute.workStation}, weekdays at {commute.morningTime} and {commute.eveningTime}.
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>triple</Text>
        <Text style={styles.subtitle}>Compare every route, not just the direct one</Text>
      </View>
      <View style={styles.tabs}>
        {(['plan', 'saved', 'status'] as Tab[]).map((t) => (
          <Pressable key={t} style={[styles.tab, tab === t && styles.tabActive]} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'plan' ? 'Plan' : t === 'saved' ? 'Saved' : 'Status'}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView
        style={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {tab === 'plan' && renderPlan()}
        {tab === 'saved' && renderSaved()}
        {tab === 'status' && renderStatus()}
        <View style={styles.footer} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  alertText: { color: '#c00000', fontSize: 14, fontWeight: '600', marginTop: 6 },
  banner: { backgroundColor: '#fde8e8', borderRadius: 8, marginBottom: 12, padding: 12 },
  bannerText: { color: '#c00000', fontSize: 14, fontWeight: '600' },
  bestBadge: { backgroundColor: '#007229', borderRadius: 10, color: '#fff', fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2 },
  checkLine: { color: '#333', fontSize: 14, marginTop: 4 },
  checkLineBad: { color: '#c00000', fontWeight: '600' },
  chip: { borderColor: '#ccc', borderRadius: 16, borderWidth: 1, marginBottom: 8, marginRight: 8, paddingHorizontal: 12, paddingVertical: 6 },
  chipActive: { backgroundColor: '#111', borderColor: '#111' },
  chipText: { color: '#333', fontSize: 14 },
  chipTextActive: { color: '#fff' },
  container: { backgroundColor: '#fff', flex: 1 },
  errorText: { color: '#c00000', fontSize: 14, marginVertical: 8 },
  footer: { height: 40 },
  halfField: { flex: 1, marginRight: 8 },
  header: { paddingHorizontal: 16, paddingTop: 48 },
  helperText: { color: '#666', fontSize: 14, marginBottom: 12 },
  input: { borderColor: '#ccc', borderRadius: 8, borderWidth: 1, fontSize: 16, marginBottom: 8, padding: 10 },
  inputFlex: { borderColor: '#ccc', borderRadius: 8, borderWidth: 1, flex: 1, fontSize: 16, padding: 10 },
  journeyCard: { borderColor: '#ddd', borderRadius: 10, borderWidth: 1, marginBottom: 12, padding: 12 },
  journeyCardSelected: { borderColor: '#111', borderWidth: 2 },
  journeyHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  journeyMeta: { color: '#333', fontSize: 14, marginTop: 4 },
  journeyModes: { color: '#666', fontSize: 14, marginTop: 2 },
  journeyTimes: { fontSize: 17, fontWeight: '700' },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 4, marginTop: 8 },
  legDetail: { color: '#555', fontSize: 13, marginTop: 2 },
  legMode: { fontSize: 14, fontWeight: '700' },
  legRow: { borderTopColor: '#eee', borderTopWidth: 1, marginTop: 8, paddingTop: 8 },
  legSummary: { fontSize: 14 },
  lineBadge: { borderRadius: 6, height: 24, width: 24 },
  lineName: { fontSize: 16, fontWeight: '600' },
  lineReason: { color: '#555', fontSize: 13, marginTop: 2 },
  lineRow: { alignItems: 'flex-start', borderBottomColor: '#eee', borderBottomWidth: 1, flexDirection: 'row', paddingVertical: 10 },
  lineStatus: { fontSize: 14, marginTop: 2 },
  lineText: { flex: 1, marginLeft: 12 },
  primaryButton: { alignItems: 'center', backgroundColor: '#111', borderRadius: 8, marginVertical: 10, padding: 12 },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  resultsBox: { borderColor: '#ddd', borderRadius: 8, borderWidth: 1, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap' },
  scroll: { flex: 1, paddingHorizontal: 16 },
  searchResult: { borderBottomColor: '#eee', borderBottomWidth: 1, padding: 10 },
  searchResultModes: { color: '#666', fontSize: 12 },
  searchResultText: { fontSize: 15, fontWeight: '600' },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginVertical: 12 },
  smallButton: { alignItems: 'center', backgroundColor: '#eee', borderRadius: 8, marginRight: 8, marginVertical: 6, paddingHorizontal: 14, paddingVertical: 8 },
  smallButtonText: { fontSize: 14, fontWeight: '600' },
  spinner: { marginVertical: 16 },
  starButton: { padding: 4 },
  starText: { fontSize: 20 },
  subtitle: { color: '#666', fontSize: 14, marginBottom: 12 },
  tab: { borderBottomColor: 'transparent', borderBottomWidth: 2, flex: 1, paddingVertical: 10 },
  tabActive: { borderBottomColor: '#111' },
  tabText: { color: '#666', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  tabTextActive: { color: '#111' },
  tabs: { borderBottomColor: '#ddd', borderBottomWidth: 1, flexDirection: 'row', paddingHorizontal: 16 },
  title: { fontSize: 28, fontWeight: '800' },
  warningText: { color: '#b36305', fontSize: 14, marginVertical: 8 },
});
