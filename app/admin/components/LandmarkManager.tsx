'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { adminFetch } from '../lib/adminClient';
import { Button, Card, Input } from '../lib/ui';
import type { Landmark } from '@/lib/landmarks';

const CATEGORIES = [
  { value: 'commercial', label: 'Commercial / Mall' },
  { value: 'school', label: 'School' },
  { value: 'hospital', label: 'Hospital / Clinic' },
  { value: 'terminal', label: 'Terminal' },
  { value: 'church', label: 'Church' },
  { value: 'government', label: 'Government' },
  { value: 'residential', label: 'Subdivision / Residential' },
  { value: 'other', label: 'Other' },
] as const;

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
    script.onerror = () => { leafletLoading = undefined; reject(new Error('Map failed to load.')); };
    document.head.appendChild(script);
  });
}

export default function LandmarkManager() {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const L = useRef<any>(null);
  const layer = useRef<any>(null);

  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [name, setName] = useState('');
  const [barangay, setBarangay] = useState('');
  const [category, setCategory] = useState<Landmark['category']>('commercial');
  const [radiusMeters, setRadiusMeters] = useState('30');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Loading landmarks...');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return landmarks;
    return landmarks.filter(l => l.name.toLowerCase().includes(q) || (l.barangay || '').toLowerCase().includes(q));
  }, [landmarks, search]);

  useEffect(() => {
    let stopped = false;
    (async () => {
      try {
        const [leaflet, data] = await Promise.all([
          loadLeaflet(),
          adminFetch<{ landmarks: Landmark[] }>('/api/admin/landmarks'),
        ]);
        if (stopped || !host.current) return;
        L.current = leaflet;
        setLandmarks(data.landmarks);
        const instance = leaflet.map(host.current, { preferCanvas: true }).setView([7.008, 125.09], 15);
        map.current = instance;
        leaflet.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 20,
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(instance);
        layer.current = leaflet.layerGroup().addTo(instance);
        instance.on('click', (e: any) => {
          setSelectedId(null);
          setPin({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) });
          setName('');
          setBarangay('');
          setCategory('commercial');
          setRadiusMeters('30');
          setMessage('New landmark pin placed. Enter name and click Add landmark.');
        });
        setMessage('Click anywhere on the map to add a landmark, or click an existing pin to edit/delete.');
      } catch (error: any) {
        if (!stopped) setMessage(error.message);
      }
    })();
    return () => { stopped = true; map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!layer.current || !L.current) return;
    const leaflet = L.current;
    const group = layer.current;
    group.clearLayers();

    for (const lm of landmarks) {
      const isSelected = lm.id === selectedId;
      leaflet.circle([lm.lat, lm.lng], {
        radius: lm.radiusMeters,
        color: isSelected ? '#eab308' : '#0f766e',
        weight: isSelected ? 2 : 1,
        fillColor: isSelected ? '#fef08a' : '#14b8a6',
        fillOpacity: 0.18,
        interactive: false,
      }).addTo(group);

      leaflet.circleMarker([lm.lat, lm.lng], {
        radius: isSelected ? 8 : 6,
        color: isSelected ? '#a16207' : '#0f766e',
        fillColor: isSelected ? '#facc15' : '#ffffff',
        fillOpacity: 1,
        weight: 2,
      })
        .bindTooltip(`${lm.name}${lm.barangay ? `, ${lm.barangay}` : ''} (${lm.radiusMeters}m)`)
        .on('click', (e: any) => {
          leaflet.DomEvent.stopPropagation(e);
          setSelectedId(lm.id);
          setPin({ lat: lm.lat, lng: lm.lng });
          setName(lm.name);
          setBarangay(lm.barangay || '');
          setCategory(lm.category || 'other');
          setRadiusMeters(String(lm.radiusMeters));
          setMessage(`Editing "${lm.name}". Update details or delete below.`);
        })
        .addTo(group);
    }

    if (pin && !selectedId) {
      const r = Math.max(5, Math.min(500, Number(radiusMeters) || 30));
      leaflet.circle([pin.lat, pin.lng], {
        radius: r,
        color: '#ea580c',
        weight: 2,
        dashArray: '5 5',
        fillColor: '#fb923c',
        fillOpacity: 0.2,
        interactive: false,
      }).addTo(group);
      leaflet.circleMarker([pin.lat, pin.lng], {
        radius: 7,
        color: '#ea580c',
        fillColor: '#fff',
        fillOpacity: 1,
        weight: 2,
        interactive: false,
      }).bindTooltip('New landmark', { permanent: true }).addTo(group);
    }
  }, [landmarks, selectedId, pin, radiusMeters]);

  async function saveLandmark() {
    if (!pin || !name.trim()) return;
    const radius = Math.max(5, Math.min(500, Number(radiusMeters) || 30));
    setBusy(true);
    try {
      if (selectedId) {
        const data = await adminFetch<{ landmarks: Landmark[] }>('/api/admin/landmarks', {
          method: 'PUT',
          body: JSON.stringify({ id: selectedId, name: name.trim(), barangay: barangay.trim(), category, lat: pin.lat, lng: pin.lng, radiusMeters: radius }),
        });
        setLandmarks(data.landmarks);
        setMessage(`Updated "${name.trim()}" (${radius}m radius).`);
      } else {
        const data = await adminFetch<{ landmark: Landmark; landmarks: Landmark[] }>('/api/admin/landmarks', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim(), barangay: barangay.trim(), category, lat: pin.lat, lng: pin.lng, radiusMeters: radius }),
        });
        setLandmarks(data.landmarks);
        setSelectedId(null);
        setPin(null);
        setName('');
        setBarangay('');
        setMessage(`Added "${data.landmark.name}" (${radius}m radius). Pickups/destinations within ${radius}m will use this label.`);
      }
    } catch (error: any) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteLandmark() {
    if (!selectedId) return;
    setBusy(true);
    try {
      const data = await adminFetch<{ landmarks: Landmark[] }>(`/api/admin/landmarks?id=${encodeURIComponent(selectedId)}`, { method: 'DELETE' });
      setLandmarks(data.landmarks);
      setSelectedId(null);
      setPin(null);
      setName('');
      setBarangay('');
      setMessage('Landmark deleted.');
    } catch (error: any) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Kidapawan Landmark Manager</h2>
            <span style={{ fontSize: 12, fontWeight: 600, padding: '2px 8px', borderRadius: 999, background: '#ccfbf1', color: '#115e59' }}>
              {landmarks.length} landmarks
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
            Pickups &amp; destinations within a landmark&apos;s radius (default 30m) automatically show the landmark name to drivers.
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Input
            aria-label="Search landmarks"
            placeholder="Search landmark or barangay..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: 220 }}
          />
          {search.trim() && filtered.length > 0 && (
            <Button variant="ghost" onClick={() => {
              const first = filtered[0];
              map.current?.setView([first.lat, first.lng], 18);
              setSelectedId(first.id);
              setPin({ lat: first.lat, lng: first.lng });
              setName(first.name);
              setBarangay(first.barangay || '');
              setCategory(first.category || 'other');
              setRadiusMeters(String(first.radiusMeters));
            }}>Locate</Button>
          )}
        </div>
      </div>

      {/* Status */}
      <div role="status" style={{ padding: '8px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, color: '#334155', marginBottom: 10 }}>
        {message}
      </div>

      {/* Map */}
      <div ref={host} aria-label="Landmark map" style={{ height: '60vh', minHeight: 420, borderRadius: 10, border: '1px solid #e2e8f0', zIndex: 0 }} />

      {/* Contextual Create / Edit Bar */}
      {pin && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: 12, marginTop: 10, background: selectedId ? '#fefce8' : '#fff7ed', border: `1px solid ${selectedId ? '#fde047' : '#fed7aa'}`, borderRadius: 10 }}>
          <Input aria-label="Landmark name" placeholder="Landmark name (e.g. Jollibee Kidapawan)" value={name} onChange={e => setName(e.target.value)} maxLength={100} style={{ flex: 2, minWidth: 180 }} />
          <Input aria-label="Barangay" placeholder="Barangay (optional)" value={barangay} onChange={e => setBarangay(e.target.value)} maxLength={80} style={{ flex: 1, minWidth: 130 }} />
          <select
            aria-label="Category"
            value={category}
            onChange={e => setCategory(e.target.value as Landmark['category'])}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, background: '#fff' }}
          >
            {CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <Input aria-label="Match radius (meters)" type="number" min={5} max={500} value={radiusMeters} onChange={e => setRadiusMeters(e.target.value)} style={{ width: 85 }} title="Match radius in meters" />
          <span style={{ fontSize: 12, color: '#64748b' }}>m</span>
          <Button disabled={busy || !name.trim()} onClick={saveLandmark}>{busy ? 'Saving...' : selectedId ? 'Update' : 'Add landmark'}</Button>
          {selectedId && <Button variant="danger" disabled={busy} onClick={deleteLandmark}>Delete</Button>}
          <Button variant="ghost" onClick={() => { setSelectedId(null); setPin(null); setName(''); setBarangay(''); }}>Cancel</Button>
        </div>
      )}

      {/* CRUD Data Table */}
      <div style={{ marginTop: 16, overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f8fafc', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
              <th style={{ padding: '10px 12px' }}>Landmark Name</th>
              <th style={{ padding: '10px 12px' }}>Barangay</th>
              <th style={{ padding: '10px 12px' }}>Category</th>
              <th style={{ padding: '10px 12px' }}>Radius</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: 16, textAlign: 'center', color: '#64748b' }}>
                  {landmarks.length === 0 ? 'No landmarks yet. Click anywhere on the map to add one.' : 'No matching landmarks.'}
                </td>
              </tr>
            ) : filtered.map(lm => (
              <tr key={lm.id} style={{ borderTop: '1px solid #f1f5f9', background: lm.id === selectedId ? '#fefce8' : '#fff' }}>
                <td style={{ padding: '8px 12px', fontWeight: 600 }}>{lm.name}</td>
                <td style={{ padding: '8px 12px', color: '#475569' }}>{lm.barangay || '—'}</td>
                <td style={{ padding: '8px 12px', color: '#475569', textTransform: 'capitalize' }}>{lm.category || 'other'}</td>
                <td style={{ padding: '8px 12px', color: '#475569' }}>{lm.radiusMeters}m</td>
                <td style={{ padding: '8px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                  <span style={{ display: 'inline-flex', gap: 6 }}>
                    <Button variant="ghost" onClick={() => {
                      map.current?.setView([lm.lat, lm.lng], 18);
                      setSelectedId(lm.id);
                      setPin({ lat: lm.lat, lng: lm.lng });
                      setName(lm.name);
                      setBarangay(lm.barangay || '');
                      setCategory(lm.category || 'other');
                      setRadiusMeters(String(lm.radiusMeters));
                      setMessage(`Editing "${lm.name}".`);
                    }}>Edit</Button>
                    <Button variant="danger" disabled={busy} onClick={async () => {
                      setBusy(true);
                      try {
                        const data = await adminFetch<{ landmarks: Landmark[] }>(`/api/admin/landmarks?id=${encodeURIComponent(lm.id)}`, { method: 'DELETE' });
                        setLandmarks(data.landmarks);
                        if (selectedId === lm.id) { setSelectedId(null); setPin(null); setName(''); setBarangay(''); }
                        setMessage(`Deleted "${lm.name}".`);
                      } catch (err: any) { setMessage(err.message); } finally { setBusy(false); }
                    }}>Delete</Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
