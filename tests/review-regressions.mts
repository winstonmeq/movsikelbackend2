import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';
import { connectDb } from '../lib/db';
import { signToken } from '../lib/auth';
import { authorizeRide, verifyAuthToken } from '../lib/wsAuthorization';
import { User } from '../models/User';
import { Ride } from '../models/Ride';
import { DriverWallet } from '../models/DriverWallet';
import { WalletTransaction } from '../models/WalletTransaction';
import redis from '../lib/redis';
import { POST as status } from '../app/api/driver/rides/[rideId]/status/route';
import { POST as accept } from '../app/api/driver/rides/[rideId]/accept/route';
import { POST as cancel } from '../app/api/rides/[rideId]/cancel/route';

import { recordDriverPresence } from '../lib/driverPresence';
import { DriverSession } from '../models/DriverSession';
import { isDriverOnline } from '../lib/account';
import { GET as analytics } from '../app/api/admin/analytics/route';

// Install mongodb-memory-server in an isolated directory and set this path to
// its index.js. No deployed database or Redis instance is used by these tests.
const modulePath = process.env.MEMORY_SERVER_MODULE;
if (!modulePath) throw new Error('Set MEMORY_SERVER_MODULE to mongodb-memory-server/index.js');
const { MongoMemoryReplSet } = await import(pathToFileURL(modulePath).href);
const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
process.env.MONGODB_URI = repl.getUri();
process.env.JWT_SECRET = 'isolated-regression-test-secret';
process.env.ALLOW_OPEN_RIDE_ACCEPT = 'false';
delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
redis.publish = async () => 0;
redis.eval = async () => 0;
try {
  await connectDb();
  await Promise.all([User.init(), Ride.init(), DriverWallet.init(), WalletTransaction.init(), DriverSession.init()]);
  const passenger = await User.create({ name: 'Passenger', phone: 'p', role: 'passenger' });
  const referrer = await User.create({ name: 'Referrer', phone: 'r', role: 'driver' });
  const driver = await User.create({ name: 'Driver', phone: 'd', role: 'driver', online: true,
    referredBy: referrer._id, currentLocation: { type: 'Point', coordinates: [125, 7] } });
  const outsider = await User.create({ name: 'Outsider', phone: 'o', role: 'passenger' });
  const token = async (u: any) => signToken({ sub: String(u._id), role: u.role, name: u.name, phone: u.phone });
  const driverToken = await token(driver);
  const passengerToken = await token(passenger);
  const location = { address: 'Test', lat: 7, lng: 125 };
  const makeRide = (extra = {}) => Ride.create({ passengerId: passenger._id, driverId: driver._id,
    pickup: location, destination: location, status: 'in_progress', rideType: 'book', fareEstimate: 20, ...extra });
  const call = (handler: any, id: any, auth: string, body = {}) => handler(new NextRequest('http://localhost/api/test', {
    method: 'POST', headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' }, body: JSON.stringify(body)
  }), { params: Promise.resolve({ rideId: String(id) }) });
  const ride = await makeRide();
  await assert.rejects(verifyAuthToken(''));
  await assert.rejects(authorizeRide(await token(outsider), String(ride._id)));
  await authorizeRide(passengerToken, String(ride._id));
  await authorizeRide(driverToken, String(ride._id));
  await User.updateOne({ _id: passenger._id }, { status: 'suspended' });
  await assert.rejects(authorizeRide(passengerToken, String(ride._id)));
  await User.updateOne({ _id: passenger._id }, { status: 'active' });
  console.log('PASS: websocket authentication, membership, and account status');

  await DriverWallet.create({ driverId: driver._id, balance: 20 });
  const originalCreate = WalletTransaction.create;
  (WalletTransaction as any).create = async (...args: any[]) => {
    if (args[0][0].type === 'referral_bonus') throw new Error('Injected referral ledger failure');
    return (originalCreate as any).apply(WalletTransaction, args);
  };
  try {
    assert.equal((await call(status, ride._id, driverToken, { status: 'completed' })).status, 400);
  } finally { WalletTransaction.create = originalCreate; }
  assert.equal((await Ride.findById(ride._id))!.status, 'in_progress');
  assert.equal((await DriverWallet.findOne({ driverId: driver._id }))!.balance, 20);
  assert.equal((await User.findById(driver._id))!.referralBonusPaid, false);
  assert.equal(await WalletTransaction.countDocuments(), 0);
  const completions = await Promise.all([call(status, ride._id, driverToken, { status: 'completed' }), call(status, ride._id, driverToken, { status: 'completed' })]);
  assert.deepEqual(completions.map(r => r.status).sort(), [200, 409]);
  assert.equal((await DriverWallet.findOne({ driverId: driver._id }))!.balance, 19);
  assert.equal((await DriverWallet.findOne({ driverId: referrer._id }))!.balance, 10);
  assert.equal(await WalletTransaction.countDocuments(), 2);
  console.log('PASS: transaction rollback and concurrent completion charged exactly once');

  const booking = await makeRide({ status: 'accepted' });
  assert.equal((await call(status, booking._id, driverToken, { status: 'completed' })).status, 409);
  assert.equal((await call(status, booking._id, driverToken, { status: 'arrived' })).status, 200);
  assert.equal((await call(cancel, booking._id, passengerToken)).status, 200);
  const ongoing = await makeRide();
  assert.equal((await call(status, ongoing._id, driverToken, { status: 'arrived' })).status, 409);
  assert.equal((await call(cancel, ongoing._id, passengerToken)).status, 409);
  await Ride.updateOne({ _id: ongoing._id }, { status: 'completed' });
  const shared = await makeRide({ rideType: 'shared', status: 'accepted' });
  assert.equal((await call(status, shared._id, driverToken, { status: 'arrived' })).status, 200);
  assert.equal((await Ride.findById(shared._id))!.status, 'completed');
  console.log('PASS: booking transitions, shared arrival, and cancellation before trip start');

  const offer = await makeRide({ driverId: undefined, status: 'requested', currentOfferDriverIds: [driver._id], offerExpiresAt: new Date(Date.now() - 1000) });
  assert.equal((await call(accept, offer._id, driverToken)).status, 409);
  await Ride.updateOne({ _id: offer._id }, { currentOfferDriverIds: [], offerExpiresAt: new Date(Date.now() + 60000) });
  assert.equal((await call(accept, offer._id, driverToken)).status, 409);
  await Ride.updateOne({ _id: offer._id }, { currentOfferDriverIds: [driver._id] });
  const originalUpdate = Ride.findOneAndUpdate;
  (Ride as any).findOneAndUpdate = (...args: any[]) => {
    const query = (originalUpdate as any).apply(Ride, args);
    const originalExec = query.exec.bind(query);
    query.exec = async (...execArgs: any[]) => {
      await Ride.updateOne({ _id: offer._id }, { currentOfferDriverIds: [referrer._id] });
      return originalExec(...execArgs);
    };
    return query;
  };
  try {
    assert.equal((await call(accept, offer._id, driverToken)).status, 409);
    assert.equal((await Ride.findById(offer._id))!.status, 'requested');
  } finally { Ride.findOneAndUpdate = originalUpdate; }
  await Ride.updateOne({ _id: offer._id }, { currentOfferDriverIds: [driver._id] });
  assert.equal((await call(accept, offer._id, driverToken)).status, 200);
  console.log('PASS: expired and empty offers rejected, current offer accepted');
  process.env.DRIVER_ONLINE_WINDOW_MS = '120000';
  const now = new Date();
  const firstSeen = new Date(now.getTime() - 600000);
  await recordDriverPresence(String(driver._id), { online: true }, firstSeen);
  await recordDriverPresence(String(driver._id), {}, new Date(firstSeen.getTime() + 30000));
  assert.equal(await DriverSession.countDocuments({ driverId: driver._id }), 1);
  assert.equal(isDriverOnline((await User.findById(driver._id))!, now), false);
  const admin = await User.create({ name: 'Admin', phone: 'a', role: 'admin' });
  const adminToken = await token(admin);
  const readAnalytics = async () => {
    const response = await analytics(new NextRequest('http://localhost/api/admin/analytics?period=all', {
      headers: { authorization: `Bearer ${adminToken}` }
    }));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control')!, /no-store/);
    return (await response.json()).data;
  };
  let stats = await readAnalytics();
  let row = stats.drivers.find((d: any) => d.id === String(driver._id));
  assert.equal(row.isOnline, false);
  assert.equal(row.onlineSeconds, 150);
  assert.equal(stats.summary.onlineDriversNow, stats.drivers.filter((d: any) => d.isOnline).length);
  await Promise.all([
    recordDriverPresence(String(driver._id), {}, now),
    recordDriverPresence(String(driver._id), {}, now)
  ]);
  assert.equal(await DriverSession.countDocuments({ driverId: driver._id, endedAt: null }), 1);
  assert.equal(await DriverSession.countDocuments({ driverId: driver._id }), 2);
  assert.equal((await DriverSession.findOne({ driverId: driver._id, endedAt: { $ne: null } }))!.durationSeconds, 150);
  stats = await readAnalytics();
  row = stats.drivers.find((d: any) => d.id === String(driver._id));
  assert.equal(row.isOnline, true);
  assert.ok(row.onlineSeconds < 155);
  await recordDriverPresence(String(driver._id), { online: false }, new Date(now.getTime() + 1000));
  assert.equal(await DriverSession.countDocuments({ driverId: driver._id, endedAt: null }), 0);
  await recordDriverPresence(String(driver._id), {}, new Date(now.getTime() + 2000));
  assert.equal(isDriverOnline((await User.findById(driver._id))!), false);
  assert.equal(await DriverSession.countDocuments({ driverId: driver._id, endedAt: null }), 0);
  console.log('PASS: stale presence, capped hours, concurrent reconnect, and explicit offline');
} finally {
  await mongoose.disconnect();
  redis.disconnect();
  await repl.stop();
}
