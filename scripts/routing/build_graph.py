"""Build a compact, directed road graph from OSM. Requires osmium==4.3.2.
Keeps original OSM node identities: crossings without a shared node stay separate.
This is a conservative motor-vehicle profile, not a verified local tricycle map.
"""
import argparse, collections, datetime, hashlib, json, math
from pathlib import Path
import osmium

BOUNDS = dict(minLat=6.76, maxLat=7.26, minLng=124.84, maxLng=125.34)
ROADS = {'primary','primary_link','secondary','secondary_link','tertiary','tertiary_link','unclassified','residential','living_street','service'}
ALLOWED = {'yes','permissive','designated'}
def distance(a, b):
    lat1, lat2 = math.radians(a[0]), math.radians(b[0])
    h = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin(math.radians(b[1]-a[1])/2)**2
    return 6371000*2*math.asin(min(1,math.sqrt(h)))
def access(tags):
    for key in ('motor_vehicle','motorcar','vehicle','access'):
        if key in tags: return tags[key] in ALLOWED
    return True

class Extract(osmium.SimpleHandler):
    def __init__(self, overrides):
        super().__init__()
        self.nodes, self.ways, self.restrictions = {}, {}, []
        self.blocked, self.skipped = set(), collections.Counter()
        self.overrides = overrides
    def node(self, n):
        if not n.location.valid(): return
        lat, lng = n.location.lat, n.location.lon
        if not (BOUNDS['minLat'] <= lat <= BOUNDS['maxLat'] and BOUNDS['minLng'] <= lng <= BOUNDS['maxLng']): return
        tags = dict(n.tags)
        self.nodes[n.id] = (lat,lng)
        barrier = tags.get('barrier')
        if not access(tags) or (barrier and barrier not in {'no','entrance','cattle_grid','toll_booth'} and not any(tags.get(k) in ALLOWED for k in ('motor_vehicle','vehicle','access'))):
            self.blocked.add(n.id)
    def way(self, w):
        tags = dict(w.tags)
        if tags.get('highway') not in ROADS: return
        refs = [n.ref for n in w.nodes]
        if not any(n in self.nodes for n in refs): return
        if w.id in self.overrides.get('blockedWayIds',[]):
            self.skipped['local_override'] += 1; return
        if not access(tags) or tags.get('area') == 'yes' or any('conditional' in k for k in tags):
            self.skipped['restricted_or_conditional'] += 1; return
        direction = tags.get('oneway:motor_vehicle', tags.get('oneway', 'yes' if tags.get('junction') == 'roundabout' else 'no'))
        if direction not in {'yes','1','true','-1','no','0','false'}:
            self.skipped['unknown_oneway'] += 1; return
        self.ways[w.id] = (refs, direction, tags.get('name',''), tags['highway'])
    def relation(self, r):
        tags = dict(r.tags)
        if not tags.get('type','').startswith('restriction'): return
        froms = [m.ref for m in r.members if m.role == 'from' and m.type == 'w']
        tos = [m.ref for m in r.members if m.role == 'to' and m.type == 'w']
        vias = [(m.type,m.ref) for m in r.members if m.role == 'via']
        if not any(w in self.ways for w in froms): return
        kind = tags.get('restriction:motor_vehicle', tags.get('restriction:motorcar', tags.get('restriction')))
        if not kind: return
        if any(x in tags.get('except','').split(';') for x in ('motor_vehicle','motorcar','vehicle')): return
        if len(vias) == 1 and vias[0][0] == 'n' and kind.startswith(('no_','only_')) and not any('conditional' in k for k in tags):
            self.restrictions.append((vias[0][1], froms, tos, kind))
        else:
            # Do not silently ignore complex/conditional restrictions. Disable
            # their incoming ways until a local routing profile supports them.
            for w in froms: self.ways.pop(w, None)
            self.skipped['complex_turn_incoming_way'] += len(froms)

def build(source, output, overrides):
    extract = Extract(overrides)
    print('Reading OSM nodes, ways, and turn restrictions...', flush=True)
    extract.apply_file(str(source))
    nodes, lookup, edges = [], {}, []
    way_counts = collections.Counter()
    def index(ref):
        if ref not in lookup:
            lookup[ref] = len(nodes)
            nodes.append(list(extract.nodes[ref]))
        return lookup[ref]
    for way, (refs, direction, name, highway) in extract.ways.items():
        count = 0
        for a,b in zip(refs,refs[1:]):
            if a not in extract.nodes or b not in extract.nodes or a in extract.blocked or b in extract.blocked or a == b: continue
            length = distance(extract.nodes[a],extract.nodes[b])
            if length < .01: continue
            ai,bi = index(a),index(b)
            if direction != '-1': edges.append([ai,bi,round(length,4),way])
            if direction in {'no','0','false','-1'}: edges.append([bi,ai,round(length,4),way])
            count += 1
        if count: way_counts[highway] += 1
    restrictions = []
    for via,froms,tos,kind in extract.restrictions:
        if via in lookup:
            for f in froms:
                if f in extract.ways:
                    restrictions.append([lookup[via],f,tos,kind])
    metadata = dict(version=1, source=source.name, sourceSha256=hashlib.file_digest(source.open('rb'),'sha256').hexdigest(),
        builtAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), bounds=BOUNDS,
        attribution='OpenStreetMap contributors', license='ODbL-1.0',
        profile='conservative-motor-vehicle-v1', roadsByType=dict(way_counts), skipped=dict(extract.skipped),
        nodeCount=len(nodes), directedEdgeCount=len(edges), restrictionCount=len(restrictions))
    graph = dict(metadata=metadata,nodes=nodes,edges=edges,restrictions=restrictions)
    output.parent.mkdir(parents=True,exist_ok=True)
    output.write_text(json.dumps(graph,separators=(',',':')),encoding='utf-8')
    output.with_suffix('.metadata.json').write_text(json.dumps(metadata,indent=2),encoding='utf-8')
    print(json.dumps(metadata,indent=2),flush=True)
    print(f'Wrote {output.stat().st_size:,} bytes',flush=True)

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--output',type=Path,default=Path('data/routing/kidapawan.graph.json'))
    parser.add_argument('--overrides',type=Path,default=Path('scripts/routing/local-overrides.json'))
    args=parser.parse_args()
    build(args.source,args.output,json.loads(args.overrides.read_text()) if args.overrides.exists() else {})
