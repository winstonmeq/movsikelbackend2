# Admin Road Network

Open `/admin`, sign in as an admin, then select **Road Network**.

1. Pan/zoom to the missing road. Blue lines are the exact imported routing graph; the background OpenStreetMap tiles are only a reference and can differ from the imported snapshot.
2. Zoom to 15 or higher. Click **Draw road**, then a blue connection node, intermediate points following the physical road, and a second blue node. Nodes are explicit: visually crossing another road does not join it. Add separate corrections ending at each junction that must connect.
3. Give the road a name. Choose two-way, or uncheck it for travel from start to end. Click **Add to draft**.
4. Click **Select test points**, choose pickup and destination, then **Test route**. Green geometry and distance include the current draft, without changing passenger routes.
5. Click **Save & apply**. The server validates bounds, node identities, segment lengths, and edit count. New routing requests in each PM2 process observe the revision within approximately one second. Requests already running may finish on the previous graph. Existing booking fares are not recalculated.

Remove a correction or change its direction in the list, then save again. To change its shape, remove it and redraw before saving. Only add roads verified as physically connected and accessible for the service; the editor does not infer access or bridges from the background map. Intermediate shape points are not junctions. This version connects existing base nodes; it does not create branches attached to intermediate correction nodes or edit original OSM turn restrictions.

## Persistent storage and deployment

The base graph stays in Git. Admin corrections default to `data/routing/local-edits.json` and are **ignored by Git**. `git pull` and builds preserve them in an in-place deployment. A `.previous.json` file retains the immediately previous revision. Back up these files with server data; copying only the repository to another server does not copy corrections.

For release-directory deployments or containers, set `ROAD_EDITS_PATH` to an absolute path in a persistent writable directory/volume, shared by all PM2 workers on that host. Set the same path for every worker. This file-based editor does not synchronize separate VPS hosts. Make the directory writable only by the backend service account. Never put corrections under `public/`.

Saves use an exclusive filesystem lock, revision checks, and atomic rename. A stale browser receives a conflict instead of overwriting another admin. Reload the tab after a conflict. If a server is killed during a save, a `.lock` file may remain: stop all writers, inspect the current/previous JSON, remove only that stale lock, then restart. Do not remove a lock while a save is running.

The SHA-256 of the complete base graph binds correction node indices to their original graph. A different imported graph requires explicit correction migration/review; routing fails closed rather than silently attaching roads to unrelated nodes. Restart the backend when replacing the base graph. Never blindly change the saved hash to bypass this protection.

The importer currently excludes `trunk` and `trunk_link`. Some national highways may use those tags; they are not automatically enabled by the editor. Background tiles can help trace locally verified missing connections. Corrections need no Philippines PBF download or rebuild.

Validation: `npx tsx tests/road-edits.test.mts`, `npx tsx tests/routing.test.mts`, `npx tsx tests/directions.test.mts`, and `npx tsc --noEmit`.
