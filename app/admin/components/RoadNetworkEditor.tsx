'use client';
import React, { useEffect, useRef, useState } from 'react';
import { adminFetch } from '../lib/adminClient';
import { Button, Card, Input } from '../lib/ui';
import type { EditSet, RoadEdit } from '@/lib/roadEdits';

type Pair = [number, number];
type View = { nodes: Record<number, Pair>; edges: number[][]; truncated: boolean; baseHash: string };
type DraftSegment = { from: number; to: number; points: Pair[] };
type Draft = { segments: DraftSegment[]; from: number | null; points: Pair[] };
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
  const [edits, setEdits] = useState<EditSet | null>(null), [view, setView] = useState<View | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft), [mode, setMode] = useState<'view' | 'draw' | 'remove' | 'test'>('view');
  const [name, setName] = useState(''), [twoWay, setTwoWay] = useState(true);
  const [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState('Loading road network...');
  const [testPoints, setTestPoints] = useState<Pair[]>([]), [route, setRoute] = useState<Pair[]>([]);
  const [coordinates, setCoordinates] = useState(''), [zoom, setZoom] = useState(14);
  const [editingId, setEditingId] = useState<string | null>(null), [editingName, setEditingName] = useState('');
  const [selectedRoadIds, setSelectedRoadIds] = useState<string[]>([]);
  const [selectedEdges, setSelectedEdges] = useState<[number, number][]>([]);
  const state = useRef({ mode, draft, busy }); state.current = { mode, draft, busy };
  const clickNode = useRef<(id: number) => void>(() => {});
  clickNode.current = id => {
    if (state.current.busy) return;
    if (state.current.mode === 'test') { setTestPoints(p => p.length >= 2 ? [nodes.current[id]] : [...p, nodes.current[id]]); setRoute([]); return; }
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
      const b = map.current.getBounds(); setZoom(map.current.getZoom());
      try {
        const result = await adminFetch<View>(`/api/admin/roads?bbox=${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()}`);
        if (stopped || request !== sequence.current) return;
        Object.assign(nodes.current, result.nodes); setView(result);
      } catch (error: any) { if (!stopped) setMessage(error.message); }
    }
    (async () => {
      try {
        const [leaflet, data] = await Promise.all([loadLeaflet(), adminFetch<{ edits: EditSet; nodeCount: number }>('/api/admin/roads')]);
        if (stopped || !host.current) return;
        L.current = leaflet; baseNodeCount.current = data.nodeCount; setEdits(data.edits);
        const instance = leaflet.map(host.current, { preferCanvas: true }).setView([7.008, 125.09], 14); map.current = instance;
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, attribution: '&copy; OpenStreetMap contributors' }).addTo(instance);
        baseLayer.current = leaflet.layerGroup().addTo(instance); editLayer.current = leaflet.layerGroup().addTo(instance); routeLayer.current = leaflet.layerGroup().addTo(instance);
        instance.on('moveend', refresh);
        instance.on('click', (event: any) => {
          const s = state.current; if (s.busy) return;
          const point: Pair = [event.latlng.lat, event.latlng.lng];
          if (s.mode === 'test') { setTestPoints(p => p.length >= 2 ? [point] : [...p, point]); setRoute([]); }
          if (s.mode === 'draw' && s.draft.from !== null) setDraft(d => {
            const prev = d.points.length ? d.points[d.points.length - 1] : nodes.current[d.from!];
            if (prev && Math.hypot(point[0] - prev[0], point[1] - prev[1]) < 1e-6) return d;
            return { ...d, points: [...d.points, point] };
          });
        });
        setMessage('Blue lines are the actual routing network. Orange lines are local corrections.');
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
    setEdits({ ...edits, removedEdges: next });
    setDirty(true);
    setRoute([]);
    setMessage(exists ? `Restored road segment ${min}–${max}. Click Save & apply to confirm.` : `Marked road segment ${min}–${max} for removal. Click Save & apply to confirm.`);
  };
  useEffect(() => {
    if (!baseLayer.current || !view) return;
    const leaflet = L.current, layer = baseLayer.current; layer.clearLayers();
    const removedSet = new Set((edits?.removedEdges || []).map(([a, b]) => `${Math.min(a, b)}:${Math.max(a, b)}`));
    const selectedSet = new Set(selectedEdges.map(([a, b]) => `${a}:${b}`));
    const activeEdges = view.edges.filter(([a, b]) => !removedSet.has(`${Math.min(a, b)}:${Math.max(a, b)}`));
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
        if (pa && pb) {
          leaflet.polyline([pa, pb], { color: '#dc2626', weight: 6, dashArray: '6 6', opacity: .9 })
            .bindTooltip(`Removed (${a}–${b}) — click to restore`)
            .on('click', () => toggleRemoveEdge.current(a, b))
            .addTo(layer);
        }
      }
    } else {
      leaflet.polyline(activeEdges.map(([a,b]) => [view.nodes[a], view.nodes[b]]), { color: '#2563eb', weight: 3, opacity: .75, interactive: false }).addTo(layer);
      for (const [a, b] of edits?.removedEdges || []) {
        const pa = nodes.current[a], pb = nodes.current[b];
        if (pa && pb) leaflet.polyline([pa, pb], { color: '#dc2626', weight: 3, dashArray: '6 6', opacity: .6, interactive: false }).addTo(layer);
      }
      if (zoom >= 15) for (const [key, point] of Object.entries(view.nodes)) {
        const id = Number(key);
        leaflet.circleMarker(point, { radius: 5, color: '#1d4ed8', fillColor: '#fff', fillOpacity: 1, weight: 2, bubblingMouseEvents: false })
          .bindTooltip(`Road node ${id}`).on('click', () => clickNode.current(id)).addTo(layer);
      }
    }
  }, [view, zoom, mode, edits?.removedEdges, selectedEdges]);
  useEffect(() => {
    if (!editLayer.current) return;
    const leaflet = L.current, layer = editLayer.current; layer.clearLayers();
    let nextNodeId = baseNodeCount.current;
    for (const road of edits?.roads || []) {
      const start = nodes.current[road.from], end = nodes.current[road.to];
      if (start && end) {
        const label = document.createElement('span'); label.textContent = `${road.name} (${road.twoWay ? 'two-way' : 'one-way: start to end'})`;
        leaflet.polyline([start, ...road.points, end], { color: '#ea580c', weight: 5 }).bindTooltip(label).addTo(layer);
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
  }, [edits, draft, view, zoom, mode]);
  useEffect(() => {
    if (!routeLayer.current) return;
    routeLayer.current.clearLayers();
    if (route.length) L.current.polyline(route, { color: '#16a34a', weight: 7, interactive: false }).addTo(routeLayer.current);
    testPoints.forEach((p, i) => L.current.circleMarker(p, { radius: 8, color: '#15803d', interactive: false }).bindTooltip(i === 0 ? 'Pickup' : 'Destination', { permanent: true }).addTo(routeLayer.current));
  }, [route, testPoints]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty || draft.from !== null) event.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, draft]);
  function changeRoads(roads: RoadEdit[]) { if (edits) setEdits({ ...edits, roads }); setDirty(true); setRoute([]); }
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
    setEdits({ ...edits, removedEdges: merged });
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
      setEdits(data.edits); setDirty(false); setMessage(`Applied revision ${data.edits.revision}. New route searches use these roads within a few seconds.`);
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
    if (!edits || testPoints.length !== 2) return; setBusy(true); setRoute([]);
    try {
      const [a,b] = testPoints;
      const data = await adminFetch<any>('/api/admin/roads', { method: 'POST', body: JSON.stringify({ edits, origin: { lat: a[0], lng: a[1] }, destination: { lat: b[0], lng: b[1] } }) });
      setRoute(data.route.coordinates); setMessage(`Preview distance: ${(data.route.distanceMeters / 1000).toFixed(2)} km. Includes the corrections in this editor.`);
    } catch (error: any) { setMessage(error.message); } finally { setBusy(false); }
  }
  return <Card>
    <h2 style={{ marginTop: 0 }}>Road Network</h2>
    <p>Inspect the blue routing roads, draw missing connections, then test and apply. Background map roads alone are not routable.</p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
      <Button disabled={busy || !edits} onClick={() => { setMode('draw'); setMessage('Zoom to level 15+. Click a blue node to start, click along the road, then click another blue node to end.'); }}>Draw road</Button>
      <Button variant={mode === 'remove' ? 'danger' : 'ghost'} disabled={busy || !edits || draft.from !== null} onClick={() => {
        if (mode === 'remove') { setMode('view'); setSelectedEdges([]); setMessage('Exited remove mode.'); }
        else { setMode('remove'); setSelectedEdges([]); setMessage('Click multiple blue roads on the map to select them (yellow), then click Remove selected.'); }
      }}>{mode === 'remove' ? 'Done removing' : 'Remove road'}</Button>
      <Button variant="ghost" disabled={busy || draft.from !== null} onClick={() => { setMode('test'); setTestPoints([]); setRoute([]); setMessage('Click pickup and destination on the map, then Test route.'); }}>Select test points</Button>
      <Button variant="ghost" disabled={busy || testPoints.length !== 2} onClick={test}>Test route</Button>
      <Button disabled={busy || !dirty || draft.from !== null} onClick={() => save()}>{busy ? 'Working...' : 'Save & apply'}</Button>
    </div>
    <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
      <Input aria-label="Map coordinates" placeholder="Go to latitude, longitude (e.g. 7.008, 125.09)" value={coordinates} onChange={e => setCoordinates(e.target.value)} />
      <Button variant="ghost" onClick={() => { const p = coordinates.split(',').map(Number); if (p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) map.current?.setView(p, 18); else setMessage('Enter latitude, longitude.'); }}>Go</Button>
    </div>
    <div role="status" style={{ padding: 10, background: '#eff6ff', borderRadius: 8, marginBottom: 10 }}>{message}</div>
    {view?.truncated && <p>Some roads are hidden at this zoom. Zoom in to load all roads in this area.</p>}
    <div ref={host} aria-label="Road network map" style={{ height: '60vh', minHeight: 400, borderRadius: 10, zIndex: 0 }} />
    <p style={{ fontSize: 13 }}>Zoom {zoom} · {zoom < 15 ? 'Zoom in to 15 to select road nodes.' : 'Blue circles are connection nodes.'} · {dirty ? 'Unapplied changes' : `Applied revision ${edits?.revision ?? '—'}`}</p>
    {mode === 'remove' && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, background: '#fef2f2', borderRadius: 10, marginBottom: 10 }}>
      <strong style={{ flex: 1 }}>{selectedEdges.length} base road{selectedEdges.length === 1 ? '' : 's'} selected</strong>
      <Button variant="danger" disabled={busy || selectedEdges.length === 0} onClick={removeSelectedBaseEdges}>Remove selected ({selectedEdges.length})</Button>
      <Button variant="ghost" disabled={busy || selectedEdges.length === 0} onClick={() => setSelectedEdges([])}>Clear selection</Button>
    </div>}
    {mode === 'draw' && <div style={{ display: 'grid', gap: 10, padding: 12, background: '#fff7ed', borderRadius: 10 }}>
      <strong>{draft.from === null ? '1. Select start node' : draft.segments.length === 0 ? '2. Trace the road; click next blue node' : `${draft.segments.length} connection${draft.segments.length > 1 ? 's' : ''} ready — click more blue nodes or save`}</strong>
      <Input aria-label="Road name" placeholder="Road name / correction description" value={name} onChange={e => setName(e.target.value)} maxLength={100} />
      <label><input type="checkbox" checked={twoWay} onChange={e => setTwoWay(e.target.checked)} /> Two-way road (unchecked: start → end only)</label>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Button disabled={busy || draft.segments.length === 0 || !name.trim()} onClick={saveDraftNow}>{busy ? 'Saving...' : 'Save road'}</Button>
        <Button variant="ghost" disabled={busy || draft.segments.length === 0 || !name.trim()} onClick={() => {
          const newRoads: RoadEdit[] = draft.segments.map(seg => ({ id: generateUuid(), name: name.trim(), from: seg.from, to: seg.to, points: seg.points, twoWay }));
          changeRoads([...(edits?.roads || []), ...newRoads]);
          setDraft(emptyDraft()); setName(''); setMode('view'); setMessage('Road added to draft. Test the route before Save & apply.');
        }}>Add to draft</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setDraft(d => {
          if (d.points.length) return { ...d, points: d.points.slice(0, -1) };
          if (d.segments.length) {
            const last = d.segments[d.segments.length - 1];
            return { segments: d.segments.slice(0, -1), from: last.from, points: last.points };
          }
          return emptyDraft();
        })}>Undo point</Button>
        <Button variant="ghost" disabled={busy} onClick={() => { setDraft(emptyDraft()); setMode('view'); }}>Cancel drawing</Button>
      </div>
      <small>Only connect real, accessible roads. Crossings do not connect automatically. For a junction, draw separate connections ending at its blue node.</small>
    </div>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <h3 style={{ flex: 1 }}>Local corrections ({edits?.roads.length || 0})</h3>
      {selectedRoadIds.length > 0 && <>
        <Button variant="danger" disabled={busy} onClick={() => removeLocalRoads(selectedRoadIds)}>Remove selected ({selectedRoadIds.length})</Button>
        <Button variant="ghost" disabled={busy} onClick={() => setSelectedRoadIds([])}>Clear</Button>
      </>}
    </div>
    {!edits?.roads.length && <p>No local corrections yet.</p>}
    {edits?.roads.map(road => <div key={road.id} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', borderTop: '1px solid #e5e7eb', padding: '10px 0' }}>
      <input type="checkbox" aria-label={`Select ${road.name}`} checked={selectedRoadIds.includes(road.id)} onChange={e => setSelectedRoadIds(prev => e.target.checked ? [...prev, road.id] : prev.filter(id => id !== road.id))} />
      {editingId === road.id ? (
        <>
          <Input aria-label="Edit road name" value={editingName} onChange={e => setEditingName(e.target.value)} maxLength={100} style={{ flex: 1, minWidth: 160 }} />
          <Button disabled={busy || !editingName.trim()} onClick={() => {
            changeRoads(edits.roads.map(r => r.id === road.id ? { ...r, name: editingName.trim() } : r));
            setEditingId(null); setEditingName('');
          }}>Save name</Button>
          <Button variant="ghost" onClick={() => { setEditingId(null); setEditingName(''); }}>Cancel</Button>
        </>
      ) : (
        <>
          <strong style={{ flex: 1 }}>{road.name}</strong><span>{road.twoWay ? 'Two-way' : 'One-way'}</span>
          <Button variant="ghost" onClick={() => { const a = nodes.current[road.from], b = nodes.current[road.to]; if (a && b) map.current?.fitBounds([a, ...road.points, b], { padding: [40,40], maxZoom: 18 }); }}>Locate</Button>
          <Button variant="ghost" disabled={busy} onClick={() => { setEditingId(road.id); setEditingName(road.name); }}>Rename</Button>
          <Button variant="ghost" disabled={busy} onClick={() => changeRoads(edits.roads.map(r => r.id === road.id ? { ...r, twoWay: !r.twoWay } : r))}>Change direction</Button>
          {!road.twoWay && <Button variant="ghost" disabled={busy} onClick={() => changeRoads(edits.roads.map(r => r.id === road.id ? { ...r, from: r.to, to: r.from, points: [...r.points].reverse() } : r))}>Reverse</Button>}
          <Button variant="danger" disabled={busy} onClick={() => removeLocalRoads([road.id])}>Remove</Button>
        </>
      )}
    </div>)}
    {(edits?.removedEdges?.length || 0) > 0 && <>
      <h3>Removed base roads ({edits?.removedEdges?.length})</h3>
      {edits?.removedEdges?.map(([a, b]) => <div key={`${a}-${b}`} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', borderTop: '1px solid #e5e7eb', padding: '10px 0' }}>
        <strong style={{ flex: 1 }}>Road segment {a}–{b}</strong>
        <Button variant="ghost" onClick={() => { const pa = nodes.current[a], pb = nodes.current[b]; if (pa && pb) map.current?.fitBounds([pa, pb], { padding: [40, 40], maxZoom: 18 }); }}>Locate</Button>
        <Button variant="ghost" disabled={busy} onClick={() => toggleRemoveEdge.current(a, b)}>Restore</Button>
      </div>)}
    </>}
    <p style={{ fontSize: 12 }}>Corrections are stored separately on the backend server. Save & apply affects future route searches and fare estimates; existing bookings keep their recorded fare.</p>
  </Card>;
}
