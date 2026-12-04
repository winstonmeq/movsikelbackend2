import { getBaseGraph, readEdits, applyRoadEdits } from './roadEdits';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';

export type Point = { lat: number; lng: number };
type Edge = [number, number, number, number]; // from, to, meters, OSM way ID
export type GraphData = {
  metadata: { version: number; source: string; bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }; [key: string]: unknown };
  nodes: [number, number][];
  edges: Edge[];
  restrictions: [number, number, number[], string][];
};
export class RoutingError extends Error {
  constructor(message: string, public status = 422) { super(message); }
}
export function meters(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat-a.lat)*rad/2)**2 + Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
class Heap {
  private values: [number,number,number][] = [];
  push(item: [number,number,number]) {
    let i = this.values.length; this.values.push(item);
    while (i > 0) {
      const p = (i-1)>>1;
      if (this.values[p][0] <= item[0]) break;
      this.values[i] = this.values[p]; i = p;
    }
    this.values[i] = item;
  }
  pop() {
    const first = this.values[0]; const last = this.values.pop();
    if (this.values.length && last) {
      let i = 0;
      while (i*2+1 < this.values.length) {
        let child = i*2+1;
        if (child+1 < this.values.length && this.values[child+1][0] < this.values[child][0]) child++;
        if (last[0] <= this.values[child][0]) break;
        this.values[i] = this.values[child]; i = child;
      }
      this.values[i] = last;
    }
    return first;
  }
  get size() { return this.values.length; }
}
type Snap = { edge: number; fraction: number; point: Point; distance: number };
export type RoadRoute = {
  distanceMeters: number; durationSeconds: number; coordinates: [number,number][];
  snappedOrigin: Point; snappedDestination: Point; originSnapMeters: number; destinationSnapMeters: number;
  source: 'local-osm'; graphVersion: string; attribution: string;
};

