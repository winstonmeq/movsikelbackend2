import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { mkdtemp, unlink, rmdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { signToken } from '../lib/auth';
import { connectDb } from '../lib/db';
import { User } from '../models/User';
import { GET, PUT, POST } from '../app/api/admin/roads/route';

const modulePath = process.env.MEMORY_SERVER_MODULE;
if (!modulePath) throw new Error('Set MEMORY_SERVER_MODULE to mongodb-memory-server/index.js');
const { MongoMemoryServer } = await import(pathToFileURL(modulePath).href);
const server = await MongoMemoryServer.create();
const dir = await mkdtemp(path.join(os.tmpdir(), 'movsikel-road-api-'));
process.env.MONGODB_URI = server.getUri();
process.env.JWT_SECRET = 'isolated-road-editor-test-secret';
process.env.ROAD_EDITS_PATH = path.join(dir, 'edits.json');
const call = (method: string, token = '', body?: unknown, query = '') => {
  const req = new NextRequest('http://localhost/api/admin/roads' + query, { method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    ...(method !== 'GET' ? { body: JSON.stringify(body) } : {}),
  });
  return ({ GET, PUT, POST } as any)[method](req) as Promise<Response>;
};
try {
  for (const method of ['GET','PUT','POST']) assert.equal((await call(method, '', {})).status, 401);
  await connectDb();
  const admin = await User.create({ name: 'Admin', phone: 'admin-road-test', role: 'admin' });
  const passenger = await User.create({ name: 'Passenger', phone: 'passenger-road-test', role: 'passenger' });
  const token = (user: any) => signToken({ sub: String(user._id), role: user.role, name: user.name, phone: user.phone });
  const adminToken = await token(admin), passengerToken = await token(passenger);
  for (const method of ['GET','PUT','POST']) assert.equal((await call(method, passengerToken, {})).status, 403);
  const response = await call('GET', adminToken); assert.equal(response.status, 200);
  const { data } = await response.json();
  const viewResponse = await call('GET', adminToken, undefined, '?bbox=6.99,125.07,7.02,125.11');
  assert.equal(viewResponse.status, 200);
  const view = (await viewResponse.json()).data;
  assert.ok(view.edges.length > 0 && view.edges.length <= 10000);
  assert.equal((await call('GET', adminToken, undefined, '?bbox=nan,1,2,3')).status, 400);
  assert.equal((await call('PUT', adminToken, { ...data.edits, roads: [{ from: 0 }] })).status, 400);
  const saved = await call('PUT', adminToken, data.edits); assert.equal(saved.status, 200);
  assert.equal((await saved.json()).data.edits.revision, 1);
  assert.equal((await call('PUT', adminToken, data.edits)).status, 409);
  assert.equal((await call('POST', adminToken, { edits: data.edits, origin: { lat: 20, lng: 125 }, destination: { lat: 7, lng: 125 } })).status, 422);
  await User.updateOne({ _id: admin._id }, { status: 'suspended' });
  for (const method of ['GET','PUT','POST']) assert.equal((await call(method, adminToken, data.edits)).status, 403);
  console.log('PASS: editor API admin-only access, suspended users, viewport limits, validation, revisions and preview coverage');
} finally {
  await mongoose.disconnect(); await server.stop();
  for (const name of ['edits.json','edits.json.previous.json','edits.json.lock']) await unlink(path.join(dir, name)).catch(() => {});
  await rmdir(dir);
}

