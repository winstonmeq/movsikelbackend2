'use client';

import React, { useCallback, useEffect, useState } from 'react';
import RoadNetworkEditor from './components/RoadNetworkEditor';
import { useRouter } from 'next/navigation';
import { adminFetch, clearToken, getToken } from './lib/adminClient';
import { Button, Card, Input, RoleTabs, StatusBadge, colors } from './lib/ui';

type User = {
  id: string;
  name: string;
  phone: string;
  role: string;
  status: string;
  homeBarangay: string;
  homeAddress: string;
  vehicleType: string;
  plateNumber: string;
  tricycleNumber: string;
  online: boolean;
  createdAt: string;
};

type Stats = {
  passengers: number;
  drivers: number;
  onlineDrivers: number;
  suspended: number;
  banned: number;
  totalRides: number;
  completedRides: number;
  activeRides: number;
  sharedRideRequests: number;
  bookingRideRequests: number;
  estimatedRevenue: number;
};

type PageMeta = {
  page: number;
  pages: number;
  total: number;
  limit: number;
};

export default function AdminDashboard() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [roadsDirty, setRoadsDirty] = useState(false);
  const [tab, setTab] = useState<'overview' | 'users' | 'rides' | 'livemap' | 'ads' | 'wallet' | 'ratings' | 'analytics' | 'pricing' | 'roads'>('overview');

  useEffect(() => {
    if (!getToken()) {
      router.replace('/admin/login');
    } else {
      setReady(true);
    }
  }, [router]);

  if (!ready) return null;

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 18px 60px' }}>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 22
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>MovSikel Admin</h1>
          <p style={{ margin: '2px 0 0', color: colors.muted, fontSize: 14 }}>
            Manage passengers, drivers, and rides.
          </p>
        </div>
        <Button
          variant="ghost"
          onClick={() => {
            clearToken();
            router.replace('/admin/login');
          }}
        >
          Sign out
        </Button>
      </header>

      <div style={{ marginBottom: 20 }}>
        <RoleTabs
          value={tab}
          onChange={(v) => {
            if (v !== tab && tab === 'roads' && roadsDirty && !window.confirm('Discard unapplied road changes?')) return;
            if (v !== tab) setRoadsDirty(false);
            setTab(v as typeof tab);
          }}
          options={[
            { label: 'Overview', value: 'overview' },
            { label: 'Users', value: 'users' },
            { label: 'Rides', value: 'rides' },
            { label: 'Live Map', value: 'livemap' },
            { label: 'Analytics', value: 'analytics' },
            { label: 'Ads', value: 'ads' },
            { label: 'Wallet', value: 'wallet' },
            { label: 'Ratings', value: 'ratings' },
            { label: 'Pricing', value: 'pricing' },
            { label: 'Road Network', value: 'roads' },
          ]}
        />
      </div>

      {tab === 'overview' && <Overview />}
      {tab === 'users' && <Users />}
      {tab === 'rides' && <Rides />}
      {tab === 'livemap' && <LiveMap />}
      {tab === 'analytics' && <Analytics />}
      {tab === 'ads' && <Ads />}
      {tab === 'wallet' && <Wallet />}
      {tab === 'ratings' && <Ratings />}
      {tab === 'pricing' && <Pricing />}
      {tab === 'roads' && <RoadNetworkEditor onDirtyChange={setRoadsDirty} />}
    </div>
  );
}

function Overview() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    adminFetch<{ stats: Stats }>('/api/admin/overview')
      .then((d) => setStats(d.stats))
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Card style={{ color: colors.danger }}>{error}</Card>;
  if (!stats) return <Card>Loading…</Card>;

  const tiles = [
    { label: 'Passengers', value: stats.passengers },
    { label: 'Drivers', value: stats.drivers },
    { label: 'Drivers online', value: stats.onlineDrivers },
    { label: 'Active rides', value: stats.activeRides },
    { label: 'Completed rides', value: stats.completedRides },
    { label: 'Total rides', value: stats.totalRides },
    { label: 'Shared ride requests', value: stats.sharedRideRequests },
    { label: 'Booking ride requests', value: stats.bookingRideRequests },
    { label: 'Suspended', value: stats.suspended },
    { label: 'Banned', value: stats.banned },
    { label: 'Est. revenue (₱)', value: stats.estimatedRevenue.toLocaleString() }
  ];

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
        gap: 12
      }}
    >
      {tiles.map((t) => (
        <Card key={t.label}>
          <div style={{ color: colors.muted, fontSize: 13 }}>{t.label}</div>
          <div style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>{t.value}</div>
        </Card>
      ))}
    </div>
  );
}

function Users() {
  const [users, setUsers] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [pageMeta, setPageMeta] = useState<PageMeta>({ page: 1, pages: 1, total: 0, limit: 50 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<User | null>(null);

  const load = useCallback(async (nextPage = 1) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (role !== 'all') params.set('role', role);
      if (status !== 'all') params.set('status', status);
      params.set('page', String(nextPage));
      params.set('limit', '50');
      const data = await adminFetch<{ users: User[]; page: number; pages: number; total: number; limit: number }>(
        `/api/admin/users?${params.toString()}`
      );
      setUsers(data.users);
      setPageMeta({ page: data.page, pages: data.pages, total: data.total, limit: data.limit });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [search, role, status]);

  useEffect(() => {
    load(1);
  }, [role, status]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <Input
              placeholder="Search name or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
	              onKeyDown={(e) => e.key === 'Enter' && load(1)}
	            />
	          </div>
	          <Button onClick={() => load(1)}>Search</Button>
        </div>
        <div style={{ display: 'flex', gap: 16, marginTop: 14, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 12, color: colors.muted, marginBottom: 6 }}>Role</div>
            <RoleTabs
              value={role}
              onChange={setRole}
              options={[
                { label: 'All', value: 'all' },
                { label: 'Passengers', value: 'passenger' },
                { label: 'Drivers', value: 'driver' },
                { label: 'Admins', value: 'admin' }
              ]}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, color: colors.muted, marginBottom: 6 }}>Status</div>
            <RoleTabs
              value={status}
              onChange={setStatus}
              options={[
                { label: 'All', value: 'all' },
                { label: 'Active', value: 'active' },
                { label: 'Suspended', value: 'suspended' },
                { label: 'Banned', value: 'banned' }
              ]}
            />
          </div>
        </div>
      </Card>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}

	      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                <Th>Name</Th>
                <Th>Phone</Th>
	                <Th>Role</Th>
	                <Th>Status</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                  <Td>
                    {u.name}
                    {u.role === 'driver' && u.online && (
                      <span style={{ color: colors.ok, fontSize: 12, marginLeft: 6 }}>● online</span>
                    )}
	                  </Td>
                  <Td>{u.phone}</Td>
                  <Td style={{ textTransform: 'capitalize' }}>{u.role}</Td>
                  <Td>
                    <StatusBadge status={u.status} />
                  </Td>
                  <Td>
                    <Button variant="ghost" onClick={() => setEditing(u)}>
                      Manage
                    </Button>
                  </Td>
                </tr>
              ))}
              {!loading && users.length === 0 && (
                <tr>
                  <Td colSpan={5} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                    No users found.
                  </Td>
                </tr>
              )}
            </tbody>
          </table>
	        </div>
	      </Card>

	      <PaginationControls
	        page={pageMeta.page}
	        pages={pageMeta.pages}
	        total={pageMeta.total}
	        limit={pageMeta.limit}
	        loading={loading}
	        onPrev={() => load(pageMeta.page - 1)}
	        onNext={() => load(pageMeta.page + 1)}
	      />

      {editing && (
        <ManageUserModal
          user={editing}
          onClose={() => setEditing(null)}
	          onSaved={() => {
	            setEditing(null);
	            load(pageMeta.page);
	          }}
	        />
      )}
    </div>
  );
}

