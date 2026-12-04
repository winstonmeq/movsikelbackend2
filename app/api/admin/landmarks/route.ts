import { NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import { withAdmin } from '@/lib/admin';
import { ok, fail } from '@/lib/http';
import { landmarkSchema, readLandmarks, saveLandmarks } from '@/lib/landmarks';

export const runtime = 'nodejs';

const createSchema = landmarkSchema.omit({ id: true });

export async function GET(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const landmarks = await readLandmarks(true);
      return ok({ landmarks });
    } catch (error) {
      console.error('[landmarks:GET]', error);
      return fail('Failed to load landmarks.', 503);
    }
  });
}

export async function POST(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const parsed = createSchema.safeParse(await req.json());
      if (!parsed.success) return fail('Invalid landmark data.', 400);
      const landmarks = await readLandmarks(true);
      const landmark = { id: randomUUID(), ...parsed.data };
      const saved = await saveLandmarks([...landmarks, landmark]);
      return ok({ landmark, landmarks: saved }, 201);
    } catch (error) {
      console.error('[landmarks:POST]', error);
      return fail('Failed to save landmark.', 503);
    }
  });
}

export async function PUT(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const parsed = landmarkSchema.safeParse(await req.json());
      if (!parsed.success) return fail('Invalid landmark data.', 400);
      const landmarks = await readLandmarks(true);
      const exists = landmarks.some(l => l.id === parsed.data.id);
      if (!exists) return fail('Landmark not found.', 404);
      const saved = await saveLandmarks(landmarks.map(l => (l.id === parsed.data.id ? parsed.data : l)));
      return ok({ landmark: parsed.data, landmarks: saved });
    } catch (error) {
      console.error('[landmarks:PUT]', error);
      return fail('Failed to update landmark.', 503);
    }
  });
}

export async function DELETE(req: NextRequest) {
  return withAdmin(req, async () => {
    try {
      const id = req.nextUrl.searchParams.get('id');
      if (!id) return fail('Landmark id is required.', 400);
      const landmarks = await readLandmarks(true);
      const next = landmarks.filter(l => l.id !== id);
      if (next.length === landmarks.length) return fail('Landmark not found.', 404);
      const saved = await saveLandmarks(next);
      return ok({ landmarks: saved });
    } catch (error) {
      console.error('[landmarks:DELETE]', error);
      return fail('Failed to delete landmark.', 503);
    }
  });
}
