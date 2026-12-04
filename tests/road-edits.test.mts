import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { RoadGraph, findRoadRoute, type GraphData } from '../lib/routing';
import { applyRoadEdits, getBaseGraph, readEdits, saveEdits, type EditSet } from '../lib/roadEdits';

const dir = await mkdtemp(path.join(os.tmpdir(), 'movsikel-roads-test-'));
process.env.ROAD_GRAPH_PATH = path.join(dir, 'base.json');
process.env.ROAD_EDITS_PATH = path.join(dir, 'edits.json');
const base: GraphData = {
  metadata: { version: 1, source: 'fixture', bounds: { minLat: 6, maxLat: 8, minLng: 124, maxLng: 126 } },
  nodes: [[7,125],[7,125.001],[7,125.003],[7,125.004]],
  edges: [[0,1,110,1],[1,0,110,1],[2,3,110,2],[3,2,110,2]], restrictions: [],
};
const origin = { lat: 7, lng: 125 }, destination = { lat: 7, lng: 125.004 };
try {
  await writeFile(process.env.ROAD_GRAPH_PATH, JSON.stringify(base));
  const { hash } = await getBaseGraph();
  const initial = await readEdits(hash);
  assert.equal(initial.revision, 0);
  await assert.rejects(() => findRoadRoute(origin, destination), /No connected/);
  const input: EditSet = { ...initial, roads: [{ id: randomUUID(), name: 'Missing connection', from: 1, to: 2, points: [[7,125.002]], twoWay: false }] };
  const preview = new RoadGraph(applyRoadEdits(base, input));
  assert.ok(preview.route(origin, destination).distanceMeters > 400);
  assert.throws(() => preview.route(destination, origin), /No connected/);
  assert.equal(base.nodes.length, 4, 'preview does not mutate the base');
  assert.equal(base.edges.length, 4);
  assert.throws(() => applyRoadEdits(base, { ...input, roads: [{ ...input.roads[0], from: 999 }] }), /existing road nodes/);
  assert.throws(() => applyRoadEdits(base, { ...input, roads: [{ ...input.roads[0], points: [[20,125]] }] }), /coverage/);
  assert.throws(() => applyRoadEdits(base, { ...input, roads: [input.roads[0], input.roads[0]] }), /Duplicate/);
  assert.throws(() => applyRoadEdits(base, { ...input, roads: [{ ...input.roads[0], points: [[7,125.1]] }] }), /segments/);
  const results = await Promise.allSettled([saveEdits(input, 'admin1'), saveEdits(input, 'admin2')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, 'one writer wins');
  const saved = await readEdits(hash);
  assert.equal(saved.revision, 1);
  await assert.rejects(() => saveEdits(input, 'admin3'), /Another admin/);
  await assert.rejects(() => saveEdits({ ...saved, baseHash: 'a'.repeat(64) }, 'admin3'), /Base map changed/);
  await setTimeout(1100);
  const routed = await findRoadRoute(origin, destination);
  assert.match(routed.graphVersion, /local-1$/);
  assert.ok(routed.distanceMeters > 400);
  await saveEdits({ ...saved, roads: [] }, 'admin1');
  await setTimeout(1100);
  await assert.rejects(() => findRoadRoute(origin, destination), /No connected/, 'cached old routes cannot survive a new revision');
  const backup = JSON.parse(await readFile(process.env.ROAD_EDITS_PATH + '.previous.json', 'utf8'));
  assert.equal(backup.revision, 1);
  await writeFile(process.env.ROAD_EDITS_PATH, JSON.stringify({ ...saved, baseHash: 'b'.repeat(64) }));
  await assert.rejects(() => readEdits(hash), /need review/);
  console.log('PASS: road connections, one-way, validation, immutable preview, concurrent saves, stale edits, backups, hot reload and route cache invalidation');
} finally {
  for (const file of ['base.json', 'edits.json', 'edits.json.previous.json', 'edits.json.lock']) await unlink(path.join(dir, file)).catch(() => {});
  await rmdir(dir);
}