function ManageUserModal({
  user,
  onClose,
  onSaved
}: {
  user: User;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [homeBarangay, setHomeBarangay] = useState(user.homeBarangay);
  const [plateNumber, setPlateNumber] = useState(user.plateNumber);
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function patch(payload: Record<string, unknown>, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setBusy(true);
    setError('');
    try {
      await adminFetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
      setBusy(false);
    }
  }

  async function saveProfile() {
    const payload: Record<string, unknown> = { name, phone, homeBarangay };
    if (user.role === 'driver') payload.plateNumber = plateNumber;
    if (newPassword.trim()) payload.newPassword = newPassword.trim();
    await patch(payload);
  }

  async function remove() {
    if (!window.confirm(`Delete ${user.name}? This cannot be undone.`)) return;
    setBusy(true);
    setError('');
    try {
      await adminFetch(`/api/admin/users/${user.id}`, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
      setBusy(false);
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 50
      }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: 460, maxWidth: '100%' }}>
        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: 19 }}>Manage user</h2>
            <StatusBadge status={user.status} />
          </div>
          <p style={{ color: colors.muted, fontSize: 13, margin: '4px 0 16px', textTransform: 'capitalize' }}>
            {user.role}
          </p>

          <Field label="Full name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone">
            <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Home barangay">
            <Input value={homeBarangay} onChange={(e) => setHomeBarangay(e.target.value)} />
          </Field>
          {user.role === 'driver' && (
            <Field label="Plate number">
              <Input value={plateNumber} onChange={(e) => setPlateNumber(e.target.value)} />
            </Field>
          )}
          <Field label="Reset password (leave blank to keep)">
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password (min 8 chars)"
            />
          </Field>

          {error && <p style={{ color: colors.danger, fontSize: 13 }}>{error}</p>}

          <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <Button onClick={saveProfile} disabled={busy}>
              Save changes
            </Button>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
          </div>

          <hr style={{ border: 0, borderTop: `1px solid ${colors.border}`, margin: '18px 0' }} />
          <div style={{ fontSize: 12, color: colors.muted, marginBottom: 8 }}>Account status</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {user.status !== 'active' && (
              <Button variant="ghost" onClick={() => patch({ status: 'active' })} disabled={busy}>
                Reactivate
              </Button>
            )}
            {user.status !== 'suspended' && (
              <Button
                variant="warn"
                onClick={() => patch({ status: 'suspended' }, `Suspend ${user.name}?`)}
                disabled={busy}
              >
                Suspend
              </Button>
            )}
            {user.status !== 'banned' && (
              <Button
                variant="danger"
                onClick={() => patch({ status: 'banned' }, `Ban ${user.name}?`)}
                disabled={busy}
              >
                Ban
              </Button>
            )}
            <Button variant="danger" onClick={remove} disabled={busy}>
              Delete
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Rides() {
  const [rides, setRides] = useState<any[]>([]);
  const [status, setStatus] = useState('all');
  const [pageMeta, setPageMeta] = useState<PageMeta>({ page: 1, pages: 1, total: 0, limit: 50 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (nextPage = 1) => {
    setLoading(true);
    setError('');
    try {
    const params = new URLSearchParams();
    if (status !== 'all') params.set('status', status);
      params.set('page', String(nextPage));
    params.set('limit', '50');
      const data = await adminFetch<{ rides: any[]; page: number; pages: number; total: number; limit: number }>(
        `/api/admin/rides?${params.toString()}`
      );
      setRides(data.rides);
      setPageMeta({ page: data.page, pages: data.pages, total: data.total, limit: data.limit });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    load(1);
  }, [status]);

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <RoleTabs
          value={status}
          onChange={setStatus}
          options={[
            { label: 'All', value: 'all' },
            { label: 'Requested', value: 'requested' },
            { label: 'Accepted', value: 'accepted' },
            { label: 'In progress', value: 'in_progress' },
            { label: 'Completed', value: 'completed' },
            { label: 'Cancelled', value: 'cancelled' },
            { label: 'No drivers', value: 'no_drivers' }
          ]}
        />
      </div>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}

	      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                <Th>When</Th>
                <Th>Passenger</Th>
                <Th>Driver</Th>
                <Th>Type</Th>
                <Th>Fare (₱)</Th>
	                <Th>Status</Th>
	                <Th>Dispatch</Th>
	              </tr>
            </thead>
            <tbody>
              {rides.map((r) => (
                <tr key={r._id} style={{ borderTop: `1px solid ${colors.border}` }}>
                  <Td>{new Date(r.createdAt).toLocaleString()}</Td>
                  <Td>{r.passengerId?.name || '—'}</Td>
                  <Td>{r.driverId?.name || '—'}</Td>
                  <Td style={{ textTransform: 'capitalize' }}>{r.rideType}</Td>
                  <Td>{r.offeredFare ?? r.fareEstimate ?? '—'}</Td>
                  <Td>
	                    <StatusBadge status={r.status} />
	                  </Td>
	                  <Td>
	                    <DispatchMetrics ride={r} />
	                  </Td>
                </tr>
              ))}
              {rides.length === 0 && (
                <tr>
	                  <Td colSpan={7} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                    No rides found.
                  </Td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
	      </Card>

	      <PaginationControls
	        page={pageMeta.page}
	        pages={pageMeta.pages}
	        total={pageMeta.total}
	        limit={pageMeta.limit}
	        loading={loading}
	        onPrev={() => load(pageMeta.page - 1)}
	        onNext={() => load(pageMeta.page + 1)}
	      />
	    </div>
  );
}

function PaginationControls({
  page,
  pages,
  total,
  limit,
  loading,
  onPrev,
  onNext
}: {
  page: number;
  pages: number;
  total: number;
  limit: number;
  loading: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(page * limit, total);

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        marginTop: 12,
        flexWrap: 'wrap'
      }}
    >
      <span style={{ color: colors.muted, fontSize: 13 }}>
        Showing {start}-{end} of {total}
      </span>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Button variant="ghost" onClick={onPrev} disabled={loading || page <= 1}>
          ← Prev
        </Button>
        <span style={{ color: colors.muted, fontSize: 13 }}>
          Page {page} of {Math.max(pages, 1)}
        </span>
        <Button variant="ghost" onClick={onNext} disabled={loading || page >= pages}>
          Next →
        </Button>
      </div>
    </div>
  );
}

function formatDurationMs(value?: number) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < 1000) return `${Math.round(value)}ms`;
  return `${(value / 1000).toFixed(value < 10000 ? 1 : 0)}s`;
}

function DispatchMetrics({ ride }: { ride: any }) {
  const metrics = ride.dispatchMetrics || {};
  const acceptLatency = formatDurationMs(metrics.acceptLatencyMs);
  const firstOfferLatency = formatDurationMs(metrics.firstOfferLatencyMs);
  const acceptDistance =
    typeof metrics.acceptDistanceMeters === 'number'
      ? `${Math.round(metrics.acceptDistanceMeters)}m`
      : null;
  const stageCount = typeof metrics.dispatchStageCount === 'number' ? metrics.dispatchStageCount : null;
  const offeredCount = typeof metrics.offeredDriverCount === 'number' ? metrics.offeredDriverCount : null;

  if (!ride.dispatchMetrics) {
    return <span style={{ color: colors.muted }}>No data</span>;
  }

  return (
    <div style={{ fontSize: 12, lineHeight: 1.5, minWidth: 150 }}>
      <div>
        <strong>
          {acceptLatency
            ? `Accepted ${acceptLatency}`
            : firstOfferLatency
            ? `First offer ${firstOfferLatency}`
            : 'Dispatching'}
        </strong>
      </div>
      <div style={{ color: colors.muted }}>
        Stage {stageCount ?? '-'} / offered {offeredCount ?? 0}
      </div>
      <div style={{ color: colors.muted }}>
        {acceptDistance
          ? `Accept distance ${acceptDistance}`
          : metrics.noDriversAt
          ? `No drivers ${new Date(metrics.noDriversAt).toLocaleTimeString()}`
          : 'Waiting'}
      </div>
    </div>
  );
}

