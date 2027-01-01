# triple

A trip transport planner, built on the line-check MVP. Plan a journey, compare every route side by side, save routes and check their live status.

No payment features, no booking or checkout, no accounts, no push notifications. London and TfL only for now.

## Why triple exists

Trainline prioritises direct trips and makes it clunky to see the best or fastest routes and other potential journeys. triple shows all viable routes as a comparison table, ranked by what you choose: fastest, fewest changes, earliest arrival, or least walking.

## What it does

- **Plan**: search an origin and destination, date and time, departing or arriving. Results are a comparison table, not a single best result, with total duration, changes, departure and arrival times, and modes for each option. Tap a result for the full leg-by-leg breakdown, including walking legs, transfer waits and platforms where TfL provides them.
- **Saved routes**: save a route with a name and a travel day and time. Saved routes live on the device. On the Saved tab, "Check now" shows live line status for that route's lines, with a disruption alert when one is affected.
- **Live status**: the same 19 TfL lines as line-check, with disruption descriptions, favourites shown first, and pull to refresh.

## How the comparison works

The TfL Journey Planner API returns successive departures of the same route from one call, not distinct alternatives, and changing the journey preference alone does not change the route for many pairs. triple queries all three preferences (LeastTime, LeastInterchange, LeastWalking) in parallel and dedupes by route signature (the sequence of non-walking legs). That is what surfaces genuinely different routes when they exist. A pair with only one sensible route, such as Abbey Wood to Liverpool Street, correctly yields one comparison row.

## Data

Transport for London Unified API, https://api.tfl.gov.uk. No API key. Anonymous requests are rate limited by TfL (50 requests/minute at the time of writing).

## Scope and limits

- London and TfL only. UK-wide National Rail is not covered in this MVP.
- No fares are shown unless TfL supplies them for a journey; most TfL journeys return no fare.
- Saved-route checks are in-app only. There is no backend, so there are no push notifications.
- The comparison engine is structured so a UK-wide National Rail source can plug in later: see `JourneyProvider` in `src/journey.ts`.

## Run it

```sh
npm install
npm start
```

Install Expo Go on your iPhone, connect the phone to the same Wi-Fi as the computer, and scan the QR code shown by `npm start`. No Apple Developer Program is needed for that. Only public App Store distribution needs it, which is not part of this project.

For the web build:

```sh
npx expo export --platform web
```

## Brand assets

The converging-routes mark is the source for the iOS app icon, splash artwork,
Android launcher/adaptive icons (including themed monochrome), and web favicon.
The Android foreground is transparent and padded for launcher masking. Keep the
approved mark consistent when exporting to the Poseidon web subpath.

## Tests

```sh
npm test
npm run typecheck
```

## Licence

MIT, Sean Marandure, 2026.
