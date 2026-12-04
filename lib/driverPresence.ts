import mongoose from 'mongoose';
import { User } from '@/models/User';
import { DriverSession } from '@/models/DriverSession';
import { onlineFreshnessMs } from '@/lib/account';

/** Record a successful device contact and exclude disconnected gaps from shifts.
 * Writing the user inside the transaction serializes concurrent GPS/toggle pings.
 * `online` remains the driver's intent; effective presence also needs lastSeenAt.
 */
export async function recordDriverPresence(driverId: string, update: Record<string, unknown>, now = new Date()) {
  return mongoose.connection.transaction(async (session) => {
    const previous = await User.findByIdAndUpdate(driverId, {
      ...update, lastSeenAt: update.online === false ? null : now
    }, { session, returnDocument: 'before' });
    if (!previous) return null;
    const online = update.online === undefined ? previous.online : update.online === true;
    const openSessions = await DriverSession.find({ driverId, endedAt: null }).session(session);
    let continued = false;
    for (const shift of openSessions) {
      // Existing installations did not refresh session heartbeats on GPS pings.
      const heartbeat = Math.max(shift.lastHeartbeatAt?.getTime() || 0,
        previous.lastSeenAt?.getTime() || 0, shift.startedAt.getTime());
      const expiry = heartbeat + onlineFreshnessMs();
      if (!online || expiry < now.getTime() || continued) {
        const endedAt = new Date(Math.min(now.getTime(), expiry));
        await DriverSession.updateOne({ _id: shift._id }, { $set: {
          endedAt,
          durationSeconds: Math.max(0, Math.round((endedAt.getTime() - shift.startedAt.getTime()) / 1000))
        } }, { session });
      } else {
        continued = true;
        await DriverSession.updateOne({ _id: shift._id }, { $set: { lastHeartbeatAt: now } }, { session });
      }
    }
    if (online && !continued) {
      await DriverSession.create([{ driverId, startedAt: now, lastHeartbeatAt: now }], { session });
    }
    return User.findById(driverId).select('-passwordHash').session(session);
  });
}