function LiveMap() {
  const [drivers, setDrivers] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const mapRef = React.useRef<any>(null);
  const markersRef = React.useRef<Record<string, any>>({});
  const leafletRef = React.useRef<any>(null);

  // Load Leaflet from CDN once (no npm dependency added to the backend).
  useEffect(() => {
    let cancelled = false;

    function ensureLeaflet(): Promise<any> {
      return new Promise((resolve, reject) => {
        const w = window as any;
        if (w.L) return resolve(w.L);
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
        document.head.appendChild(css);
        const script = document.createElement('script');
        script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
        script.onload = () => resolve((window as any).L);
        script.onerror = () => reject(new Error('Could not load map library.'));
        document.head.appendChild(script);
      });
    }

    ensureLeaflet()
      .then((L) => {
        if (cancelled) return;
        leafletRef.current = L;
        if (!mapRef.current) {
          // Default center: Kidapawan City (pilot area). Map recenters on first data.
          const map = L.map('admin-live-map').setView([7.022705, 125.087725], 14);
          L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap',
            maxZoom: 19
          }).addTo(map);
          mapRef.current = map;
        }
        load();
      })
      .catch((e) => setError(e.message));

    const timer = setInterval(() => {
      if (leafletRef.current && mapRef.current) load();
    }, 3000); // poll every 3s while the map tab is open

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markersRef.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    try {
      const data = await adminFetch<{ drivers: any[] }>('/api/admin/drivers/live');
      setDrivers(data.drivers);
      setUpdatedAt(new Date());
      setError('');
      renderMarkers(data.drivers);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load drivers');
    }
  }

  function renderMarkers(list: any[]) {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;

    const seen = new Set<string>();
    list.forEach((d) => {
      seen.add(d.id);
      const label = `${d.name}${d.plateNumber ? ' • ' + d.plateNumber : ''}`;
      if (markersRef.current[d.id]) {
        markersRef.current[d.id].setLatLng([d.lat, d.lng]).setPopupContent(label);
      } else {
        markersRef.current[d.id] = L.marker([d.lat, d.lng]).addTo(map).bindPopup(label);
      }
    });
    // Remove markers for drivers no longer online.
    Object.keys(markersRef.current).forEach((id) => {
      if (!seen.has(id)) {
        map.removeLayer(markersRef.current[id]);
        delete markersRef.current[id];
      }
    });
  }

  return (
    <div>
      <Card style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong>{drivers.length}</strong> driver{drivers.length === 1 ? '' : 's'} online
          {updatedAt && (
            <span style={{ color: colors.muted, fontSize: 13, marginLeft: 8 }}>
              · updated {updatedAt.toLocaleTimeString()}
            </span>
          )}
        </div>
        <span style={{ color: colors.muted, fontSize: 12 }}>Auto-refreshes every 3s</span>
      </Card>
      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div id="admin-live-map" style={{ height: 520, width: '100%' }} />
      </Card>
    </div>
  );
}

type Ad = {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl: string;
  active: boolean;
  order: number;
  createdAt: string;
};

