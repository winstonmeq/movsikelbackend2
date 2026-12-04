# Kidapawan road routing

The backend loads `data/routing/kidapawan.graph.json` once per process. This derived OpenStreetMap database is distributed under ODbL 1.0: https://opendatacommons.org/licenses/odbl/1-0/. Attribution: OpenStreetMap contributors, https://www.openstreetmap.org/copyright. Source extract: Geofabrik Philippines, https://download.geofabrik.de/asia/philippines.html. Source filename and SHA-256 are recorded in the accompanying metadata JSON.

## Rebuild

Requires Python 3.11+ and the source .osm.pbf (not committed):

```powershell
python -m pip install -r scripts/routing/requirements.txt
python scripts/routing/build_graph.py C:\Users\winst\Downloads\philippines-261203.osm.pbf
npx tsx tests/routing.test.mts
npx tsx scripts/routing/benchmark.mts
```

The builder retains original node identities and all segment geometry within the configured bounds (Kidapawan plus buffer). It respects one-way roads, basic node-via turn restrictions, access tags and barriers. Unsupported conditional/complex restrictions conservatively exclude roads. `local-overrides.json` accepts `blockedWayIds` for locally verified exclusions; rebuild after changing it. This motor-vehicle profile is not yet verified for local tricycle restrictions. Validate common passenger/driver journeys locally before release, including bridges, private roads and restricted highways.

## Runtime and rollout

Deploy the backend and graph together before releasing the updated mobile apps. Run the normal production build and restart the existing backend process. Do not create duplicate fork processes on the same port. A process restart is required after replacing the graph. `ROAD_GRAPH_PATH` optionally overrides its absolute location. Each PM2 process loads its own copy (standalone benchmark used about 99 MB total JS heap; production usage will be higher).

Authenticated `GET /api/directions` accepts `originLat`, `originLng`, `destinationLat`, `destinationLng`. It returns `data.route` with distanceMeters, estimated durationSeconds, coordinates as `[latitude, longitude]`, snapped endpoints and snap offsets. Coordinates follow roads; off-road connectors are not included. Pins farther than 150 metres from the nearest accessible road, disconnected routes and out-of-coverage locations return 422. There is no straight-line fallback. Search timeout/load failure returns 503. Duration assumes 20 km/h, not live traffic.

For standard bookings, `/api/rides/request` recomputes road distance and fare on the server rather than trusting mobile-supplied distance. Shared pickup-only rides keep their existing behavior. Mobile route refresh is throttled; the route endpoint is limited to 30 requests/minute per user. Routing uses A* with an admissible distance lower bound and rejects disconnected road components before searching. API searches yield to the event loop after approximately 8 ms of search work, with a 1,000 ms active-search budget and a bounded state count. Sample latency is not a concurrency/load-test guarantee.

## Local verification

`npx tsx tests/routing.test.mts` checks weighted shortest paths, partial edges, one-way travel, turn restrictions, disconnected crossings and coverage. `npx tsx scripts/routing/benchmark.mts` reports real-data timings and compares returned geometry length to route distance. The raw country PBF is intentionally excluded from Git.
