import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { meters } from './routing';

export const LANDMARK_CATEGORIES = [
  'commercial',
  'school',
  'hospital',
  'terminal',
  'church',
  'government',
  'residential',
  'other',
] as const;

export const landmarkSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(100),
  barangay: z.string().trim().max(80).optional().default(''),
  category: z.enum(LANDMARK_CATEGORIES).optional().default('other'),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  radiusMeters: z.number().finite().min(5).max(500).default(30),
});

export type Landmark = z.infer<typeof landmarkSchema>;

const landmarkFileSchema = z.object({
  landmarks: z.array(landmarkSchema).max(2000).default([]),
});

export function landmarksPath() {
  return process.env.LANDMARKS_PATH || path.join(process.cwd(), 'data/routing/landmarks.json');
}

let cachedAt = 0;
let cachedLandmarks: Landmark[] | null = null;

export async function readLandmarks(force = false): Promise<Landmark[]> {
  if (!force && cachedLandmarks && Date.now() - cachedAt < 1000) return cachedLandmarks;
  try {
    const raw = await readFile(/* turbopackIgnore: true */ landmarksPath(), 'utf8');
    const parsed = landmarkFileSchema.parse(JSON.parse(raw));
    cachedLandmarks = parsed.landmarks;
    cachedAt = Date.now();
    return cachedLandmarks;
  } catch (error: any) {
    if (error?.code === 'ENOENT') {
      cachedLandmarks = [];
      cachedAt = Date.now();
      return [];
    }
    throw error;
  }
}

export async function saveLandmarks(landmarks: Landmark[]): Promise<Landmark[]> {
  const validated = landmarkFileSchema.parse({ landmarks }).landmarks;
  const filename = landmarksPath();
  await mkdir(path.dirname(filename), { recursive: true });
  const temp = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, JSON.stringify({ landmarks: validated }, null, 2), { mode: 0o600 });
    await rename(temp, filename);
    cachedLandmarks = validated;
    cachedAt = Date.now();
    return validated;
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export async function findNearestLandmark(point: { lat: number; lng: number }): Promise<{ landmark: Landmark; distanceMeters: number } | null> {
  const landmarks = await readLandmarks();
  let best: { landmark: Landmark; distanceMeters: number } | null = null;
  for (const landmark of landmarks) {
    const d = meters(point, { lat: landmark.lat, lng: landmark.lng });
    if (d <= landmark.radiusMeters && (!best || d < best.distanceMeters)) {
      best = { landmark, distanceMeters: d };
    }
  }
  return best;
}

export function formatLandmarkLabel(landmark: Landmark): string {
  return landmark.barangay ? `${landmark.name}, ${landmark.barangay}` : landmark.name;
}

export async function applyLandmarkToLocation<T extends { label?: string; name?: string; address: string; lat: number; lng: number }>(loc: T): Promise<T> {
  try {
    const match = await findNearestLandmark(loc);
    if (!match) return loc;
    const label = formatLandmarkLabel(match.landmark);
    return {
      ...loc,
      label,
      name: match.landmark.name,
      address: label,
    };
  } catch {
    return loc;
  }
}