function Ads() {
  const [ads, setAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Ad | 'new' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await adminFetch<{ ads: Ad[] }>('/api/admin/ads');
      setAds(data.ads);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleActive(ad: Ad) {
    try {
      await adminFetch(`/api/admin/ads/${ad.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !ad.active })
      });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  }

  async function remove(ad: Ad) {
    if (!window.confirm(`Delete "${ad.title}"? This cannot be undone.`)) return;
    try {
      await adminFetch(`/api/admin/ads/${ad.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div>
      <Card style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <strong>“Check this out” promos</strong>
          <p style={{ margin: '2px 0 0', color: colors.muted, fontSize: 13 }}>
            Shown in the passenger app dashboard. Tapping an active promo opens its link.
          </p>
        </div>
        <Button onClick={() => setEditing('new')}>+ New ad</Button>
      </Card>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                <Th>Image</Th>
                <Th>Title</Th>
                <Th>Link</Th>
                <Th>Order</Th>
                <Th>Active</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody>
              {ads.map((ad) => (
                <tr key={ad.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                  <Td>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={ad.imageUrl}
                      alt={ad.title}
                      style={{ width: 72, height: 44, objectFit: 'cover', borderRadius: 6, background: colors.bg }}
                    />
                  </Td>
                  <Td>{ad.title}</Td>
                  <Td style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <a href={ad.linkUrl} target="_blank" rel="noreferrer" style={{ color: colors.primary }}>
                      {ad.linkUrl}
                    </a>
                  </Td>
                  <Td>{ad.order}</Td>
                  <Td>
                    <button
                      onClick={() => toggleActive(ad)}
                      style={{
                        cursor: 'pointer',
                        border: 'none',
                        borderRadius: 999,
                        padding: '2px 10px',
                        fontSize: 12,
                        fontWeight: 600,
                        color: ad.active ? colors.ok : colors.muted,
                        background: `${ad.active ? colors.ok : colors.muted}1a`
                      }}
                    >
                      {ad.active ? 'Active' : 'Hidden'}
                    </button>
                  </Td>
                  <Td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <Button variant="ghost" onClick={() => setEditing(ad)}>Edit</Button>
                      <Button variant="danger" onClick={() => remove(ad)}>Delete</Button>
                    </div>
                  </Td>
                </tr>
              ))}
              {!loading && ads.length === 0 && (
                <tr>
                  <Td colSpan={6} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                    No ads yet. Click “New ad” to add one.
                  </Td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <AdModal
          ad={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function AdModal({
  ad,
  onClose,
  onSaved
}: {
  ad: Ad | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(ad?.title ?? '');
  const [imageUrl, setImageUrl] = useState(ad?.imageUrl ?? '');
  const [linkUrl, setLinkUrl] = useState(ad?.linkUrl ?? '');
  const [order, setOrder] = useState(String(ad?.order ?? 0));
  const [active, setActive] = useState(ad?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setBusy(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        imageUrl: imageUrl.trim(),
        linkUrl: linkUrl.trim(),
        order: Number(order) || 0,
        active
      };
      if (ad) {
        await adminFetch(`/api/admin/ads/${ad.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await adminFetch('/api/admin/ads', { method: 'POST', body: JSON.stringify(payload) });
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
      setBusy(false);
    }
  }

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15,23,42,0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 50
      }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: 480, maxWidth: '100%' }}>
        <Card>
          <h2 style={{ margin: '0 0 16px', fontSize: 19 }}>{ad ? 'Edit ad' : 'New ad'}</h2>

          <Field label="Title / label">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Refer & ride" />
          </Field>
          <Field label="Image URL">
            <Input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…/banner.jpg" />
          </Field>
          {imageUrl.trim() && (
            <div style={{ marginBottom: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="preview"
                style={{ width: '100%', height: 140, objectFit: 'cover', borderRadius: 10, background: colors.bg }}
              />
            </div>
          )}
          <Field label="Facebook page or website URL">
            <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://facebook.com/yourpage" />
          </Field>
          <Field label="Display order (lower shows first)">
            <Input type="number" value={order} onChange={(e) => setOrder(e.target.value)} />
          </Field>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, fontSize: 14 }}>
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active (visible in the passenger app)
          </label>

          {error && <p style={{ color: colors.danger, fontSize: 13 }}>{error}</p>}

          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Button onClick={save} disabled={busy}>{ad ? 'Save changes' : 'Create ad'}</Button>
            <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

type DriverWalletRow = {
  driverId: string;
  name: string;
  phone: string;
  balance: number;
  lifetimeDebits: number;
  lifetimeRewards: number;
  lifetimeTopUps: number;
  lifetimeReferralBonus: number;
};

type WalletSummary = {
  totalFeesCollected: number;
  totalRewardsPaid: number;
  totalTopUps: number;
  totalReferralBonus: number;
  netPlatformRevenue: number;
};

type WalletTx = {
  id: string;
  driver: { id: string; name: string; phone: string };
  type: string;
  direction: string;
  amount: number;
  balanceAfter: number;
  description: string;
  rideId: string | null;
  createdAt: string;
};

function peso(v: number) {
  return `₱${v.toFixed(2)}`;
}

function Wallet() {
  const [drivers, setDrivers] = useState<DriverWalletRow[]>([]);
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [txns, setTxns] = useState<WalletTx[]>([]);
  const [search, setSearch] = useState('');
  const [selectedDriver, setSelectedDriver] = useState<DriverWalletRow | null>(null);
  const [topupAmount, setTopupAmount] = useState('');
  const [topupNote, setTopupNote] = useState('');
  const [topupDir, setTopupDir] = useState<'credit' | 'debit'>('credit');
  const [txDriver, setTxDriver] = useState('');
  const [txType, setTxType] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [txError, setTxError] = useState('');
  const [activeSection, setActiveSection] = useState<'balances' | 'ledger'>('balances');

  const loadDrivers = useCallback(async () => {
    setError('');
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('search', search.trim());
      const data = await adminFetch<{ drivers: DriverWalletRow[]; summary: WalletSummary }>(
        `/api/admin/wallet?${params}`
      );
      setDrivers(data.drivers);
      setSummary(data.summary);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [search]);

  const loadTxns = useCallback(async () => {
    setTxError('');
    try {
      const params = new URLSearchParams({ limit: '40' });
      if (txDriver.trim()) params.set('driverId', txDriver.trim());
      if (txType !== 'all') params.set('type', txType);
      const data = await adminFetch<{ transactions: WalletTx[] }>(
        `/api/admin/wallet/transactions?${params}`
      );
      setTxns(data.transactions);
    } catch (e) {
      setTxError(e instanceof Error ? e.message : 'Failed');
    }
  }, [txDriver, txType]);

  useEffect(() => { loadDrivers(); }, [loadDrivers]);
  useEffect(() => { if (activeSection === 'ledger') loadTxns(); }, [activeSection, loadTxns]);

  async function applyTopup() {
    if (!selectedDriver) return;
    const amount = parseFloat(topupAmount);
    if (!amount || amount <= 0) { setError('Enter a valid amount.'); return; }
    if (!topupNote.trim()) { setError('Enter a note.'); return; }
    setBusy(true);
    setError('');
    try {
      await adminFetch('/api/admin/wallet', {
        method: 'POST',
        body: JSON.stringify({ driverId: selectedDriver.driverId, amount, note: topupNote, direction: topupDir }),
      });
      setSelectedDriver(null);
      setTopupAmount('');
      setTopupNote('');
      loadDrivers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusy(false);
    }
  }

  const balanceColor = (b: number) =>
    b <= 0 ? colors.danger : b < 10 ? colors.warn : colors.ok;

  const txColor = (dir: string) => dir === 'credit' ? colors.ok : colors.danger;

  return (
    <div>
      {/* Summary strip */}
      {summary && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10, marginBottom: 16 }}>
          {[
            { label: 'Fees collected', value: peso(summary.totalFeesCollected) },
            { label: 'Rewards paid', value: peso(summary.totalRewardsPaid) },
            { label: 'Referral bonus paid', value: peso(summary.totalReferralBonus) },
            { label: 'Total top-ups', value: peso(summary.totalTopUps) },
            { label: 'Net platform revenue', value: peso(summary.netPlatformRevenue) },
          ].map(t => (
            <Card key={t.label}>
              <div style={{ color: colors.muted, fontSize: 12 }}>{t.label}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4,
                color: t.label === 'Net platform revenue' ? colors.primary : undefined }}>{t.value}</div>
            </Card>
          ))}
        </div>
      )}

      {/* Section tabs */}
      <Card style={{ marginBottom: 16 }}>
        <RoleTabs
          value={activeSection}
          onChange={v => setActiveSection(v as typeof activeSection)}
          options={[
            { label: 'Driver balances', value: 'balances' },
            { label: 'Transaction ledger', value: 'ledger' },
          ]}
        />
      </Card>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}

      {activeSection === 'balances' && (
        <>
          <Card style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <Input
                  placeholder="Search driver by name or phone…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && loadDrivers()}
                />
              </div>
              <Button onClick={loadDrivers}>Search</Button>
            </div>
          </Card>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                    <Th>Driver</Th>
                    <Th>Balance</Th>
                    <Th>Lifetime fees</Th>
                    <Th>Rewards</Th>
                    <Th>Referral bonus</Th>
                    <Th>Top-ups</Th>
                    <Th>Actions</Th>
                  </tr>
                </thead>
                <tbody>
                  {drivers.map(d => (
                    <tr key={d.driverId} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <Td>
                        <div style={{ fontWeight: 600 }}>{d.name}</div>
                        <div style={{ color: colors.muted, fontSize: 12 }}>{d.phone}</div>
                      </Td>
                      <Td>
                        <span style={{ fontWeight: 700, color: balanceColor(d.balance) }}>
                          {peso(d.balance)}
                        </span>
                        {d.balance < 5 && (
                          <span style={{ marginLeft: 6, fontSize: 11, color: colors.warn }}>⚠ Low</span>
                        )}
                      </Td>
                      <Td>{peso(d.lifetimeDebits)}</Td>
                      <Td>{peso(d.lifetimeRewards)}</Td>
                      <Td>{peso(d.lifetimeReferralBonus)}</Td>
                      <Td>{peso(d.lifetimeTopUps)}</Td>
                      <Td>
                        <Button variant="ghost" onClick={() => { setSelectedDriver(d); setError(''); }}>
                          Top up / Adjust
                        </Button>
                      </Td>
                    </tr>
                  ))}
                  {drivers.length === 0 && (
                    <tr>
                      <Td colSpan={7} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                        No drivers found.
                      </Td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {activeSection === 'ledger' && (
        <>
          <Card style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div style={{ fontSize: 12, color: colors.muted, marginBottom: 4 }}>Driver ID (optional)</div>
                <Input placeholder="Paste driver ID to filter…" value={txDriver} onChange={e => setTxDriver(e.target.value)} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: colors.muted, marginBottom: 4 }}>Type</div>
                <RoleTabs value={txType} onChange={setTxType} options={[
                  { label: 'All', value: 'all' },
                  { label: 'Fee', value: 'fee' },
                  { label: 'Reward', value: 'reward' },
                  { label: 'Top-up', value: 'topup' },
                  { label: 'Referral', value: 'referral_bonus' },
                  { label: 'Adjustment', value: 'adjustment' },
                ]} />
              </div>
              <Button onClick={loadTxns}>Filter</Button>
            </div>
          </Card>
          {txError && <Card style={{ color: colors.danger, marginBottom: 12 }}>{txError}</Card>}
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                    <Th>Date</Th>
                    <Th>Driver</Th>
                    <Th>Type</Th>
                    <Th>Amount</Th>
                    <Th>Balance after</Th>
                    <Th>Description</Th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map(t => (
                    <tr key={t.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <Td>{new Date(t.createdAt).toLocaleString()}</Td>
                      <Td>
                        <div style={{ fontWeight: 600 }}>{t.driver.name}</div>
                        <div style={{ color: colors.muted, fontSize: 11 }}>{t.driver.phone}</div>
                      </Td>
                      <Td style={{ textTransform: 'capitalize' }}>{t.type.replace('_', ' ')}</Td>
                      <Td>
                        <span style={{ fontWeight: 700, color: txColor(t.direction) }}>
                          {t.direction === 'credit' ? '+' : '-'}{peso(t.amount)}
                        </span>
                      </Td>
                      <Td>{peso(t.balanceAfter)}</Td>
                      <Td style={{ maxWidth: 260 }}>{t.description}</Td>
                    </tr>
                  ))}
                  {txns.length === 0 && (
                    <tr>
                      <Td colSpan={6} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                        No transactions found.
                      </Td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* Top-up / Adjust modal */}
      {selectedDriver && (
        <div
          onClick={() => setSelectedDriver(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 }}
        >
          <div onClick={e => e.stopPropagation()} style={{ width: 420, maxWidth: '100%' }}>
            <Card>
              <h2 style={{ margin: '0 0 4px', fontSize: 18 }}>Top up / Adjust wallet</h2>
              <p style={{ margin: '0 0 16px', color: colors.muted, fontSize: 13 }}>
                {selectedDriver.name} · {selectedDriver.phone}
              </p>
              <div style={{ fontSize: 13, marginBottom: 16 }}>
                Current balance:{' '}
                <strong style={{ color: balanceColor(selectedDriver.balance) }}>
                  {peso(selectedDriver.balance)}
                </strong>
              </div>
              <Field label="Direction">
                <RoleTabs value={topupDir} onChange={v => setTopupDir(v as 'credit' | 'debit')} options={[
                  { label: 'Credit (add funds)', value: 'credit' },
                  { label: 'Debit (deduct)', value: 'debit' },
                ]} />
              </Field>
              <Field label="Amount (₱)">
                <Input
                  type="number"
                  min="1"
                  placeholder="e.g. 50"
                  value={topupAmount}
                  onChange={e => setTopupAmount(e.target.value)}
                />
              </Field>
              <Field label="Note (required)">
                <Input
                  placeholder="e.g. Manual top-up via GCash"
                  value={topupNote}
                  onChange={e => setTopupNote(e.target.value)}
                />
              </Field>
              {error && <p style={{ color: colors.danger, fontSize: 13 }}>{error}</p>}
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <Button onClick={applyTopup} disabled={busy}
                  variant={topupDir === 'debit' ? 'warn' : 'primary'}>
                  {topupDir === 'credit' ? 'Add funds' : 'Deduct'}
                </Button>
                <Button variant="ghost" onClick={() => setSelectedDriver(null)} disabled={busy}>Cancel</Button>
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

type RatingRow = {
  id: string;
  driver: { id: string; name: string; phone: string; plateNumber: string };
  passenger: { id: string; name: string };
  rating: number;
  comment: string;
  ratedAt: string;
  fare: number;
  completedAt: string;
};

type DriverStat = {
  driverId: string;
  name: string;
  phone: string;
  averageRating: number;
  totalRatings: number;
  breakdown: Record<number, number>;
};

function Stars({ value }: { value: number }) {
  return (
    <span style={{ letterSpacing: 1, color: '#f59e0b', fontWeight: 700 }}>
      {'★'.repeat(value)}
      <span style={{ color: colors.border }}>{'★'.repeat(5 - value)}</span>
    </span>
  );
}

function Ratings() {
  const [section, setSection] = useState<'reviews' | 'drivers'>('drivers');
  const [rows, setRows] = useState<RatingRow[]>([]);
  const [stats, setStats] = useState<DriverStat[]>([]);
  const [driverFilter, setDriverFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async (p = 1) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(p), limit: '30' });
      if (driverFilter.trim()) params.set('driverId', driverFilter.trim());
      const data = await adminFetch<{ rides: RatingRow[]; driverStats: DriverStat[]; pages: number; total: number }>(
        `/api/admin/ratings?${params}`
      );
      setRows(data.rides);
      setStats(data.driverStats);
      setPages(data.pages);
      setTotal(data.total);
      setPage(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [driverFilter]);

  useEffect(() => { load(); }, [load]);

  const avgAll = stats.length
    ? (stats.reduce((s, d) => s + d.averageRating * d.totalRatings, 0) /
       stats.reduce((s, d) => s + d.totalRatings, 0))
    : 0;

  return (
    <div>
      {/* Summary strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10, marginBottom: 16 }}>
        {[
          { label: 'Total ratings', value: String(total) },
          { label: 'Drivers rated', value: String(stats.length) },
          { label: 'Overall avg rating', value: total ? `${avgAll.toFixed(1)} ★` : '—' },
        ].map(t => (
          <Card key={t.label}>
            <div style={{ color: colors.muted, fontSize: 12 }}>{t.label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: colors.primary }}>{t.value}</div>
          </Card>
        ))}
      </div>

      {/* Section tabs */}
      <Card style={{ marginBottom: 16 }}>
        <RoleTabs
          value={section}
          onChange={v => setSection(v as typeof section)}
          options={[
            { label: 'Driver leaderboard', value: 'drivers' },
            { label: 'All reviews', value: 'reviews' },
          ]}
        />
      </Card>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}

      {section === 'drivers' && (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
              <thead>
                <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                  <Th>Driver</Th>
                  <Th>Avg rating</Th>
                  <Th>Total reviews</Th>
                  <Th>5★</Th>
                  <Th>4★</Th>
                  <Th>3★</Th>
                  <Th>2★</Th>
                  <Th>1★</Th>
                </tr>
              </thead>
              <tbody>
                {stats.map(d => (
                  <tr key={d.driverId} style={{ borderTop: `1px solid ${colors.border}` }}>
                    <Td>
                      <div style={{ fontWeight: 600 }}>{d.name}</div>
                      <div style={{ color: colors.muted, fontSize: 12 }}>{d.phone}</div>
                    </Td>
                    <Td>
                      <span style={{ fontWeight: 800, fontSize: 16,
                        color: d.averageRating >= 4 ? colors.ok : d.averageRating >= 3 ? colors.warn : colors.danger }}>
                        {d.averageRating.toFixed(1)}
                      </span>
                      <span style={{ marginLeft: 4, color: '#f59e0b' }}>★</span>
                    </Td>
                    <Td>{d.totalRatings}</Td>
                    {[5, 4, 3, 2, 1].map(n => (
                      <Td key={n} style={{ color: colors.muted }}>{d.breakdown[n] ?? 0}</Td>
                    ))}
                  </tr>
                ))}
                {stats.length === 0 && !loading && (
                  <tr>
                    <Td colSpan={8} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                      No ratings yet.
                    </Td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {section === 'reviews' && (
        <>
          <Card style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1 }}>
                <Input
                  placeholder="Filter by Driver ID…"
                  value={driverFilter}
                  onChange={e => setDriverFilter(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && load(1)}
                />
              </div>
              <Button onClick={() => load(1)}>Filter</Button>
            </div>
          </Card>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
                    <Th>Date rated</Th>
                    <Th>Driver</Th>
                    <Th>Passenger</Th>
                    <Th>Stars</Th>
                    <Th>Comment</Th>
                    <Th>Fare</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                      <Td>{r.ratedAt ? new Date(r.ratedAt).toLocaleString() : '—'}</Td>
                      <Td>
                        <div style={{ fontWeight: 600 }}>{r.driver.name}</div>
                        <div style={{ color: colors.muted, fontSize: 11 }}>{r.driver.phone}</div>
                      </Td>
                      <Td>{r.passenger.name}</Td>
                      <Td><Stars value={r.rating} /></Td>
                      <Td style={{ maxWidth: 260, color: r.comment ? undefined : colors.muted }}>
                        {r.comment || '—'}
                      </Td>
                      <Td>₱{(r.fare ?? 0).toFixed(0)}</Td>
                    </tr>
                  ))}
                  {rows.length === 0 && !loading && (
                    <tr>
                      <Td colSpan={6} style={{ color: colors.muted, textAlign: 'center', padding: 24 }}>
                        No reviews found.
                      </Td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
          {pages > 1 && (
            <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'center' }}>
              <Button variant="ghost" onClick={() => load(page - 1)} disabled={page <= 1}>← Prev</Button>
              <span style={{ alignSelf: 'center', color: colors.muted, fontSize: 13 }}>Page {page} of {pages}</span>
              <Button variant="ghost" onClick={() => load(page + 1)} disabled={page >= pages}>Next →</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th style={{ padding: '12px 14px', fontSize: 12, color: colors.muted, fontWeight: 700 }}>{children}</th>;
}

function Td({
  children,
  colSpan,
  style
}: {
  children: React.ReactNode;
  colSpan?: number;
  style?: React.CSSProperties;
}) {
  return (
    <td colSpan={colSpan} style={{ padding: '12px 14px', ...style }}>
      {children}
    </td>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  );
}

// ── Analytics Section ────────────────────────────────────────────────────────
type AnalyticsSummary = {
  totalDriverHours: number;
  activeDriverCount: number;
  onlineDriversNow: number;
  totalBookings: number;
  totalCompleted: number;
  overallCompletionRate: number;
  totalRevenue: number;
  peakHour: string;
};

type AnalyticsDriverStat = {
  id: string;
  name: string;
  phone: string;
  plateNumber: string;
  tricycleNumber: string;
  status: string;
  isOnline: boolean;
  onlineSeconds: number;
  onlineHours: number;
  totalRides: number;
  completedRides: number;
  cancelledRides: number;
  completionRate: number;
  totalEarnings: number;
  rating: number | null;
};

type PassengerStat = {
  id: string;
  name: string;
  phone: string;
  homeBarangay: string;
  totalRequested: number;
  completedRides: number;
  cancelledRides: number;
  totalSpent: number;
};

type HourlyDistribution = {
  hour: number;
  label: string;
  count: number;
};

type AnalyticsResponse = {
  period: string;
  summary: AnalyticsSummary;
  drivers: AnalyticsDriverStat[];
  passengers: PassengerStat[];
  hourlyDistribution: HourlyDistribution[];
};

function Analytics() {
  const [period, setPeriod] = useState<'today' | '7d' | '30d' | 'all'>('today');
  const [subTab, setSubTab] = useState<'drivers' | 'passengers' | 'hours'>('drivers');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setLoading(true);
    setData(null);
    async function refresh() {
      try {
        const res = await adminFetch<AnalyticsResponse>(`/api/admin/analytics?period=${period}`, {
          signal: controller.signal, cache: 'no-store'
        });
        if (controller.signal.aborted) return;
        setData(res);
        setError('');
      } catch (err) {
        if (controller.signal.aborted) return;
        setData(null);
        setError(err instanceof Error ? err.message : 'Failed to load analytics');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(refresh, 10000);
        }
      }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [period]);

  const periods = [
    { label: 'Today', value: 'today' },
    { label: 'Last 7 Days', value: '7d' },
    { label: 'Last 30 Days', value: '30d' },
    { label: 'All Time', value: 'all' },
  ];

  const maxHourCount = Math.max(1, ...(data?.hourlyDistribution?.map((h) => h.count) || [1]));

  const filteredDrivers = (data?.drivers || []).filter((d) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return (
      d.name.toLowerCase().includes(q) ||
      d.phone.includes(q) ||
      d.tricycleNumber.toLowerCase().includes(q) ||
      d.plateNumber.toLowerCase().includes(q)
    );
  });

  const filteredPassengers = (data?.passengers || []).filter((p) => {
    if (!search) return true;
    const q = search.toLowerCase();
    return p.name.toLowerCase().includes(q) || p.phone.includes(q) || p.homeBarangay.toLowerCase().includes(q);
  });

  return (
    <div>
      {/* Top Header & Period Filter Controls */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 18,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 18 }}>Activity & Performance Analytics</h2>
          <p style={{ margin: '3px 0 0', color: colors.muted, fontSize: 13 }}>
            Monitor driver online hours, ride metrics, and passenger demand. Refreshes every 10 seconds; online status expires when driver heartbeats stop.
          </p>
        </div>

        {/* Period Selector Pills */}
        <div style={{ display: 'flex', background: colors.border, borderRadius: 8, padding: 3, gap: 4 }}>
          {periods.map((p) => {
            const active = period === p.value;
            return (
              <button
                key={p.value}
                onClick={() => setPeriod(p.value as typeof period)}
                style={{
                  padding: '6px 14px',
                  borderRadius: 6,
                  border: 'none',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  background: active ? colors.card : 'transparent',
                  color: active ? colors.primary : colors.muted,
                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && <Card style={{ color: colors.danger, marginBottom: 16 }}>{error}</Card>}

      {/* Summary KPI Cards */}
      {data && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 14,
            marginBottom: 20,
          }}
        >
          <Card>
            <div style={{ fontSize: 12, color: colors.muted, fontWeight: 600 }}>Driver Online Hours</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: colors.primary, marginTop: 4 }}>
              {data.summary.totalDriverHours.toLocaleString()} <span style={{ fontSize: 14, fontWeight: 500 }}>hrs</span>
            </div>
            <div style={{ fontSize: 11, color: colors.muted, marginTop: 4 }}>
              Across {data.summary.activeDriverCount} active drivers
            </div>
          </Card>

          <Card>
            <div style={{ fontSize: 12, color: colors.muted, fontWeight: 600 }}>Online Right Now</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: colors.ok, marginTop: 4 }}>
              {data.summary.onlineDriversNow} <span style={{ fontSize: 14, fontWeight: 500 }}>drivers</span>
            </div>
            <div style={{ fontSize: 11, color: colors.muted, marginTop: 4 }}>
              Ready for dispatch on map
            </div>
          </Card>

          <Card>
            <div style={{ fontSize: 12, color: colors.muted, fontWeight: 600 }}>Completed Rides</div>
            <div style={{ fontSize: 24, fontWeight: 700, color: '#0f172a', marginTop: 4 }}>
              {data.summary.totalCompleted} <span style={{ fontSize: 14, fontWeight: 500, color: colors.muted }}>/ {data.summary.totalBookings}</span>
            </div>
            <div style={{ fontSize: 11, color: colors.ok, marginTop: 4 }}>
              {data.summary.overallCompletionRate}% completion rate
            </div>
          </Card>

          <Card>
            <div style={{ fontSize: 12, color: colors.muted, fontWeight: 600 }}>Peak Demand Hour</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: colors.warn, marginTop: 6 }}>
              {data.summary.peakHour}
            </div>
            <div style={{ fontSize: 11, color: colors.muted, marginTop: 4 }}>
              ₱{data.summary.totalRevenue.toLocaleString()} total fare volume
            </div>
          </Card>
        </div>
      )}

      {/* Sub Tabs: Drivers vs Passengers vs Peak Hours */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 16 }}>
        <Button
          variant={subTab === 'drivers' ? 'primary' : 'ghost'}
          onClick={() => setSubTab('drivers')}
        >
          Drivers & Online Hours ({filteredDrivers.length})
        </Button>
        <Button
          variant={subTab === 'passengers' ? 'primary' : 'ghost'}
          onClick={() => setSubTab('passengers')}
        >
          Passenger Activity ({filteredPassengers.length})
        </Button>
        <Button
          variant={subTab === 'hours' ? 'primary' : 'ghost'}
          onClick={() => setSubTab('hours')}
        >
          Peak Hours Demand Chart
        </Button>
      </div>

      {loading && <Card style={{ textAlign: 'center', padding: 36, color: colors.muted }}>Loading analytics…</Card>}

      {/* ── Driver Online Hours & Performance Table ────────────────────────── */}
      {!loading && subTab === 'drivers' && (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: 14, borderBottom: `1px solid ${colors.border}`, display: 'flex', gap: 12 }}>
            <Input
              placeholder="Search driver by name, phone, tricycle #, or plate…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ maxWidth: 400 }}
            />
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
              <thead>
                <tr style={{ background: colors.bg, borderBottom: `1px solid ${colors.border}` }}>
                  <Th>Driver</Th>
                  <Th>Vehicle / Tricycle</Th>
                  <Th>Status</Th>
                  <Th>Hours Online</Th>
                  <Th>Rides Completed</Th>
                  <Th>Completion Rate</Th>
                  <Th>Rating</Th>
                  <Th>Earnings</Th>
                </tr>
              </thead>
              <tbody>
                {filteredDrivers.length === 0 ? (
                  <tr>
                    <Td colSpan={8} style={{ textAlign: 'center', color: colors.muted, padding: 30 }}>
                      No driver activity found for this period.
                    </Td>
                  </tr>
                ) : (
                  filteredDrivers.map((d) => (
                    <tr key={d.id} style={{ borderBottom: `1px solid ${colors.border}` }}>
                      <Td>
                        <div style={{ fontWeight: 600 }}>{d.name}</div>
                        <div style={{ fontSize: 11, color: colors.muted }}>{d.phone}</div>
                      </Td>
                      <Td>
                        <div style={{ fontWeight: 500 }}>
                          {d.tricycleNumber ? `Trike #${d.tricycleNumber}` : d.plateNumber || '—'}
                        </div>
                        {d.plateNumber && d.tricycleNumber ? (
                          <div style={{ fontSize: 11, color: colors.muted }}>Plate: {d.plateNumber}</div>
                        ) : null}
                      </Td>
                      <Td>
                        {d.isOnline ? (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '3px 8px',
                              borderRadius: 12,
                              background: '#dcfce7',
                              color: '#15803d',
                              fontWeight: 600,
                              fontSize: 11,
                            }}
                          >
                            <span
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: '50%',
                                background: '#16a34a',
                              }}
                            />
                            Online Now
                          </span>
                        ) : (
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: 12,
                              background: '#f1f5f9',
                              color: colors.muted,
                              fontSize: 11,
                              fontWeight: 500,
                            }}
                          >
                            Offline
                          </span>
                        )}
                      </Td>
                      <Td>
                        <span style={{ fontWeight: 700, color: d.onlineHours > 0 ? colors.primary : colors.muted }}>
                          {d.onlineHours} hrs
                        </span>
                      </Td>
                      <Td>
                        <span style={{ fontWeight: 600 }}>{d.completedRides}</span>
                        <span style={{ color: colors.muted, fontSize: 11 }}> / {d.totalRides}</span>
                      </Td>
                      <Td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <div
                            style={{
                              width: 50,
                              height: 6,
                              borderRadius: 3,
                              background: colors.border,
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${Math.min(100, d.completionRate)}%`,
                                height: '100%',
                                background: d.completionRate >= 80 ? colors.ok : colors.warn,
                              }}
                            />
                          </div>
                          <span style={{ fontSize: 12, fontWeight: 600 }}>{d.completionRate}%</span>
                        </div>
                      </Td>
                      <Td>
                        {d.rating ? (
                          <span style={{ fontWeight: 600, color: colors.warn }}>★ {d.rating}</span>
                        ) : (
                          <span style={{ color: colors.muted }}>—</span>
                        )}
                      </Td>
                      <Td>
                        <span style={{ fontWeight: 600 }}>₱{d.totalEarnings.toLocaleString()}</span>
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ── Passenger Activity Table ────────────────────────────────────────── */}
      {!loading && subTab === 'passengers' && (
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: 14, borderBottom: `1px solid ${colors.border}`, display: 'flex', gap: 12 }}>
            <Input
              placeholder="Search passenger by name, phone, or barangay…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ maxWidth: 400 }}
            />
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
              <thead>
                <tr style={{ background: colors.bg, borderBottom: `1px solid ${colors.border}` }}>
                  <Th>Passenger</Th>
                  <Th>Barangay</Th>
                  <Th>Total Requested</Th>
                  <Th>Completed</Th>
                  <Th>Cancelled</Th>
                  <Th>Total Spend</Th>
                </tr>
              </thead>
              <tbody>
                {filteredPassengers.length === 0 ? (
                  <tr>
                    <Td colSpan={6} style={{ textAlign: 'center', color: colors.muted, padding: 30 }}>
                      No passenger ride activity in this period.
                    </Td>
                  </tr>
                ) : (
                  filteredPassengers.map((p) => (
                    <tr key={p.id} style={{ borderBottom: `1px solid ${colors.border}` }}>
                      <Td>
                        <div style={{ fontWeight: 600 }}>{p.name}</div>
                        <div style={{ fontSize: 11, color: colors.muted }}>{p.phone}</div>
                      </Td>
                      <Td>{p.homeBarangay || '—'}</Td>
                      <Td style={{ fontWeight: 600 }}>{p.totalRequested}</Td>
                      <Td>
                        <span style={{ color: colors.ok, fontWeight: 600 }}>{p.completedRides}</span>
                      </Td>
                      <Td>
                        <span style={{ color: p.cancelledRides > 0 ? colors.danger : colors.muted, fontWeight: 500 }}>
                          {p.cancelledRides}
                        </span>
                      </Td>
                      <Td style={{ fontWeight: 700, color: colors.primary }}>
                        ₱{p.totalSpent.toLocaleString()}
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ── Peak Hours Demand Heatmap / Bar Chart ─────────────────────────── */}
      {!loading && subTab === 'hours' && (
        <Card>
          <div style={{ marginBottom: 16 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>24-Hour Ride Demand (Kidapawan City Time)</h3>
            <p style={{ margin: '3px 0 0', color: colors.muted, fontSize: 12 }}>
              Identify commute surges to ensure enough tricycle drivers are online during peak hours.
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-end',
              gap: 8,
              height: 200,
              paddingBottom: 24,
              borderBottom: `1px solid ${colors.border}`,
              overflowX: 'auto',
            }}
          >
            {(data?.hourlyDistribution || []).map((h) => {
              const heightPercent = maxHourCount > 0 ? Math.round((h.count / maxHourCount) * 100) : 0;
              const isPeak = h.count === maxHourCount && h.count > 0;

              return (
                <div
                  key={h.hour}
                  style={{
                    flex: '1 0 32px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    height: '100%',
                    justifyContent: 'flex-end',
                  }}
                >
                  <div style={{ fontSize: 10, fontWeight: 700, color: isPeak ? colors.warn : colors.muted, marginBottom: 4 }}>
                    {h.count > 0 ? h.count : ''}
                  </div>
                  <div
                    title={`${h.label}: ${h.count} rides`}
                    style={{
                      width: '80%',
                      height: `${Math.max(4, heightPercent)}%`,
                      borderRadius: '4px 4px 0 0',
                      background: isPeak ? colors.warn : colors.primary,
                      transition: 'height 0.3s ease',
                    }}
                  />
                  <div
                    style={{
                      fontSize: 10,
                      color: colors.muted,
                      marginTop: 6,
                      whiteSpace: 'nowrap',
                      transform: 'rotate(-45deg)',
                      transformOrigin: 'top left',
                    }}
                  >
                    {h.label}
                  </div>
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 24, fontSize: 12, color: colors.muted, display: 'flex', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 12, height: 12, borderRadius: 2, background: colors.primary }} />
              Regular Volume
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <div style={{ width: 12, height: 12, borderRadius: 2, background: colors.warn }} />
              Peak Hour Surge
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

// ── Pricing Section ──────────────────────────────────────────────────────────
// Edits the tricycle fare rules (lib/fare.ts). The mobile apps read them from
// GET /api/fare, so a save here changes the suggested fare in the apps.

type FuelBracket = { minFuelPrice: number; baseFare: number; succeedingKmRate: number };
type FareSettings = {
  activeFuelPrice: number | null; // null = standard rate (first bracket)
  baseDistanceMeters: number;
  roundUpSucceedingKm: boolean;
  fuelBrackets: FuelBracket[];
  updatedAt: string | null;
};
type FareQuote = { perPassengerFare: number; billableExtraKm: number; baseFare: number; succeedingKmRate: number };

const PREVIEW_DISTANCES_METERS = [700, 1000, 2400, 5000];

function Pricing() {
  const [settings, setSettings] = useState<FareSettings | null>(null);
  const [preview, setPreview] = useState<{ meters: number; quote: FareQuote }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadPreview = useCallback(async () => {
    const rows = await Promise.all(
      PREVIEW_DISTANCES_METERS.map(async (meters) => {
        const data = await adminFetch<{ quote: FareQuote }>(`/api/fare?distanceMeters=${meters}`);
        return { meters, quote: data.quote };
      })
    );
    setPreview(rows);
  }, []);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await adminFetch<{ settings: FareSettings }>('/api/admin/settings/fare');
      setSettings(data.settings);
      await loadPreview();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load');
    }
  }, [loadPreview]);

  useEffect(() => {
    load();
  }, [load]);

  function updateBracket(index: number, field: keyof FuelBracket, value: number) {
    if (!settings) return;
    const fuelBrackets = settings.fuelBrackets.map((b, i) => (i === index ? { ...b, [field]: value } : b));
    setSettings({ ...settings, fuelBrackets });
  }

  function addBracket() {
    if (!settings) return;
    const last = settings.fuelBrackets[settings.fuelBrackets.length - 1];
    const next = last
      ? { minFuelPrice: last.minFuelPrice + 10, baseFare: last.baseFare + 1, succeedingKmRate: last.succeedingKmRate }
      : { minFuelPrice: 0, baseFare: 15, succeedingKmRate: 2 };
    setSettings({ ...settings, fuelBrackets: [...settings.fuelBrackets, next] });
  }

  function removeBracket(index: number) {
    if (!settings) return;
    setSettings({ ...settings, fuelBrackets: settings.fuelBrackets.filter((_, i) => i !== index) });
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const { updatedAt, ...body } = settings;
      const data = await adminFetch<{ settings: FareSettings }>('/api/admin/settings/fare', {
        method: 'PUT',
        body: JSON.stringify(body)
      });
      setSettings(data.settings);
      await loadPreview();
      setMessage('Saved. The apps will use the new fares right away.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  if (!settings) {
    return <Card>{error ? <span style={{ color: colors.danger }}>{error}</span> : 'Loading…'}</Card>;
  }

  const numberInput = (value: number, onChange: (v: number) => void, step = '0.01') => (
    <Input type="number" step={step} min="0" value={value} onChange={(e) => onChange(Number(e.target.value))} />
  );

  return (
    <div>
      <Card style={{ marginBottom: 16 }}>
        <strong>Tricycle fares (Kidapawan City Ordinance No. 1347 s. 2022)</strong>
        <p style={{ margin: '4px 0 0', color: colors.muted, fontSize: 13 }}>
          Fare per passenger = base fare (first {settings.baseDistanceMeters / 1000} km) + extra km × succeeding km rate.
          The fuel bracket is picked by the active fuel price. Passengers see this as a suggested fare and can still
          offer a different amount.
        </p>
        {settings.updatedAt && (
          <p style={{ margin: '6px 0 0', color: colors.muted, fontSize: 12 }}>
            Last saved: {new Date(settings.updatedAt).toLocaleString()}
          </p>
        )}
      </Card>

      {error && <Card style={{ color: colors.danger, marginBottom: 12 }}>{error}</Card>}
      {message && <Card style={{ color: colors.ok, marginBottom: 12 }}>{message}</Card>}

      <Card style={{ marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <Field label="Active fuel price (₱ per liter) — optional">
            <Input
              type="number"
              step="0.01"
              min="0"
              placeholder="Not set — standard rate"
              value={settings.activeFuelPrice ?? ''}
              onChange={(e) =>
                setSettings({ ...settings, activeFuelPrice: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
            <div style={{ fontSize: 12, color: colors.muted, marginTop: 4 }}>
              Leave empty to use the standard rate (the first bracket below).
            </div>
          </Field>
          <Field label="Base fare covers (meters)">
            {numberInput(settings.baseDistanceMeters, (v) => setSettings({ ...settings, baseDistanceMeters: v }), '1')}
          </Field>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input
            type="checkbox"
            checked={settings.roundUpSucceedingKm}
            onChange={(e) => setSettings({ ...settings, roundUpSucceedingKm: e.target.checked })}
          />
          Round extra distance up to whole km (standard taripa)
        </label>
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
              <Th>Fuel price from (₱/L)</Th>
              <Th>Base fare (₱)</Th>
              <Th>Each extra km (₱)</Th>
              <Th> </Th>
            </tr>
          </thead>
          <tbody>
            {settings.fuelBrackets.map((b, i) => (
              <tr key={i} style={{ borderTop: `1px solid ${colors.border}` }}>
                <Td>{numberInput(b.minFuelPrice, (v) => updateBracket(i, 'minFuelPrice', v))}</Td>
                <Td>{numberInput(b.baseFare, (v) => updateBracket(i, 'baseFare', v))}</Td>
                <Td>{numberInput(b.succeedingKmRate, (v) => updateBracket(i, 'succeedingKmRate', v))}</Td>
                <Td>
                  <Button variant="ghost" onClick={() => removeBracket(i)} disabled={settings.fuelBrackets.length <= 1}>
                    Remove
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ padding: 12, display: 'flex', gap: 8, justifyContent: 'space-between' }}>
          <Button variant="ghost" onClick={addBracket}>+ Add bracket</Button>
          <Button onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save fares'}</Button>
        </div>
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 14px', fontWeight: 600 }}>Preview (saved settings, 1 passenger)</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <thead>
            <tr style={{ background: '#f8fafc', textAlign: 'left' }}>
              <Th>Distance</Th>
              <Th>Calculation</Th>
              <Th>Fare</Th>
            </tr>
          </thead>
          <tbody>
            {preview.map(({ meters, quote }) => (
              <tr key={meters} style={{ borderTop: `1px solid ${colors.border}` }}>
                <Td>{(meters / 1000).toFixed(1)} km</Td>
                <Td style={{ color: colors.muted }}>
                  {peso(quote.baseFare)} + {quote.billableExtraKm} km × {peso(quote.succeedingKmRate)}
                </Td>
                <Td><strong>{peso(quote.perPassengerFare)}</strong></Td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
