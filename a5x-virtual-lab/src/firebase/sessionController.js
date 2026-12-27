/**
 * firebase/sessionController.js — /remote Controller-side Firebase session client
 * Enforces single-controller lock, 10 Hz throttled commands, and live pose listener.
 */
import { ref, get, update, onValue, onDisconnect, serverTimestamp, runTransaction } from 'firebase/database';
import { db, ensureAnonAuth } from './client.js';

export async function joinControllerSession(rawCode, { onPose, onStopChange, onHostDisconnect }) {
  const code = String(rawCode || '').trim();
  if (!/^\d{4}$/.test(code)) {
    throw new Error('Please enter a valid 4-digit code.');
  }

  const uid = await ensureAnonAuth();
  const sessionRef = ref(db, `sessions/${code}`);
  const snap = await get(sessionRef);

  if (!snap.exists()) {
    throw new Error('Session not found. Check the 4-digit code on the VR headset.');
  }

  const session = snap.val();
  if (!session.hostUid) {
    throw new Error('Session host is unavailable.');
  }
  if (session.controllerUid && session.controllerUid !== uid) {
    throw new Error('Another controller is already connected to this headset.');
  }

  // Atomically claim controllerUid so only one controller can join
  const ctrlRef = ref(db, `sessions/${code}/controllerUid`);
  const tx = await runTransaction(ctrlRef, (current) => {
    if (current === null || current === uid) return uid;
    return undefined; // abort
  });
  if (!tx.committed) {
    throw new Error('Another controller is already connected to this headset.');
  }

  await update(sessionRef, { status: 'connected' });
  await onDisconnect(ctrlRef).set(null);

  const unsubSession = onValue(sessionRef, (s) => {
    if (!s.exists()) {
      onHostDisconnect?.('VR headset ended the session.');
      return;
    }
    const val = s.val();
    if (val.visitorPose) onPose?.(val.visitorPose);
    if (val.activeStopId) onStopChange?.(val.activeStopId);
  });

  // Throttle command writes to <= 10 times/sec (100ms)
  let lastWriteAt = 0;
  let pendingTimer = null;
  let queuedCmd = null;

  function sendCommand(payload, immediate = false) {
    const now = Date.now();
    const cmd = { ...payload, ts: now, by: uid };

    if (immediate || now - lastWriteAt >= 100) {
      lastWriteAt = now;
      queuedCmd = null;
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
      update(sessionRef, {
        commands: cmd,
        heartbeat: serverTimestamp(),
      }).catch(() => {});
      return;
    }

    queuedCmd = cmd;
    if (!pendingTimer) {
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        if (queuedCmd) {
          const toSend = queuedCmd;
          queuedCmd = null;
          lastWriteAt = Date.now();
          update(sessionRef, { commands: toSend }).catch(() => {});
        }
      }, 100 - (now - lastWriteAt));
    }
  }

  return {
    code,
    sendCommand,
    async disconnect() {
      if (pendingTimer) clearTimeout(pendingTimer);
      unsubSession();
      await update(sessionRef, { controllerUid: null, status: 'waiting' }).catch(() => {});
    },
  };
}