export class RoadGraph {
  private outgoing: number[][];
  private grid = new Map<string,number[]>();
  private turns = new Map<number, GraphData['restrictions']>();
  private readonly cell = .002;
  private components: Int32Array;
  private heuristicScale = Infinity;
  private readonly longitudeScale: number;
  private planarDistance(a: Point, b: Point) {
    return Math.hypot((a.lng-b.lng)*this.longitudeScale, a.lat-b.lat);
  }
  private component(node: number): number {
    let root = node;
    while (this.components[root] !== root) root = this.components[root];
    while (this.components[node] !== node) {
      const next = this.components[node]; this.components[node] = root; node = next;
    }
    return root;
  }
  constructor(public readonly data: GraphData) {
    if (data.metadata.version !== 1 || !data.nodes.length || !data.edges.length) throw new Error('Invalid road graph');
    this.outgoing = data.nodes.map(() => []);
    this.longitudeScale = Math.cos(Math.max(Math.abs(data.metadata.bounds.minLat), Math.abs(data.metadata.bounds.maxLat))*Math.PI/180);
    this.components = Int32Array.from(data.nodes.map((_,i)=>i));
    data.edges.forEach((e,i) => {
      if (!data.nodes[e[0]] || !data.nodes[e[1]] || !Number.isFinite(e[2]) || e[2] <= 0) throw new Error('Invalid road edge');
      this.outgoing[e[0]].push(i);
      const a = this.point(e[0]), b = this.point(e[1]);
      const length = this.planarDistance(a,b);
      if (length > 0) this.heuristicScale = Math.min(this.heuristicScale, e[2]/length);
      const fromRoot=this.component(e[0]), toRoot=this.component(e[1]);
      if (fromRoot !== toRoot) this.components[fromRoot]=toRoot;
      for (let x = Math.floor(Math.min(a.lng,b.lng)/this.cell); x <= Math.floor(Math.max(a.lng,b.lng)/this.cell); x++) {
        for (let y = Math.floor(Math.min(a.lat,b.lat)/this.cell); y <= Math.floor(Math.max(a.lat,b.lat)/this.cell); y++) {
          const key = `${x},${y}`;
          const bucket = this.grid.get(key) || []; bucket.push(i); this.grid.set(key,bucket);
        }
      }
    });
    // The minimum edge cost per projected unit is an admissible lower bound,
    // including partial segments and synthetic/custom edge weights.
    if (!Number.isFinite(this.heuristicScale)) this.heuristicScale=0;
    this.heuristicScale *= 1-1e-10;
    for (let node=0;node<data.nodes.length;node++) this.component(node);
    for (const rule of data.restrictions) {
      const rules = this.turns.get(rule[0]) || []; rules.push(rule); this.turns.set(rule[0], rules);
    }
  }
  private point(node: number): Point { const [lat,lng] = this.data.nodes[node]; return {lat,lng}; }
  private snaps(p: Point): Snap[] {
    const b = this.data.metadata.bounds;
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || p.lat < b.minLat || p.lat > b.maxLat || p.lng < b.minLng || p.lng > b.maxLng) {
      throw new RoutingError('Location is outside the road network coverage.');
    }
    const ids = new Set<number>();
    const x = Math.floor(p.lng/this.cell), y = Math.floor(p.lat/this.cell);
    for (let dx=-1;dx<=1;dx++) for (let dy=-1;dy<=1;dy++) for (const id of this.grid.get(`${x+dx},${y+dy}`) || []) ids.add(id);
    const scale = Math.cos(p.lat*Math.PI/180);
    const candidates: Snap[] = [];
    for (const edge of ids) {
      const e = this.data.edges[edge], a = this.point(e[0]), b = this.point(e[1]);
      const vx=(b.lng-a.lng)*scale, vy=b.lat-a.lat;
      const fraction = Math.max(0,Math.min(1,(((p.lng-a.lng)*scale)*vx+(p.lat-a.lat)*vy)/(vx*vx+vy*vy)));
      const point = {lat:a.lat+(b.lat-a.lat)*fraction,lng:a.lng+(b.lng-a.lng)*fraction};
      candidates.push({edge,fraction,point,distance:meters(p,point)});
    }
    candidates.sort((a,b)=>a.distance-b.distance);
    if (!candidates.length || candidates[0].distance > 150) throw new RoutingError('No accessible road nearby. Please move the pin closer to a road.');
    // Both directions of the nearest physical segment, or touching segments at
    // an actual intersection. Never jump to a farther road to invent a route.
    return candidates.filter(s=>s.distance <= candidates[0].distance + .05);
  }
  private allowed(incoming: number, next: number) {
    if (incoming >= this.data.edges.length) return true; // starting at a node
    const a = this.data.edges[incoming], b = this.data.edges[next];
    const rules = (this.turns.get(a[1]) || []).filter(r=>r[1] === a[3]);
    const only = rules.filter(r=>r[3].startsWith('only_'));
    const matches = (r: GraphData['restrictions'][number]) => r[2].includes(b[3]) && (!r[3].endsWith('u_turn') || b[1] === a[0]);
    return (!only.length || only.some(matches)) && !rules.some(r=>r[3].startsWith('no_') && matches(r));
  }
  route(origin: Point, destination: Point): RoadRoute {
    const search=this.search(origin,destination);
    let result=search.next();
    while(!result.done) result=search.next();
    return result.value;
  }
  async routeAsync(origin: Point, destination: Point): Promise<RoadRoute> {
    const search=this.search(origin,destination);
    let result=search.next();
    while(!result.done) {
      await yieldToEventLoop();
      result=search.next();
    }
    return result.value;
  }
  private *search(origin: Point, destination: Point): Generator<void,RoadRoute> {
    const starts=this.snaps(origin), ends=this.snaps(destination);
    const endComponents=new Set(ends.map(s=>this.component(this.data.edges[s.edge][0])));
    if (!starts.some(s=>endComponents.has(this.component(this.data.edges[s.edge][0])))) {
      throw new RoutingError('No connected road route found between these locations.');
    }
    const heuristics=new Map<number,number>();
    const heuristic=(node:number) => {
      let value=heuristics.get(node);
      if(value === undefined) {
        const point=this.point(node);
        value=Math.min(...ends.map(s=>this.planarDistance(point,s.point)))*this.heuristicScale;
        heuristics.set(node,value);
      }
      return value;
    };
    const heap=new Heap(), costs=new Map<number,number>();
    const parents=new Map<number,{previous?:number; start?:Snap}>();
    let best=Infinity, finalState: number|undefined, finalStart: Snap|undefined, finalEnd: Snap|undefined;
    const terminals=new Map<number,Snap[]>();
    for (const end of ends) {
      const node=this.data.edges[end.edge][0];
      const list=terminals.get(node)||[];list.push(end);terminals.set(node,list);
      if (end.fraction === 1) {
        const to=this.data.edges[end.edge][1];
        const atNode={...end,fraction:0}; // special terminal at the exact end node
        const list=terminals.get(to)||[]; list.push(atNode); terminals.set(to,list);
      }
    }
    for (const start of starts) {
      const edge=this.data.edges[start.edge];
      for (const end of ends) if (start.edge === end.edge && end.fraction >= start.fraction) {
        const cost=(end.fraction-start.fraction)*edge[2];
        if (cost < best) {best=cost;finalStart=start;finalEnd=end;}
      }
      const remaining=(1-start.fraction)*edge[2];
      const state=remaining < 1e-6 ? this.data.edges.length+edge[1] : start.edge;
      if (remaining < (costs.get(state) ?? Infinity)) {
        costs.set(state,remaining); parents.set(state,{start}); heap.push([remaining+heuristic(edge[1]),state,remaining]);
      }
      if (start.fraction < 1e-9) {
        const state=this.data.edges.length+edge[0];
        costs.set(state,0); parents.set(state,{start}); heap.push([heuristic(edge[0]),state,0]);
      }
    }
    let visited=0;
    let sliceStart=performance.now(), activeMs=0;
    while(heap.size) {
      const [priority,state,cost]=heap.pop()!;
      if(cost !== costs.get(state)) continue;
      if(priority >= best) break;
      if(++visited > 500000) throw new RoutingError('Route search is busy. Please try again.',503);
      if(visited%512 === 0) {
        const elapsed=performance.now()-sliceStart;
        if(activeMs+elapsed > 1000) throw new RoutingError('Route search is busy. Please try again.',503);
        if(elapsed >= 8) {
          activeMs+=elapsed;
          yield; // API searches allow other requests/heartbeats between slices.
          sliceStart=performance.now();
        }
      }
      const node=state >= this.data.edges.length ? state-this.data.edges.length : this.data.edges[state][1];
      for(const end of terminals.get(node)||[]) {
        if(end.fraction > 1e-9 && !this.allowed(state,end.edge)) continue;
        const total=cost+end.fraction*this.data.edges[end.edge][2];
        if(total < best) {best=total;finalState=state;finalEnd=end;finalStart=undefined;}
      }
      for(const next of this.outgoing[node]) {
        if(!this.allowed(state,next)) continue;
        const total=cost+this.data.edges[next][2];
        if(total >= best || total >= (costs.get(next) ?? Infinity)) continue;
        costs.set(next,total);parents.set(next,{previous:state});heap.push([total+heuristic(this.data.edges[next][1]),next,total]);
      }
    }
    if(!Number.isFinite(best) || !finalEnd) throw new RoutingError('No connected road route found between these locations.');
    const points: Point[]=[];
    if(finalState !== undefined) {
      let state=finalState;
      while(true) {
        points.push(this.point(state >= this.data.edges.length ? state-this.data.edges.length : this.data.edges[state][1]));
        const parent=parents.get(state)!;
        if(parent.previous === undefined) {finalStart=parent.start!;break;}
        state=parent.previous;
      }
      points.push(finalStart!.point); points.reverse(); points.push(finalEnd.point);
    } else points.push(finalStart!.point,finalEnd.point);
    const coordinates = points.filter((p,i)=>i===0 || meters(points[i-1],p) > .001).map(p=>[p.lat,p.lng] as [number,number]);
    if(coordinates.length === 1) coordinates.push(coordinates[0]);
    return {distanceMeters:Math.round(best),durationSeconds:Math.max(1,Math.round(best/(20000/3600))),coordinates,
      snappedOrigin:finalStart!.point,snappedDestination:finalEnd.point,
      originSnapMeters:Math.round(finalStart!.distance),destinationSnapMeters:Math.round(finalEnd.distance),
      source:'local-osm',graphVersion:this.data.metadata.source,attribution:'OpenStreetMap contributors (ODbL)'};
  }
}
let graphPromise: Promise<RoadGraph>|undefined;
let checkedAt=0, loadedRevision=-1, loadedGraph: RoadGraph|undefined;
export function getRoadGraph(): Promise<RoadGraph> {
  if (graphPromise && Date.now()-checkedAt < 1000) return graphPromise;
  checkedAt=Date.now();
  graphPromise=(async()=>{
    const base=await getBaseGraph();
    const edits=await readEdits(base.hash);
    if (!loadedGraph || edits.revision !== loadedRevision) {
      loadedGraph=new RoadGraph(applyRoadEdits(base.data,edits));
      loadedRevision=edits.revision;
    }
    return loadedGraph;
  })().catch(error=>{
    graphPromise=undefined;
    console.error('[routing] Failed to load road graph:',error.code || error.message);
    throw new RoutingError('Road routing is temporarily unavailable.',503);
  });
  return graphPromise;
}
const cache=new Map<string,{time:number;route:RoadRoute}>();
const inFlight=new Map<string,Promise<RoadRoute>>();
export async function findRoadRoute(origin:Point,destination:Point) {
  const graph=await getRoadGraph();
  const key=graph.data.metadata.source+':'+[origin.lat,origin.lng,destination.lat,destination.lng].map(n=>n.toFixed(6)).join(',');
  const hit=cache.get(key);
  if(hit && Date.now()-hit.time < 300000) return hit.route;
  const pending=inFlight.get(key);
  if(pending) return pending;
  if(inFlight.size >= 4) throw new RoutingError('Route search is busy. Please try again.',503);
  const task=(async()=>{
    const route=await graph.routeAsync(origin,destination);
    if(cache.size >= 256) cache.delete(cache.keys().next().value!);
    cache.set(key,{time:Date.now(),route});
    return route;
  })();
  inFlight.set(key,task);
  try { return await task; } finally { inFlight.delete(key); }
}
