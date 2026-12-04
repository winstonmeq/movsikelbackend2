'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getToken } from '../admin/lib/adminClient';
import { Button } from '../admin/lib/ui';
import LandmarkManager from '../admin/components/LandmarkManager';

export default function LandmarksPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);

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
        <Button variant="ghost" onClick={() => router.push('/admin')}>← Back to Admin</Button>
        <Button variant="ghost" onClick={() => router.push('/roadnetwork')}>Road Network Editor</Button>
      </div>
      <LandmarkManager />
    </div>
  );
}
