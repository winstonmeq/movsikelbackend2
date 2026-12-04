'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getToken } from '../admin/lib/adminClient';
import { Button } from '../admin/lib/ui';
import RoadNetworkEditor from '../admin/components/RoadNetworkEditor';

export default function RoadNetworkPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace('/admin/login');
      return;
    }
    setReady(true);
  }, [router]);

  if (!ready) return null;

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto', padding: '20px 16px' }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <Button
          variant="ghost"
          onClick={() => {
            if (dirty && !window.confirm('Discard unapplied road changes?')) return;
            router.push('/admin');
          }}
        >
          ← Back to Admin
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            if (dirty && !window.confirm('Discard unapplied road changes?')) return;
            router.push('/landmarks');
          }}
        >
          Landmark Manager
        </Button>
      </div>
      <RoadNetworkEditor onDirtyChange={setDirty} />
    </div>
  );
}
