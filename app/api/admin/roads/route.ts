import { NextRequest } from 'next/server';
import { z } from 'zod';
import { withAdmin } from '@/lib/admin';
import { ok, fail } from '@/lib/http';
import { getBaseGraph, readEdits, editSetSchema, saveEdits, applyRoadEdits } from '@/lib/roadEdits';
import { RoadGraph, RoutingError } from '@/lib/routing';

export const runtime = 'nodejs';
function failure(error: unknown) {
  if (error instanceof SyntaxError) return fail('Invalid JSON.', 400);
  if (error instanceof RoutingError) return fail(error.message, error.status);
  console.error('[road-editor]', error);
  return fail('Cannot load or save road corrections. Check server storage and map version.', 503);
}
export async function GET(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const base = await getBaseGraph();
      const edits = await readEdits(base.hash);
      const raw = req.nextUrl.searchParams.get('bbox');
      if (!raw) return ok({ edits, bounds: base.data.metadata.bounds, nodeCount: base.data.nodes.length, edgeCount: base.data.edges.length });
      const parsed = z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()]).safeParse(raw.split(',').map(Number));
      if (!parsed.success) return fail('Invalid map bounds.', 400);
      const [south, west, north, east] = parsed.data;
      if (north <= south || east <= west) return fail('Invalid map bounds.', 400);
      const nodes: Record<number, [number, number]> = {}, edges: number[][] = [];
      const seen = new Set<string>();
      let truncated = false;
      for (const [from, to, , way] of base.data.edges) {
        const a = base.data.nodes[from], b = base.data.nodes[to];
        if (Math.max(a[0],b[0]) < south || Math.min(a[0],b[0]) > north || Math.max(a[1],b[1]) < west || Math.min(a[1],b[1]) > east) continue;
        const key = `${Math.min(from,to)}:${Math.max(from,to)}:${way}`;
        if (seen.has(key)) continue;
        if (edges.length >= 10000) { truncated = true; break; }
        seen.add(key); nodes[from] = a; nodes[to] = b; edges.push([from,to,way]);
      }
      // Saved correction and removed-road endpoints (plus intermediate custom nodes) remain visible even when outside the viewport.
      const customNodes: Record<number, [number, number]> = {};
      let nextNodeId = base.data.nodes.length;
      for (const road of edits.roads) {
        nodes[road.from] = base.data.nodes[road.from] ?? customNodes[road.from];
        nodes[road.to] = base.data.nodes[road.to] ?? customNodes[road.to];
        for (const pt of road.points) {
          const id = nextNodeId++;
          const pair: [number, number] = [pt[0], pt[1]];
          nodes[id] = pair;
          customNodes[id] = pair;
        }
      }
      for (const [a, b] of edits.removedEdges || []) { nodes[a] = base.data.nodes[a]; nodes[b] = base.data.nodes[b]; }
      return ok({ nodes, customNodes, edges, truncated, baseHash: base.hash });
    } catch (error) { return failure(error); }
  });
}
export async function PUT(req: NextRequest) {
  return withAdmin(req, async admin => {
    try {
      const text = await req.text();
      if (text.length > 10_000_000) return fail('Too many road points.', 413);
      const input = editSetSchema.safeParse(JSON.parse(text));
      if (!input.success) return fail('Invalid road corrections.', 400);
      return ok({ edits: await saveEdits(input.data, admin.sub) });
    } catch (error) { return failure(error); }
  });
}
const point = z.object({ lat: z.number().finite(), lng: z.number().finite() });
export async function POST(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const text = await req.text();
      if (text.length > 10_000_000) return fail('Too many road points.', 413);
      const input = z.object({ edits: editSetSchema, origin: point, destination: point }).safeParse(JSON.parse(text));
      if (!input.success) return fail('Invalid route preview.', 400);
      const base = await getBaseGraph();
      if (input.data.edits.baseHash !== base.hash) return fail('Base map changed. Reload the editor.', 409);
      const graph = new RoadGraph(applyRoadEdits(base.data, input.data.edits));
      return ok({ route: await graph.routeAsync(input.data.origin, input.data.destination) });
    } catch (error) { return failure(error); }
  });
}
