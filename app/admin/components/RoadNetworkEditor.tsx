'use client';
import React, { useEffect, useRef, useState } from 'react';
import { adminFetch } from '../lib/adminClient';
import { Button, Card, Input } from '../lib/ui';
import type { EditSet, RoadEdit } from '@/lib/roadEdits';

type Pair = [number, number];
type View = { nodes: Record<number, Pair>; edges: number[][]; truncated: boolean; baseHash: string };
type DraftSegment = { from: number; to: number; points: Pair[] };
type Draft = { segments: DraftSegment[]; from: number | null; points: Pair[] };
type Mode = 'view' | 'draw' | 'remove' | 'test';

const emptyDraft = (): Draft => ({ segments: [], from: null, points: [] });

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let leafletLoading: Promise<any> | undefined;
function loadLeaflet() {
  if ((window as any).L) return Promise.resolve((window as any).L);
  return leafletLoading ??= new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    css.integrity = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
    css.crossOrigin = 'anonymous';
    document.head.appendChild(css);
    const script = document.createElement('script');
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.integrity = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve((window as any).L);
    script.onerror = () => { leafletLoading = undefined; reject(new Error('Map failed to load. Check your connection and reopen this tab.')); };
    document.head.appendChild(script);
  });
}

export default function RoadNetworkEditor({ onDirtyChange }: { onDirtyChange: (dirty: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null), map = useRef<any>(null), L = useRef<any>(null);
  const baseLayer = useRef<any>(null), editLayer = useRef<any>(null), routeLayer = useRef<any>(null);
  const nodes = useRef<Record<number, Pair>>({}), sequence = useRef(0), baseNodeCount = useRef(0);

  const [edits, setEdits] = useState<EditSet | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [mode, setMode] = useState<Mode>('view');
  const [name, setName] = useState('');
  const [twoWay, setTwoWay] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Loading road network...');
  const [testPoints, setTestPoints] = useState<Pair[]>([]);
  const [route, setRoute] = useState<Pair[]>([]);
  const [coordinates, setCoordinates] = useState('');
  const [zoom, setZoom] = useState(14);

  // Selection state for Inspect (Update) and Remove (Delete)
  const [inspectedRoadId, setInspectedRoadId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [selectedRoadIds, setSelectedRoadIds] = useState<string[]>([]);
  const [selectedEdges, setSelectedEdges] = useState<[number, number][]>([]);

  const state = useRef({ mode, draft, busy });
  state.current = { mode, draft, busy };

  const inspectedRoad = edits?.roads.find(r => r.id === inspectedRoadId) ?? null;

  const clickNode = useRef<(id: number) => void>(() => {});
  clickNode.current = id => {
    if (state.current.busy) return;
    if (state.current.mode === 'test') {
      setTestPoints(p => p.length >= 2 ? [nodes.current[id]] : [...p, nodes.current[id]]);
      setRoute([]);
      return;
    }
    if (state.current.mode !== 'draw') return;
    setDraft(d => {
      if (d.from === null) return { ...d, from: id };
      if (id === d.from) return d;
      return { segments: [...d.segments, { from: d.from, to: id, points: d.points }], from: id, points: [] };
    });
  };

  useEffect(() => {
    onDirtyChange(dirty || draft.from !== null);
  }, [dirty, draft.from, onDirtyChange]);

  useEffect(() => {
    let stopped = false;
    async function refresh() {
      const request = ++sequence.current;
      const b = map.current.getBounds();
      setZoom(map.current.getZoom());
      try {
        const result = await adminFetch<View>(`/api/admin/roads?bbox=${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()}`);
        if (stopped || request !== sequence.current) return;
        Object.assign(nodes.current, result.nodes);
        setView(result);
      } catch (error: any) { if (!stopped) setMessage(error.message); }
    }
    (async () => {
      try {
        const [leaflet, data] = await Promise.all([loadLeaflet(), adminFetch<{ edits: EditSet; nodeCount: number }>('/api/admin/roads')]);
        if (stopped || !host.current) return;
        L.current = leaflet;
        baseNodeCount.current = data.nodeCount;
        setEdits(data.edits);
        const instance = leaflet.map(host.current, { preferCanvas: true }).setView([7.008, 125.09], 14);
        map.current = instance;
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, attribution: '&copy; OpenStreetMap contributors' }).addTo(instance);
        baseLayer.current = leaflet.layerGroup().addTo(instance);
        editLayer.current = leaflet.layerGroup().addTo(instance);
        routeLayer.current = leaflet.layerGroup().addTo(instance);
        instance.on('moveend', refresh);
        instance.on('click', (event: any) => {
          const s = state.current;
          if (s.busy) return;
          const point: Pair = [event.latlng.lat, event.latlng.lng];
          if (s.mode === 'test') { setTestPoints(p => p.length >= 2 ? [point] : [...p, point]); setRoute([]); }
          if (s.mode === 'draw' && s.draft.from !== null) setDraft(d => {
            const prev = d.points.length ? d.points[d.points.length - 1] : nodes.current[d.from!];
            if (prev && Math.hypot(point[0] - prev[0], point[1] - prev[1]) < 1e-6) return d;
            return { ...d, points: [...d.points, point] };
          });
        });
        setMessage('Click any orange road to edit it, or choose Draw / Remove / Test above.');
        await refresh();
      } catch (error: any) { if (!stopped) setMessage(error.message); }
    })();
    return () => { stopped = true; sequence.current++; map.current?.remove(); map.current = null; };
  }, []);

  const toggleSelectEdge = useRef<(a: number, b: number) => void>(() => {});
  toggleSelectEdge.current = (a, b) => {
    if (state.current.busy) return;
    const min = Math.min(a, b), max = Math.max(a, b);
    setSelectedEdges(prev => {
      const exists = prev.some(([x, y]) => x === min && y === max);
      return exists ? prev.filter(([x, y]) => !(x === min && y === max)) : [...prev, [min, max]];
    });
  };

  const toggleRemoveEdge = useRef<(a: number, b: number) => void>(() => {});
  toggleRemoveEdge.current = (a, b) => {
    if (state.current.busy || !edits) return;
    const min = Math.min(a, b), max = Math.max(a, b);
    const list = edits.removedEdges || [];
    const exists = list.some(([x, y]) => Math.min(x, y) === min && Math.max(x, y) === max);
    const next = exists ? list.filter(([x, y]) => !(Math.min(x, y) === min && Math.max(x, y) === max)) : [...list, [min, max] as [number, number]];
    setEdits(prev => prev ? { ...prev, removedEdges: next } : prev);
    setDirty(true);
    setRoute([]);
    setMessage(exists ? `Restored road segment ${min}–${max}. Click Save & apply to confirm.` : `Marked road segment ${min}–${max} for removal.`);
  };

  useEffect(() => {
    if (!baseLayer.current || !view) return;
    const leaflet = L.current, layer = baseLayer.current;
    layer.clearLayers();
    const removedSet = new Set((edits?.removedEdges || []).map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
    const selectedSet = new Set(selectedEdges.map(([a, b]) => `${a}:${b}`));
    const activeEdges = view.edges.filter(([a, b]) => !removedSet.has(`${Math.min(a, b)}:${Math.max(a, b)}`));

    const bounds = map.current?.getBounds();
    const inView = (pa: Pair, pb: Pair) => !bounds || bounds.contains(pa) || bounds.contains(pb);

    if (mode === 'remove') {
      for (const [a, b] of activeEdges) {
        const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
        const isSelected = selectedSet.has(key);
        leaflet.polyline([view.nodes[a], view.nodes[b]], { color: isSelected ? '#eab308' : '#2563eb', weight: isSelected ? 7 : 5, opacity: isSelected ? 1 : .8 })
          .bindTooltip(isSelected ? `Selected (${a}–${b}) — click to unselect` : `Click to select (${a}–${b})`)
          .on('click', () => toggleSelectEdge.current(a, b))
          .addTo(layer);
      }
      for (const [a, b] of edits?.removedEdges || []) {
        const pa = nodes.current[a], pb = nodes.current[b];
        if (pa && pb && inView(pa, pb)) {
          leaflet.polyline([pa, pb], { color: '#dc2626', weight: 6, dashArray: '6 6', opacity: .9 })
            .bindTooltip(`Removed (${a}–${b}) — click to restore`)
            .on('click', () => toggleRemoveEdge.current(a, b))
            .addTo(layer);
        }
      }
    } else {
      leaflet.polyline(activeEdges.map(([a, b]) => [view.nodes[a], view.nodes[b]]), { color: '#2563eb', weight: 3, opacity: .75, interactive: false }).addTo(layer);
      const visibleRemoved: [Pair, Pair][] = [];
      for (const [a, b] of edits?.removedEdges || []) {
        const pa = nodes.current[a], pb = nodes.current[b];
        if (pa && pb && inView(pa, pb)) visibleRemoved.push([pa, pb]);
      }
      if (visibleRemoved.length) leaflet.polyline(visibleRemoved, { color: '#dc2626', weight: 3, dashArray: '6 6', opacity: .6, interactive: false }).addTo(layer);
      const activeNodeIds = new Set<number>();
      for (const [a, b] of activeEdges) { activeNodeIds.add(a); activeNodeIds.add(b); }
      for (const r of edits?.roads || []) { activeNodeIds.add(r.from); activeNodeIds.add(r.to); }
      if (zoom >= 15) for (const id of activeNodeIds) {
        const point = view.nodes[id];
        if (!point || id >= baseNodeCount.current) continue;
        leaflet.circleMarker(point, { radius: 5, color: '#1d4ed8', fillColor: '#fff', fillOpacity: 1, weight: 2, bubblingMouseEvents: false })
          .bindTooltip(`Road node ${id}`).on('click', () => clickNode.current(id)).addTo(layer);
      }
    }
  }, [view, zoom, mode, edits?.removedEdges, selectedEdges]);

  useEffect(() => {
    if (!editLayer.current) return;
    const leaflet = L.current, layer = editLayer.current;
    layer.clearLayers();
    let nextNodeId = baseNodeCount.current;
    for (const road of edits?.roads || []) {
      const start = nodes.current[road.from], end = nodes.current[road.to];
      if (start && end) {
        const isSelected = (mode === 'remove' && selectedRoadIds.includes(road.id)) || (mode === 'view' && inspectedRoadId === road.id);
        const label = document.createElement('span');
        label.textContent = mode === 'remove'
          ? (isSelected ? `${road.name} (selected)` : `${road.name} — click to select`)
          : `${road.name} (${road.twoWay ? 'two-way' : 'one-way'})`;
        const line = leaflet.polyline([start, ...road.points, end], {
          color: isSelected ? '#eab308' : '#ea580c',
          weight: isSelected ? 7 : 5,
          bubblingMouseEvents: false,
        }).bindTooltip(label);
        if (mode === 'remove') {
          line.on('click', () => {
            if (state.current.busy) return;
            setSelectedRoadIds(prev => prev.includes(road.id) ? prev.filter(id => id !== road.id) : [...prev, road.id]);
          });
        } else if (mode === 'view') {
          line.on('click', () => {
            if (state.current.busy) return;
            setInspectedRoadId(road.id);
            setEditName(road.name);
          });
        }
        line.addTo(layer);
        if (mode === 'view' && inspectedRoadId === road.id && !road.twoWay) {
          leaflet.circleMarker(start, { radius: 6, color: '#15803d', fillColor: '#fff', fillOpacity: 1, interactive: false }).bindTooltip('Start →', { permanent: true }).addTo(layer);
          leaflet.circleMarker(end, { radius: 6, color: '#b91c1c', fillColor: '#fff', fillOpacity: 1, interactive: false }).bindTooltip('→ End', { permanent: true }).addTo(layer);
        }
      }
      for (const pt of road.points) {
        const id = nextNodeId++;
        const pair: Pair = [pt[0], pt[1]];
        nodes.current[id] = pair;
        if (zoom >= 15 && mode !== 'remove') {
          leaflet.circleMarker(pair, { radius: 5, color: '#ea580c', fillColor: '#fff', fillOpacity: 1, weight: 2, bubblingMouseEvents: false })
            .bindTooltip(`${road.name} node ${id}`)
            .on('click', () => clickNode.current(id))
            .addTo(layer);
        }
      }
    }
    const draftPoints: { point: Pair; label: string }[] = [];
    draft.segments.forEach((seg, idx) => {
      if (idx === 0 && nodes.current[seg.from]) draftPoints.push({ point: nodes.current[seg.from], label: 'Start' });
      seg.points.forEach(p => draftPoints.push({ point: p, label: 'Shape point' }));
      if (nodes.current[seg.to]) draftPoints.push({ point: nodes.current[seg.to], label: `Node ${seg.to}` });
    });
    if (draft.segments.length === 0 && draft.from !== null && nodes.current[draft.from]) {
      draftPoints.push({ point: nodes.current[draft.from], label: 'Start' });
    }
    draft.points.forEach(p => draftPoints.push({ point: p, label: 'Shape point' }));
    if (draftPoints.length) {
      leaflet.polyline(draftPoints.map(x => x.point), { color: '#b45309', weight: 5, dashArray: '8 6', interactive: false }).addTo(layer);
      draftPoints.forEach(x => leaflet.circleMarker(x.point, { radius: 7, color: '#b45309' }).bindTooltip(x.label).addTo(layer));
    }
  }, [edits, draft, view, zoom, mode, selectedRoadIds, inspectedRoadId]);

  useEffect(() => {
    if (!routeLayer.current) return;
    routeLayer.current.clearLayers();
    if (route.length) L.current.polyline(route, { color: '#16a34a', weight: 7, interactive: false }).addTo(routeLayer.current);
    testPoints.forEach((p, i) => L.current.circleMarker(p, { radius: 8, color: '#15803d', interactive: false }).bindTooltip(i === 0 ? 'Pickup' : 'Destination', { permanent: true }).addTo(routeLayer.current));
  }, [route, testPoints]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || draft.from !== null) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, draft]);

  function switchMode(next: Mode) {
    if (draft.from !== null && next !== 'draw') return;
    setMode(next);
    setSelectedEdges([]);
    setSelectedRoadIds([]);
    if (next !== 'view') setInspectedRoadId(null);
    if (next === 'view') setMessage('Inspect mode: click any orange road on the map to rename, flip direction, or delete.');
    if (next === 'draw') setMessage('Draw mode (zoom 15+): click blue or orange nodes in sequence, trace curves, then Save road.');
    if (next === 'remove') setMessage('Remove mode: click blue or orange roads to select (yellow), then Remove selected. Click red dashed roads to restore.');
    if (next === 'test') { setTestPoints([]); setRoute([]); setMessage('Test mode: click pickup and destination on the map, then Test route.'); }
  }

  function changeRoads(roads: RoadEdit[]) {
    setEdits(prev => prev ? { ...prev, roads } : prev);
    setDirty(true);
    setRoute([]);
  }

  function removeLocalRoads(targetIds: string[]) {
    if (!edits || targetIds.length === 0) return;
    const toRemove = new Set(targetIds);
    const remaining: RoadEdit[] = [];
    const removedRanges: [number, number][] = [];
    let cursor = baseNodeCount.current;
    for (const r of edits.roads) {
      const start = cursor, end = cursor + r.points.length;
      cursor = end;
      if (toRemove.has(r.id)) {
        if (end > start) removedRanges.push([start, end]);
      } else {
        remaining.push(r);
      }
    }
    for (const r of remaining) {
      const blocked = removedRanges.some(([s, e]) => (r.from >= s && r.from < e) || (r.to >= s && r.to < e));
      if (blocked) {
        setMessage(`Cannot remove selected road(s) because "${r.name}" connects to them. Select "${r.name}" too or remove it first.`);
        return;
      }
    }
    const shift = (id: number) => id - removedRanges.reduce((acc, [s, e]) => (id >= e ? acc + (e - s) : acc), 0);
    const remapped = remaining.map(r => ({ ...r, from: shift(r.from), to: shift(r.to) }));
    setSelectedRoadIds(prev => prev.filter(id => !toRemove.has(id)));
    if (inspectedRoadId && toRemove.has(inspectedRoadId)) setInspectedRoadId(null);
    changeRoads(remapped);
  }

  function removeSelectedBaseEdges() {
    if (!edits || selectedEdges.length === 0) return;
    const existing = edits.removedEdges || [];
    const seen = new Set(existing.map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
    const merged: [number, number][] = existing.map(([a, b]) => [a, b]);
    for (const [a, b] of selectedEdges) {
      const key = `${a}:${b}`;
      if (!seen.has(key)) { seen.add(key); merged.push([a, b]); }
    }
    setEdits(prev => prev ? { ...prev, removedEdges: merged } : prev);
    setSelectedEdges([]);
    setDirty(true);
    setRoute([]);
    setMessage(`Marked ${selectedEdges.length} base road(s) for removal. Click Save & apply to confirm.`);
  }

  async function save(nextEdits?: EditSet) {
    const target = nextEdits ?? edits;
    if (!target) return false;
    setBusy(true);
    try {
      const data = await adminFetch<{ edits: EditSet }>('/api/admin/roads', { method: 'PUT', body: JSON.stringify(target) });
      setEdits(data.edits);
      setDirty(false);
      setMessage(`Applied revision ${data.edits.revision}. Live routing updates within ~1 second.`);
      return true;
    } catch (error: any) { setMessage(error.message); return false; } finally { setBusy(false); }
  }

  async function saveDraftNow() {
    if (!edits || draft.segments.length === 0 || !name.trim()) return;
    const newRoads: RoadEdit[] = draft.segments.map(seg => ({ id: generateUuid(), name: name.trim(), from: seg.from, to: seg.to, points: seg.points, twoWay }));
    const nextEdits: EditSet = { ...edits, roads: [...edits.roads, ...newRoads] };
    setRoute([]);
    const saved = await save(nextEdits);
    if (saved) { setDraft(emptyDraft()); setName(''); }
  }

  async function test() {
    if (!edits || testPoints.length !== 2) return;
    setBusy(true);
    setRoute([]);
    try {
      const [a, b] = testPoints;
      const data = await adminFetch<any>('/api/admin/roads', { method: 'POST', body: JSON.stringify({ edits, origin: { lat: a[0], lng: a[1] }, destination: { lat: b[0], lng: b[1] } }) });
      setRoute(data.route.coordinates);
      setMessage(`Preview distance: ${(data.route.distanceMeters / 1000).toFixed(2)} km (includes current editor changes).`);
    } catch (error: any) { setMessage(error.message); } finally { setBusy(false); }
  }

  const totalSelected = selectedEdges.length + selectedRoadIds.length;

  return (
    <Card>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Road Network Editor</h2>
            <span style={{
              fontSize: 12, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
              background: dirty ? '#fef3c7' : '#dcfce7', color: dirty ? '#92400e' : '#166534',
            }}>
              {dirty ? 'Unsaved changes' : `Rev ${edits?.revision ?? '—'}`}
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
            {edits?.roads.length ?? 0} added · {edits?.removedEdges?.length ?? 0} removed · Zoom {zoom}{zoom < 15 ? ' (zoom to 15+ for nodes)' : ''}
          </div>
        </div>
        <Button disabled={busy || !dirty || draft.from !== null} onClick={() => save()}>
          {busy ? 'Saving...' : 'Save & apply'}
        </Button>
      </div>

      {/* Mode Toolbar + Coordinate Jump */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button variant={mode === 'view' ? 'primary' : 'ghost'} disabled={busy || draft.from !== null} onClick={() => switchMode('view')}>Inspect</Button>
          <Button variant={mode === 'draw' ? 'primary' : 'ghost'} disabled={busy || !edits} onClick={() => switchMode('draw')}>Draw road</Button>
          <Button variant={mode === 'remove' ? 'danger' : 'ghost'} disabled={busy || !edits || draft.from !== null} onClick={() => switchMode(mode === 'remove' ? 'view' : 'remove')}>Remove road</Button>
          <Button variant={mode === 'test' ? 'primary' : 'ghost'} disabled={busy || draft.from !== null} onClick={() => switchMode('test')}>Test route</Button>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Input
            aria-label="Map coordinates"
            placeholder="lat, lng (e.g. 7.008, 125.09)"
            value={coordinates}
            onChange={e => setCoordinates(e.target.value)}
            style={{ width: 200 }}
          />
          <Button variant="ghost" onClick={() => {
            const p = coordinates.split(',').map(Number);
            if (p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) map.current?.setView(p, 17);
            else setMessage('Enter valid latitude, longitude.');
          }}>Go</Button>
        </div>
      </div>

      {/* Status Banner */}
      <div role="status" style={{ padding: '8px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, color: '#334155', marginBottom: 10 }}>
        {message}
        {view?.truncated && <span style={{ marginLeft: 8, color: '#b45309', fontWeight: 500 }}>· Zoom in to load all roads in this area.</span>}
      </div>

      {/* Map */}
      <div ref={host} aria-label="Road network map" style={{ height: '62vh', minHeight: 440, borderRadius: 10, border: '1px solid #e2e8f0', zIndex: 0 }} />

      {/* Contextual Action Bar */}
      {mode === 'view' && inspectedRoad && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, marginTop: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10 }}>
          <Input aria-label="Edit road name" value={editName} onChange={e => setEditName(e.target.value)} maxLength={100} style={{ flex: 1, minWidth: 180 }} />
          <Button disabled={busy || !editName.trim() || editName.trim() === inspectedRoad.name} onClick={() => {
            changeRoads((edits?.roads || []).map(r => r.id === inspectedRoad.id ? { ...r, name: editName.trim() } : r));
            setMessage(`Renamed to "${editName.trim()}". Click Save & apply to confirm.`);
          }}>Update name</Button>
          <Button variant="ghost" disabled={busy} onClick={() => {
            const nextTwoWay = !inspectedRoad.twoWay;
            changeRoads((edits?.roads || []).map(r => r.id === inspectedRoad.id ? { ...r, twoWay: nextTwoWay } : r));
            setMessage(`Changed "${inspectedRoad.name}" to ${nextTwoWay ? 'Two-way' : 'One-way'}. Click Save & apply to confirm.`);
          }}>{inspectedRoad.twoWay ? 'Two-way → Make One-way' : 'One-way → Make Two-way'}</Button>
          {!inspectedRoad.twoWay && (
            <Button variant="ghost" disabled={busy} onClick={() => {
              changeRoads((edits?.roads || []).map(r => r.id === inspectedRoad.id ? { ...r, from: r.to, to: r.from, points: [...r.points].reverse() } : r));
              setMessage(`Reversed direction of "${inspectedRoad.name}". Click Save & apply to confirm.`);
            }}>Reverse</Button>
          )}
          <Button variant="danger" disabled={busy} onClick={() => removeLocalRoads([inspectedRoad.id])}>Delete</Button>
          <Button variant="ghost" onClick={() => setInspectedRoadId(null)}>Close</Button>
        </div>
      )}

      {mode === 'draw' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, marginTop: 10, background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10 }}>
          <strong style={{ fontSize: 13, minWidth: 150 }}>
            {draft.from === null ? '1. Click start node' : draft.segments.length === 0 ? '2. Click next node' : `${draft.segments.length} segment${draft.segments.length > 1 ? 's' : ''} ready`}
          </strong>
          <Input aria-label="Road name" placeholder="Road name" value={name} onChange={e => setName(e.target.value)} maxLength={100} style={{ flex: 1, minWidth: 160 }} />
          <label style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={twoWay} onChange={e => setTwoWay(e.target.checked)} /> Two-way
          </label>
          <Button disabled={busy || draft.segments.length === 0 || !name.trim()} onClick={saveDraftNow}>{busy ? 'Saving...' : 'Save road'}</Button>
          <Button variant="ghost" disabled={busy || draft.segments.length === 0 || !name.trim()} onClick={() => {
            const newRoads: RoadEdit[] = draft.segments.map(seg => ({ id: generateUuid(), name: name.trim(), from: seg.from, to: seg.to, points: seg.points, twoWay }));
            changeRoads([...(edits?.roads || []), ...newRoads]);
            setDraft(emptyDraft()); setName(''); setMessage('Added to draft. Draw more or click Save & apply.');
          }}>Add to draft</Button>
          <Button variant="ghost" disabled={busy} onClick={() => setDraft(d => {
            if (d.points.length) return { ...d, points: d.points.slice(0, -1) };
            if (d.segments.length) {
              const last = d.segments[d.segments.length - 1];
              return { segments: d.segments.slice(0, -1), from: last.from, points: last.points };
            }
            return emptyDraft();
          })}>Undo</Button>
          <Button variant="ghost" disabled={busy} onClick={() => { setDraft(emptyDraft()); switchMode('view'); }}>Cancel</Button>
        </div>
      )}

      {mode === 'remove' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, marginTop: 10, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10 }}>
          <strong style={{ flex: 1, fontSize: 13 }}>{totalSelected} road{totalSelected === 1 ? '' : 's'} selected</strong>
          <Button variant="ghost" disabled={busy || !view?.edges.length} onClick={() => {
            if (!view) return;
            const removedSet = new Set((edits?.removedEdges || []).map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
            const seen = new Set(selectedEdges.map(([a, b]) => `${a}:${b}`));
            const next: [number, number][] = [...selectedEdges];
            for (const [a, b] of view.edges) {
              const min = Math.min(a, b), max = Math.max(a, b);
              const key = `${min}:${max}`;
              if (!removedSet.has(key) && !seen.has(key)) { seen.add(key); next.push([min, max]); }
            }
            setSelectedEdges(next);
            setMessage(`Selected ${next.length} visible base road(s). Click Remove selected to delete them.`);
          }}>Select all visible</Button>
          <Button variant="danger" disabled={busy || totalSelected === 0} onClick={() => {
            if (selectedEdges.length > 0) removeSelectedBaseEdges();
            if (selectedRoadIds.length > 0) removeLocalRoads(selectedRoadIds);
          }}>Remove selected ({totalSelected})</Button>
          <Button variant="ghost" disabled={busy || totalSelected === 0} onClick={() => { setSelectedEdges([]); setSelectedRoadIds([]); }}>Clear</Button>
          <Button variant="ghost" onClick={() => switchMode('view')}>Done</Button>
        </div>
      )}

      {mode === 'test' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, marginTop: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10 }}>
          <strong style={{ flex: 1, fontSize: 13 }}>
            {testPoints.length === 0 ? 'Click pickup point on the map' : testPoints.length === 1 ? 'Click destination point on the map' : 'Ready to preview route'}
          </strong>
          <Button disabled={busy || testPoints.length !== 2} onClick={test}>{busy ? 'Routing...' : 'Run test route'}</Button>
          <Button variant="ghost" disabled={busy || testPoints.length === 0} onClick={() => { setTestPoints([]); setRoute([]); }}>Clear</Button>
        </div>
      )}

      {/* Compact Legend */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: '#64748b', marginTop: 10 }}>
        <span><span style={{ color: '#2563eb', fontWeight: 700 }}>━━</span> Base road</span>
        <span><span style={{ color: '#ea580c', fontWeight: 700 }}>━━</span> Added road</span>
        <span><span style={{ color: '#dc2626', fontWeight: 700 }}>╌╌</span> Removed road</span>
        <span><span style={{ color: '#eab308', fontWeight: 700 }}>━━</span> Selected</span>
        <span><span style={{ color: '#16a34a', fontWeight: 700 }}>━━</span> Test route</span>
      </div>
    </Card>
  );
}
