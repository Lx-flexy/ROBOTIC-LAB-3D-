/**
 * firebase/sessionHost.js — Headset-side Remote Guided session host
 * Creates a unique 4-digit session under sessions/{code}, cleans up onDisconnect,
 * publishes visitorPose at <= 10 Hz, and dispatches incoming controller commands.
 */
import { ref, get, set, update, onValue, onDisconnect, serverTimestamp, remove } from 'firebase/database';
import { db, ensureAnonAuth } from './client.js';

export async function startHostSession({ getPose, onCommand, onControllerChange }) {
  const hostUid = await ensureAnonAuth();

  // Find a 4-digit code that is not currently active
  let code = '';
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = String(Math.floor(1000 + Math.random() * 9000));
    const snap = await get(ref(db, `sessions/${candidate}`));
    if (!snap.exists()) {
      code = candidate;
      break;
    }
    const val = snap.val();
    const age = Date.now() - (val?.heartbeat || 0);
    if (age > 120_000) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('Could not allocate a free 4-digit session code.');

  const sessionRef = ref(db, `sessions/${code}`);
  const pose = getPose();

  await set(sessionRef, {
    hostUid,
    controllerUid: null,
    status: 'waiting',
    createdAt: serverTimestamp(),
    heartbeat: serverTimestamp(),
    activeStopId: 'entrance',
    visitorPose: {
      x: pose.x,
      y: pose.y ?? 1.7,
      z: pose.z,
      qx: pose.qx ?? 0,
      qy: pose.qy ?? 0,
      qz: pose.qz ?? 0,
      qw: pose.qw ?? 1,
      yaw: pose.yaw ?? 0,
    },
    commands: null,
  });

  await onDisconnect(sessionRef).remove();

  let hadController = false;
  let lastCmdTs = 0;

  const unsubController = onValue(ref(db, `sessions/${code}/controllerUid`), (snap) => {
    const ctrlUid = snap.val();
    const connected = Boolean(ctrlUid);
    if (connected) {
      hadController = true;
      onControllerChange?.(true);
    } else if (hadController) {
      hadController = false;
      onControllerChange?.(false, 'Controller disconnected');
    }
  });

  const unsubCmd = onValue(ref(db, `sessions/${code}/commands`), (snap) => {
    const cmd = snap.val();
    if (!cmd || !cmd.ts || cmd.ts <= lastCmdTs) return;
    lastCmdTs = cmd.ts;
    onCommand?.(cmd);
  });

  // Publish visitorPose (position + head orientation) + heartbeat ~15 times per second (66ms)
  const poseTimer = setInterval(() => {
    const p = getPose();
    update(sessionRef, {
      heartbeat: serverTimestamp(),
      visitorPose: {
        x: Math.round(p.x * 100) / 100,
        y: Math.round((p.y ?? 1.7) * 100) / 100,
        z: Math.round(p.z * 100) / 100,
        qx: Math.round((p.qx ?? 0) * 1000) / 1000,
        qy: Math.round((p.qy ?? 0) * 1000) / 1000,
        qz: Math.round((p.qz ?? 0) * 1000) / 1000,
        qw: Math.round((p.qw ?? 1) * 1000) / 1000,
        yaw: Math.round((p.yaw ?? 0) * 1000) / 1000,
      },
    }).catch(() => {});
  }, 66);

  return {
    code,
    updateActiveStop(stopId) {
      update(sessionRef, { activeStopId: stopId }).catch(() => {});
    },
    async stop() {
      clearInterval(poseTimer);
      unsubController();
      unsubCmd();
      await remove(sessionRef).catch(() => {});
    },
  };
}
