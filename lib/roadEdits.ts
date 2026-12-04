import { readFile, mkdir, open, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { meters, RoutingError, type GraphData } from './routing';

const coordinate = z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]);
export const roadEditSchema = z.object({
  id: z.string().uuid(), name: z.string().trim().min(1).max(100),
  from: z.number().int().nonnegative(), to: z.number().int().nonnegative(),
  points: z.array(coordinate).max(200), twoWay: z.boolean(),
});
export type RoadEdit = z.infer<typeof roadEditSchema>;
export const removedEdgeSchema = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);
export type RemovedEdge = z.infer<typeof removedEdgeSchema>;
export const editSetSchema = z.object({
  baseHash: z.string().regex(/^[a-f0-9]{64}$/), revision: z.number().int().nonnegative(),
  roads: z.array(roadEditSchema).max(300),
  removedEdges: z.array(removedEdgeSchema).max(500).default([]),
});
export type EditSet = z.infer<typeof editSetSchema>;
let basePromise: Promise<{ data: GraphData; hash: string }> | undefined;
export function getBaseGraph() {
  return basePromise ??= readFile(/* turbopackIgnore: true */ process.env.ROAD_GRAPH_PATH || path.join(process.cwd(), 'data/routing/kidapawan.graph.json'), 'utf8')
    .then(raw => ({ data: JSON.parse(raw) as GraphData, hash: createHash('sha256').update(raw).digest('hex') }))
    .catch(error => { basePromise = undefined; throw error; });
}
export function editsPath() { return process.env.ROAD_EDITS_PATH || path.join(process.cwd(), 'data/routing/local-edits.json'); }
export async function readEdits(hash: string): Promise<EditSet> {
  try {
    const result = editSetSchema.parse(JSON.parse(await readFile(/* turbopackIgnore: true */ editsPath(), 'utf8')));
    if (result.baseHash !== hash) throw new RoutingError('Road map changed. Local corrections need review against the new base map.', 503);
    return result;
  } catch (error: any) {
    if (error.code === 'ENOENT') return { baseHash: hash, revision: 0, roads: [], removedEdges: [] };
    throw error;
  }
}
export function applyRoadEdits(base: GraphData, edits: EditSet): GraphData {
  const removed = new Set<string>();
  for (const [a, b] of edits.removedEdges || []) {
    if (!base.nodes[a] || !base.nodes[b] || a === b) throw new RoutingError('Invalid removed road segment.', 400);
    removed.add(`${Math.min(a, b)}:${Math.max(a, b)}`);
  }
  const nodes = [...base.nodes];
  const edges = removed.size
    ? base.edges.filter(([from, to]) => !removed.has(`${Math.min(from, to)}:${Math.max(from, to)}`))
    : [...base.edges];
  const used = new Set<string>();
  const bounds = base.metadata.bounds;
  for (const [i, road] of edits.roads.entries()) {
    if (used.has(road.id)) throw new RoutingError('Duplicate road ID.', 400);
    used.add(road.id);
    if (!base.nodes[road.from] || !base.nodes[road.to] || road.from === road.to) throw new RoutingError('Select two different existing road nodes.', 400);
    const points = [base.nodes[road.from], ...road.points, base.nodes[road.to]];
    let previous = road.from, total = 0;
    for (let j = 1; j < points.length; j++) {
      const [lat, lng] = points[j];
      if (lat < bounds.minLat || lat > bounds.maxLat || lng < bounds.minLng || lng > bounds.maxLng) throw new RoutingError('New roads must stay within map coverage.', 400);
      const length = meters({ lat: points[j-1][0], lng: points[j-1][1] }, { lat, lng });
      if (length < .1 || length > 2000) throw new RoutingError('Road segments must be 0.1 m to 2 km. Add points along the actual road.', 400);
      total += length;
      const next = j === points.length - 1 ? road.to : nodes.push([lat, lng]) - 1;
      edges.push([previous, next, length, -(i+1)]);
      if (road.twoWay) edges.push([next, previous, length, -(i+1)]);
      previous = next;
    }
    if (total > 30000) throw new RoutingError('Each correction must be shorter than 30 km.', 400);
  }
  return { ...base, nodes, edges, metadata: { ...base.metadata, source: `${base.metadata.source}:local-${edits.revision}` } };
}

// Atomic replace plus an exclusive lock protects concurrent PM2 workers/admins.
export async function saveEdits(input: EditSet, adminId: string) {
  const base = await getBaseGraph();
  if (input.baseHash !== base.hash) throw new RoutingError('Base map changed. Reload the editor.', 409);
  applyRoadEdits(base.data, input);
  const filename = editsPath();
  await mkdir(path.dirname(filename), { recursive: true });
  let lock;
  try { lock = await open(filename + '.lock', 'wx'); }
  catch (error: any) { if (error.code === 'EEXIST') throw new RoutingError('Another save is in progress. Retry shortly.', 409); throw error; }
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    const current = await readEdits(base.hash);
    if (current.revision !== input.revision) throw new RoutingError('Another admin updated the roads. Reload before editing again.', 409);
    const next = { ...input, revision: current.revision + 1, updatedBy: adminId, updatedAt: new Date().toISOString() };
    await writeFile(filename + '.previous.json', JSON.stringify(current), { mode: 0o600 });
    await writeFile(temporary, JSON.stringify(next), { mode: 0o600 });
    await rename(temporary, filename);
    return next;
  } finally {
    await unlink(temporary).catch(() => {});
    await lock.close().catch(() => {});
    await unlink(filename + '.lock').catch(() => {});
  }
}
